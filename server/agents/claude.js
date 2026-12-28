// 내 컴퓨터에 설치된 공식 Claude Code를 켜 두고 말을 주고받는다.
// 로그인 정보는 Claude Code가 직접 관리한다. 이 프로그램은 읽지도 저장하지도 않는다.
// 켜 둔 채로 말을 걸 수 있어서, 일하는 도중에 보낸 말도 다음 동작에서 바로 전해진다.
import { StringDecoder } from 'node:string_decoder';
import { capture, killTree, start, which } from '../proc.js';

export const PREFIX = 'mcp__edit__';

/** 회사나 학교의 프록시를 쓰는 컴퓨터에서도 내 컴퓨터 안의 창구로는 바로 가게 한다 */
export const direct = (env = process.env) => {
  const now = Object.entries(env).find(([key]) => key.toUpperCase() === 'NO_PROXY')?.[1] ?? '';
  const list = [...new Set([...now.split(',').map((item) => item.trim()).filter(Boolean), '127.0.0.1', 'localhost'])].join(',');
  return { NO_PROXY: list, no_proxy: list };
};

/** 켤 때 넘길 인자. 사람이 쓴 글은 인자에 넣지 않고 표준 입력이나 파일로만 보낸다 */
export function argsFor({ model = '', effort = '', config, system, tools, resume = '', flags = null }) {
  const has = (flag) => !flags || flags.has(flag);
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'];
  for (const flag of ['--include-partial-messages', '--replay-user-messages', '--strict-mcp-config', '--disable-slash-commands']) if (has(flag)) args.push(flag);
  // 개인 설정과 훅을 끄고, 묻는 일은 모두 거절로 둔다. 쓸 수 있는 도구는 편집 도구뿐이다
  if (has('--restricted')) args.push('--restricted'); else if (has('--setting-sources')) args.push('--setting-sources', 'user');
  if (has('--permission-prompts')) args.push('--permission-prompts', 'none');
  args.push('--permission-mode', 'dontAsk', '--tools', '', '--allowedTools', tools.map((name) => PREFIX + name).join(','), '--mcp-config', config, '--system-prompt-file', system);
  if (model) args.push('--model', model);
  if (effort && has('--effort')) args.push('--effort', effort);
  if (resume) args.push('--resume', resume);
  return args;
}

const LOGIN = /not logged in|\/login|log ?in to|sign ?in|authentication|unauthorized|invalid api key|invalid x-api-key|\b401\b/i;
const LIMIT = /usage limit|rate.?limit|hit your .*limit|quota|too many requests|\b429\b/i;
/** Claude Code가 보낸 오류를 사람이 할 일로 바꾼다 */
export function explain(raw, kind = '') {
  const text = String(raw ?? '').trim();
  if (LOGIN.test(kind) || LOGIN.test(text)) return { code: 'login', text: 'Claude Code에 로그인되어 있지 않습니다.', hint: '설정에서 로그인 창 열기를 누르고 로그인한 다음 다시 시켜 주세요.' };
  if (LIMIT.test(kind) || LIMIT.test(text)) return { code: 'limit', text: 'Claude 사용 한도에 걸렸습니다.', hint: `한도가 풀린 다음 이어서 시켜 주세요. ${text.slice(0, 160)}` };
  return { code: 'failed', text: '에이전트가 일을 끝내지 못했습니다.', hint: text.slice(0, 300) };
}

