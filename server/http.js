// 화면과 서버가 이야기하는 창구. 내 컴퓨터 안에서만, 이 프로그램의 창에서만 쓸 수 있다.
//
// 지키는 방법
// 1. 127.0.0.1에만 연결을 받는다. 같은 와이파이의 다른 기기에서는 접속할 수 없다.
// 2. 한 번만 쓰는 표(ticket)로 들어온 창에만 쿠키를 준다. 쿠키가 없으면 아무것도 보여 주지 않는다.
// 3. 다른 웹사이트가 몰래 요청을 보내지 못하게 Host와 Origin을 확인한다.
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { serveMcp } from './agents/mcp.js';
import { ROOT } from './paths.js';

const MAX_BODY = 4 * 1024 * 1024;
const TICKET_LIFE = 60000;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2', '.otf': 'font/otf', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.bmp': 'image/bmp', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/webm', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac', '.aac': 'audio/aac', '.bin': 'application/octet-stream',
};
const GUARD = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const same = (a, b) => {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
function cookieOf(request, name) {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const cut = part.indexOf('=');
    if (cut > 0 && part.slice(0, cut).trim() === name) return part.slice(cut + 1).trim();
  }
  return '';
}
async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, '보낸 내용이 너무 큽니다.');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return body && typeof body === 'object' ? body : {};
  } catch {
    throw new HttpError(400, '보낸 내용을 읽지 못했습니다.');
  }
}

export class Server {
  /**
   * @param routes [방법, 주소 정규식, 처리 함수, { raw }] 목록. raw면 본문을 흐르는 그대로 받는다
   * @param desks 에이전트가 도구를 부르는 창구들
   * @param files 주소를 보고 보내 줄 파일의 자리를 찾는 함수 → { file, type?, keep? } | null
   */
  constructor({ routes, desks, files, secret = crypto.randomBytes(32).toString('base64url') }) {
    this.routes = routes;
    this.desks = desks;
    this.files = files;
    this.secret = secret; // 두 번째로 켠 프로그램이 "내가 주인"임을 보일 때 쓴다
    this.session = crypto.randomBytes(32).toString('base64url');
    this.tickets = new Map();
    this.streams = new Set();
    this.http = http.createServer((request, response) => this.handle(request, response));
    this.http.requestTimeout = 0; // 큰 파일을 올리거나 오래 기다리는 도구가 끊기지 않게
    this.port = 0;
    this.seq = 0; // 지금까지 보낸 소식의 수. 화면은 이 번호로 빠진 소식이 없는지 안다
  }

  listen(port) {
    return new Promise((resolve, reject) => {
      this.http.once('error', reject);
      this.http.listen(port, '127.0.0.1', () => {
        this.http.off('error', reject);
        this.port = this.http.address().port;
        this.pulse = setInterval(() => this.streams.forEach((stream) => stream.write(': 계속 연결\n\n')), 20000);
        this.pulse.unref();
        resolve(this.port);
      });
    });
  }

  close() {
    clearInterval(this.pulse);
    for (const stream of this.streams) stream.end();
    this.http.closeAllConnections();
    return new Promise((resolve) => { this.http.close(resolve); });
  }

  /** 창을 열 때 쓰는 일회용 주소 */
  entryUrl() {
    const ticket = crypto.randomBytes(24).toString('base64url');
    this.tickets.set(ticket, Date.now() + TICKET_LIFE);
    return `http://127.0.0.1:${this.port}/enter?ticket=${ticket}`;
  }

