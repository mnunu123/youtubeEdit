// AI 프로그램이 도구를 부르는 약속(MCP)을 알아듣는 가장 작은 창구.
// 다른 에이전트를 기다리거나 사람의 답을 기다리느라 오래 걸릴 수 있어서, 답은 끊기지 않게 흘려보낸다(SSE).
// Claude Code는 한동안 소식이 없으면 끊으므로 "하는 중"이라는 알림(progress)을 보낸다.
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const BEAT = 10000;

async function reply(message, desk, signal) {
  const { id, method, params = {} } = message ?? {};
  if (id === undefined || id === null || typeof method !== 'string') return null; // 알림에는 답하지 않는다
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  switch (method) {
    case 'initialize': return ok({ protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[1], capabilities: { tools: {} }, serverInfo: { name: 'youtubeedit', version: '1' } });
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: desk.tools });
    case 'tools/call': {
      const { text, images = [], wrong = false } = await desk.call(String(params.name ?? ''), params.arguments ?? {}, signal);
      return ok({ content: [{ type: 'text', text }, ...images.map((data) => ({ type: 'image', data: data.toString('base64'), mimeType: 'image/jpeg' }))], isError: wrong });
    }
    default: return { jsonrpc: '2.0', id, error: { code: -32601, message: `없는 요청: ${method}` } };
  }
}

/** @param desk { tools, call(name, input, signal) → { text, images?, wrong? } } */
export async function serveMcp(body, response, desk, { beat: every = BEAT } = {}) {
  const list = Array.isArray(body) ? body : [body];
  const asks = list.filter((message) => message?.id !== undefined && message?.id !== null && message?.method);
  if (!asks.length) { response.writeHead(202).end(); return; }
  if (!asks.some((message) => message.method === 'tools/call')) {
    const answers = (await Promise.all(asks.map((message) => reply(message, desk)))).filter(Boolean);
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(Array.isArray(body) ? answers : answers[0]));
    return;
  }
  const gone = new AbortController();
  response.on('close', () => gone.abort());
  response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
  response.write(': 받았다\n\n');
  const tokens = asks.map((message) => message.params?._meta?.progressToken).filter((token) => token !== undefined && token !== null);
  let beats = 0;
  const beat = setInterval(() => {
    beats += 1;
    if (!tokens.length) response.write(': 하는 중\n\n');
    for (const progressToken of tokens) response.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken, progress: beats, message: '하는 중' } })}\n\n`);
  }, every);
  try {
    for (const message of asks) response.write(`event: message\ndata: ${JSON.stringify(await reply(message, desk, gone.signal))}\n\n`);
  } finally {
    clearInterval(beat);
    response.end();
  }
}