export class Claude {
  /**
   * @param on 일어난 일을 받는 함수들
   *   ready(정보) think(글) speak(지금까지의 글, 끝났는지) draft(도구 이름, 지금까지 온 글, 끝났는지) heard(보낸 말의 id) turn({ ok, text, usage }) gone(까닭)
   */
  constructor({ file, args, cwd, env = {}, on }) {
    this.on = on;
    this.busy = false;
    this.words = '';
    this.child = start(file, args, { cwd, env: { ENABLE_TOOL_SEARCH: 'false', MCP_TIMEOUT: '60000', MCP_TOOL_TIMEOUT: '21600000', MAX_MCP_OUTPUT_TOKENS: '80000', CLAUDE_CODE_ENABLE_FINE_GRAINED_TOOL_STREAMING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', ...direct(), ...env } });
    const out = new StringDecoder('utf8');
    let rest = '';
    this.child.stdout.on('data', (chunk) => {
      rest += out.write(chunk);
      for (let cut = rest.indexOf('\n'); cut >= 0; cut = rest.indexOf('\n')) {
        const line = rest.slice(0, cut).trim();
        rest = rest.slice(cut + 1);
        if (!line.startsWith('{')) continue;
        let event = null;
        try { event = JSON.parse(line); } catch { continue; }
        this.read(event);
      }
    });
    this.child.stderr.setEncoding('utf8').on('data', (chunk) => { this.words = (this.words + chunk).slice(-4000); });
    this.child.stdin.on('error', () => {});
    this.child.on('error', (error) => { if (!this.over) { this.over = true; on.gone(error.message); } });
    this.child.on('close', (code) => { if (!this.over) { this.over = true; on.gone(code ? this.words || `끝난 번호 ${code}` : ''); } });
  }

  write(message) {
    if (!this.over) this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  /**
   * 말을 건다. 일하는 중이면 다음 동작에서 전해진다
   * @param options.now 하던 동작을 끊고 바로 듣게 한다
   * @param options.id 들었는지 알아볼 표시 (uuid)
   */
  say(text, { now = false, id } = {}) {
    this.busy = true;
    this.write({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, session_id: this.session ?? '', ...(id ? { uuid: id } : {}), ...(now ? { priority: 'now' } : {}) });
  }

  interrupt() {
    this.write({ type: 'control_request', request_id: `stop-${Date.now()}`, request: { subtype: 'interrupt' } });
  }

  close() {
    this.over = true;
    this.child.stdin.end();
    const { child } = this;
    setTimeout(() => killTree(child), 500).unref();
  }

  read(event) {
    const { on } = this;
    switch (event.type) {
      case 'system':
        if (event.subtype === 'init') { this.session = event.session_id; on.ready({ session: event.session_id, model: event.model, tools: event.tools ?? [], servers: event.mcp_servers ?? [] }); }
        if (event.subtype === 'api_retry') on.think('서버가 응답하지 않아 다시 시도하는 중');
        break;
      case 'stream_event': {
        if (event.parent_tool_use_id) break;
        const part = event.event ?? {};
        if (part.type === 'message_start') { this.block = null; on.think(''); }
        if (part.type === 'content_block_start') {
          const { type, name = '' } = part.content_block ?? {};
          this.block = { type, name: name.startsWith(PREFIX) ? name.slice(PREFIX.length) : name, text: '' };
          if (type === 'tool_use') on.draft(this.block.name, '', false);
        }
        if (part.type === 'content_block_delta' && this.block) {
          const { delta } = part;
          if (delta.type === 'text_delta') { this.block.text += delta.text; on.speak(this.block.text, false); }
          if (delta.type === 'thinking_delta') { this.block.text += delta.thinking ?? ''; on.think(this.block.text); }
          if (delta.type === 'input_json_delta') { this.block.text += delta.partial_json; on.draft(this.block.name, this.block.text, false); }
        }
        if (part.type === 'content_block_stop' && this.block) {
          if (this.block.type === 'text' && this.block.text.trim()) on.speak(this.block.text, true);
          if (this.block.type === 'tool_use') on.draft(this.block.name, this.block.text, true);
          this.block = null;
        }
        break;
      }
      case 'assistant':
        if (event.error) this.trouble = { kind: event.error, text: event.message?.content?.[0]?.text ?? '' };
        break;
      case 'user':
        if (event.isReplay && event.uuid) on.heard(event.uuid);
        break;
      case 'result': {
        this.busy = false;
        const failed = event.is_error === true || (event.subtype !== 'success' && event.subtype !== 'error_during_execution');
        const { trouble } = this;
        this.trouble = null;
        const usage = event.usage ?? {};
        on.turn({ ok: !failed && !trouble, stopped: event.subtype === 'error_during_execution', text: event.result ?? '', problem: failed || trouble ? explain(trouble?.text || event.result || event.errors?.join(' ') || event.subtype, trouble?.kind) : null, usage: { read: (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0), wrote: usage.output_tokens ?? 0 } });
        break;
      }
      default:
    }
  }
}

// 설치와 로그인 확인 --------------------------------------------------------------

const MODELS = [
  { id: 'claude-opus-5-6', name: 'Opus 5.6' },
  { id: 'claude-fable-5-2', name: 'Fable 5.2' },
  { id: 'claude-sonnet-5-6', name: 'Sonnet 5.6' },
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5' },
];

/** @returns {{ file, version, login: 'yes'|'no'|'unknown', flags, models }} 없으면 file이 null */
export async function checkClaude(custom = '') {
  const file = which(custom || 'claude');
  if (!file) return { file: null, version: '', login: 'unknown', flags: null, models: MODELS };
  const [version, help, auth] = await Promise.all([capture(file, ['--version']), capture(file, ['--help']), capture(file, ['auth', 'status'])]).catch(() => [{ stdout: '' }, { stdout: '' }, { stdout: '' }]);
  let login = 'unknown';
  try {
    login = JSON.parse(auth.stdout).loggedIn ? 'yes' : 'no';
  } catch {
    // 예전 버전에는 이 명령이 없다
  }
  const flags = new Set(help.stdout.match(/--[a-z][a-z-]+/g) ?? []);
  if (help.stdout.includes('--system-prompt')) flags.add('--system-prompt-file');
  return { file, version: /\d+\.\d+\.\d+/.exec(version.stdout)?.[0] ?? '', login, flags: flags.size > 4 ? flags : null, models: MODELS };
}
export const INSTALL = 'winget install Anthropic.ClaudeCode';