  /** 열려 있는 모든 창에 소식을 보낸다 */
  push(type, data = {}) {
    this.seq += 1;
    if (!this.streams.size) return;
    const text = `id: ${this.seq}\nevent: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const stream of this.streams) stream.write(text);
  }

  async handle(request, response) {
    for (const [name, value] of Object.entries(GUARD)) response.setHeader(name, value);
    try {
      const url = new URL(request.url, `http://127.0.0.1:${this.port}`);
      if (url.pathname === '/hands') return await this.serveDesk(request, response);
      this.checkCaller(request);
      if (url.pathname === '/enter') return this.enter(url, response);
      if (url.pathname === '/api/ticket' && request.method === 'POST') {
        if (!same(request.headers['x-youtubeedit-secret'], this.secret)) throw new HttpError(401, '확인할 수 없는 요청입니다.');
        return this.sendJson(response, 200, { url: this.entryUrl() });
      }
      if (!same(cookieOf(request, 'youtubeedit'), this.session)) throw new HttpError(401, 'youtubeEdit 창에서만 열 수 있습니다. 프로그램을 다시 실행해 주세요.');
      if (url.pathname === '/api/events') return this.openStream(response);
      if (url.pathname.startsWith('/api/')) return await this.api(url, request, response);
      if (!['GET', 'HEAD'].includes(request.method)) throw new HttpError(405, '쓸 수 없는 방법입니다.');
      return await this.sendFile(url, request, response);
    } catch (error) {
      return this.sendError(error, request, response);
    }
  }

  /** 에이전트가 도구를 부르는 자리. 에이전트마다 다른 표가 있어야 하고, 웹페이지에서 온 요청은 받지 않는다 */
  async serveDesk(request, response) {
    if (![`127.0.0.1:${this.port}`, `localhost:${this.port}`].includes(request.headers.host) || request.headers.origin) throw new HttpError(403, '허락하지 않은 요청입니다.');
    const desk = this.desks.find(request.headers.authorization);
    if (!desk) throw new HttpError(401, '끝난 표입니다.');
    if (request.method === 'DELETE') { response.writeHead(200).end(); return; }
    if (request.method !== 'POST') throw new HttpError(405, '쓸 수 없는 방법입니다.');
    await serveMcp(await readBody(request), response, desk);
  }

  checkCaller(request) {
    const hosts = [`127.0.0.1:${this.port}`, `localhost:${this.port}`];
    if (!hosts.includes(request.headers.host)) throw new HttpError(403, '허락하지 않은 주소입니다.');
    const { origin } = request.headers;
    if (origin && !hosts.some((host) => origin === `http://${host}`)) throw new HttpError(403, '다른 사이트에서 온 요청은 받지 않습니다.');
    if (!['GET', 'HEAD'].includes(request.method) && request.headers['x-youtubeedit'] !== '1') throw new HttpError(403, 'youtubeEdit 창에서 보낸 요청이 아닙니다.');
  }

  enter(url, response) {
    const ticket = url.searchParams.get('ticket') ?? '';
    const until = this.tickets.get(ticket);
    this.tickets.delete(ticket);
    if (!until || until < Date.now()) throw new HttpError(401, '이미 쓴 주소입니다. 프로그램을 다시 실행해 주세요.');
    response.writeHead(303, { 'Set-Cookie': `youtubeedit=${this.session}; HttpOnly; SameSite=Strict; Path=/`, 'Cache-Control': 'no-store', Location: '/' });
    response.end();
  }

  openStream(response) {
    response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' });
    response.write(`retry: 1000\nid: ${this.seq}\nevent: hello\ndata: {}\n\n`);
    this.streams.add(response);
    response.on('close', () => this.streams.delete(response));
  }

  async api(url, request, response) {
    const matching = this.routes.map(([method, pattern, handler, { raw = false } = {}]) => ({ method, handler, raw, match: pattern.exec(url.pathname) })).filter((route) => route.match);
    if (!matching.length) throw new HttpError(404, '없는 주소입니다.');
    const route = matching.find((item) => item.method === request.method);
    if (!route) throw new HttpError(405, '쓸 수 없는 방법입니다.');
    const body = request.method === 'GET' ? {} : route.raw ? request : await readBody(request);
    this.sendJson(response, 200, (await route.handler({ params: route.match.slice(1).map((part) => part && decodeURIComponent(part)), query: url.searchParams, body })) ?? {});
  }

  /** 파일을 보낸다. 영상은 필요한 토막만 달라고 하므로 Range를 지킨다 */
  async sendFile(url, request, response) {
    let name;
    try {
      name = decodeURIComponent(url.pathname);
    } catch {
      throw new HttpError(400, '잘못된 주소입니다.');
    }
    if (name === '/') name = '/web/index.html';
    let found = null;
    const own = path.resolve(ROOT, `.${name}`);
    if (['web', 'shared', path.join('assets', 'fonts'), path.join('assets', 'sfx')].some((folder) => own.startsWith(path.join(ROOT, folder) + path.sep)) && TYPES[path.extname(own)]) found = { file: own, keep: /\.(woff2|otf|ttf|ogg)$/.test(own) };
    else found = await this.files(name, url.searchParams);
    if (!found) throw new HttpError(404, '없는 파일입니다.');
    if (found.data) {
      response.writeHead(200, { 'Content-Type': found.type, 'Cache-Control': found.keep ? 'private, max-age=604800' : 'no-store', 'Content-Length': found.data.length });
      response.end(found.data);
      return;
    }
    const stat = await fsp.stat(found.file).catch(() => null);
    if (!stat?.isFile()) throw new HttpError(404, '없는 파일입니다.');
    const head = { 'Content-Type': found.type ?? TYPES[path.extname(found.file).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': found.keep ? 'private, max-age=604800' : 'no-cache', 'Accept-Ranges': 'bytes' };
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
    let start = 0;
    let stop = stat.size - 1;
    if (range && stat.size) {
      if (range[1]) { start = Number(range[1]); if (range[2]) stop = Math.min(stop, Number(range[2])); } else start = Math.max(0, stat.size - Number(range[2]));
      if (start > stop) { response.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }).end(); return; }
      response.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${stop}/${stat.size}`, 'Content-Length': stop - start + 1 });
    } else response.writeHead(200, { ...head, 'Content-Length': stat.size });
    if (request.method === 'HEAD' || !stat.size) { response.end(); return; }
    const stream = fs.createReadStream(found.file, { start, end: stop, highWaterMark: 512 * 1024 });
    stream.on('error', () => response.destroy());
    response.on('close', () => stream.destroy());
    stream.pipe(response);
  }

  sendJson(response, status, value) {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Seq': String(this.seq) }); // 이 답은 여기까지의 소식을 담고 있다
    response.end(JSON.stringify(value));
  }

  sendError(error, request, response) {
    const status = error.status ?? (error.name === 'OpError' || error.constructor?.name === 'OpError' || error.hint !== undefined ? 400 : 500);
    if (status === 500) this.onTrouble?.(error);
    if (response.headersSent) { response.end(); return; }
    if (request.headers.accept?.includes('text/html')) {
      response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(`<!doctype html><html lang="ko"><meta charset="utf-8"><title>youtubeEdit</title><p>${status === 500 ? '프로그램 안에서 문제가 생겼습니다.' : error.message}</p></html>`);
      return;
    }
    this.sendJson(response, status, { error: error.message, hint: error.hint ?? '', ...error.extra });
  }
}
