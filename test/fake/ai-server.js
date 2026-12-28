// Claude Code가 말을 거는 AI 서버의 대역. 진짜 AI 대신, 담당마다 미리 정해 둔 행동을 글자 단위로 흘려보낸다.
//   brain({ role, step, results, heard }) → { think?, say?, tool?: [이름, 내용] }
//     role     바탕글을 보고 알아낸 담당 (pd, cut, words, sound, art, check)
//     step     이 담당이 지금까지 받은 물음의 수 (0부터)
//     results  지금까지 도구가 돌려준 글들
//     heard    지금까지 들은 말들
import http from 'node:http';

const USAGE = { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const ROLES = { '너는 총괄이다': 'pd', '너는 컷 담당이다': 'cut', '너는 자막 담당이다': 'words', '너는 소리 담당이다': 'sound', '너는 그림 담당이다': 'art', '너는 검수 담당이다': 'check' };
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const slices = (text, size) => text.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? [];

function events(body, { think = '', say = '', tool = null }) {
  const id = `${Date.now()}${Math.random().toString(36).slice(2, 7)}`;
  const out = [{ type: 'message_start', message: { id: `msg_${id}`, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: USAGE } }];
  let index = 0;
  const block = (content_block, deltas) => {
    out.push({ type: 'content_block_start', index, content_block }, ...deltas.map((delta) => ({ type: 'content_block_delta', index, delta })), { type: 'content_block_stop', index });
    index += 1;
  };
  if (think) block({ type: 'thinking', thinking: '', signature: '' }, [...slices(think, 6).map((thinking) => ({ type: 'thinking_delta', thinking })), { type: 'signature_delta', signature: 'c2ln' }]);
  if (say || !tool) block({ type: 'text', text: '' }, slices(say || '끝.', 6).map((text) => ({ type: 'text_delta', text })));
  if (tool) block({ type: 'tool_use', id: `toolu_${id}`, name: `mcp__edit__${tool[0]}`, input: {} }, slices(JSON.stringify(tool[1] ?? {}), 14).map((partial_json) => ({ type: 'input_json_delta', partial_json })));
  out.push({ type: 'message_delta', delta: { stop_reason: tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 20 } }, { type: 'message_stop' });
  return out;
}

const textOf = (content) => [content].flat().map((part) => (typeof part === 'string' ? part : part?.type === 'text' ? part.text : '')).filter(Boolean).join('\n');

export async function startAiServer(brain, { gap = 6 } = {}) {
  const asked = [];
  const steps = {};
  const server = http.createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', async () => {
      if (!/^\/v1\/messages(\?|$)/.test(request.url)) { response.writeHead(404, { 'content-type': 'application/json' }).end('{"type":"error","error":{"type":"not_found_error","message":"없는 주소"}}'); return; }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const system = textOf(body.system ?? '');
      const role = Object.entries(ROLES).find(([key]) => system.includes(key))?.[1] ?? '?';
      const results = body.messages.flatMap((message) => (Array.isArray(message.content) ? message.content.filter((part) => part.type === 'tool_result').map((part) => textOf(part.content)) : []));
      const heard = body.messages.filter((message) => message.role === 'user').map((message) => textOf(message.content)).filter(Boolean);
      const step = steps[role] ?? 0;
      steps[role] = step + 1;
      const images = body.messages.flatMap((message) => (Array.isArray(message.content) ? message.content.flatMap((part) => (part.type === 'tool_result' && Array.isArray(part.content) ? part.content.filter((one) => one.type === 'image') : [])) : [])).length;
      asked.push({ role, step, t: Date.now(), tools: (body.tools ?? []).map((tool) => tool.name), system, model: body.model, heard, results, images, body });
      let answer = brain({ role, step, results, heard, body });
      if (answer instanceof Promise) answer = await answer;
      if (typeof answer === 'number') { response.writeHead(answer, { 'content-type': 'application/json', 'x-should-retry': 'false' }).end(JSON.stringify({ type: 'error', error: { type: answer === 401 ? 'authentication_error' : 'api_error', message: answer === 401 ? 'invalid x-api-key' : `시험용 오류 ${answer}` } })); return; }
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const event of events(body, answer ?? {})) {
        if (response.destroyed) return;
        response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
        if (event.type === 'content_block_delta') await wait(gap);
      }
      response.end();
    });
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return { url: `http://127.0.0.1:${server.address().port}`, asked, steps, close: () => { server.closeAllConnections(); server.close(); } };
}
