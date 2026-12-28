// ffmpeg을 찾아서 돌린다. 설치할 때 함께 받는 것(ffmpeg-static)을 먼저 쓰고, 없으면 컴퓨터에 깔린 것을 쓴다.
import { createRequire } from 'node:module';
import { killTree, start, which } from '../proc.js';

const KEEP = 200000;
const KINDS = {
  video: ['mp4', 'mov', 'mkv', 'webm', 'm4v', 'avi', 'wmv', 'flv', 'mpg', 'mpeg', '3gp', 'ts', 'mts'],
  image: ['jpg', 'jpeg', 'png', 'webp', 'bmp'],
  audio: ['wav', 'mp3', 'm4a', 'aac', 'ogg', 'opus', 'flac', 'wma'],
};
export const EXTENSIONS = Object.values(KINDS).flat();

export class MediaError extends Error {
  /** @param hint 무엇을 하면 되는지 */
  constructor(message, hint = '') {
    super(message);
    this.hint = hint;
  }
}

/** 파일 이름으로 영상, 사진, 소리를 가린다. 다룰 수 없는 파일은 null */
export function kindOf(name) {
  const ending = /\.([a-z0-9]{2,5})$/i.exec(String(name ?? ''))?.[1].toLowerCase() ?? '';
  return Object.keys(KINDS).find((kind) => KINDS[kind].includes(ending)) ?? null;
}

let found;
export function findFfmpeg(env = process.env) {
  if (found !== undefined) return found;
  let file = env.YOUTUBEEDIT_FFMPEG ? which(env.YOUTUBEEDIT_FFMPEG) : null;
  if (!file) try {
    const packed = createRequire(import.meta.url)('ffmpeg-static');
    if (typeof packed === 'string' && which(packed)) file = packed;
  } catch {
    // 함께 받지 못했으면 컴퓨터에 깔린 것을 찾는다
  }
  found = file ?? which('ffmpeg', env);
  return found;
}

/** ffmpeg을 띄운다. 표준 출력으로 그림이나 소리를 받을 때 쓴다 */
export function spawnFfmpeg(args, { input = false } = {}) {
  const file = findFfmpeg();
  if (!file) throw new MediaError('영상을 다루는 프로그램(ffmpeg)을 찾지 못했습니다.', '프로그램을 다시 설치해 주세요.');
  const child = start(file, ['-hide_banner', '-nostats', ...(input ? [] : ['-nostdin']), ...args], { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
  child.words = '';
  child.stderr.setEncoding('utf8').on('data', (chunk) => { child.words = (child.words + chunk).slice(-KEEP); });
  child.done = new Promise((resolve) => {
    child.on('error', (error) => resolve({ code: -1, words: String(error.message) }));
    child.on('close', (code) => resolve({ code, words: child.words }));
  });
  return child;
}

export const lastWords = (words) => String(words ?? '').split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !/^(?:\[[^\]]*\]\s*)?(?:frame=|size=|video:|Conversion failed)/.test(line)).slice(-3).join(' / ').slice(0, 400);

/**
 * 돌려서 성공해야 하는 일에 쓴다. 실패하면 까닭을 담아 던진다
 * @param options.onTime 지금까지 만든 길이(초)를 알려 주는 함수
 * @param options.onData 표준 출력으로 나오는 것을 받는 함수
 */
export async function ffmpeg(args, what, { signal = null, onTime = null, onData = null } = {}) {
  if (signal?.aborted) throw new MediaError('멈췄습니다.');
  const child = spawnFfmpeg([...(onTime ? ['-progress', 'pipe:2'] : []), ...args]);
  const halt = () => killTree(child);
  signal?.addEventListener('abort', halt, { once: true });
  if (onTime) child.stderr.on('data', (chunk) => {
    const micro = [...String(chunk).matchAll(/out_time_(?:us|ms)=(\d+)/g)].at(-1)?.[1]; // 이름은 ms여도 값은 백만분의 일 초다
    if (micro) onTime(Number(micro) / 1e6);
  });
  child.stdout.on('data', onData ?? (() => {}));
  const { code, words } = await child.done;
  signal?.removeEventListener('abort', halt);
  if (signal?.aborted) throw new MediaError('멈췄습니다.');
  if (code !== 0) throw new MediaError(`${what} 일에 실패했습니다.`, lastWords(words));
  return words;
}

/** 표준 출력 전체를 받는다 */
export async function grab(args, what, options = {}) {
  const parts = [];
  await ffmpeg(args, what, { ...options, onData: (chunk) => parts.push(chunk) });
  return Buffer.concat(parts);
}

const seconds = (text) => {
  const part = /(\d+):(\d\d):(\d\d(?:\.\d+)?)/.exec(text);
  return part ? Number(part[1]) * 3600 + Number(part[2]) * 60 + Number(part[3]) : 0;
};

/** ffmpeg이 파일을 열고 적은 글에서 길이와 크기를 읽는다 */
export function readProbe(words) {
  const text = String(words ?? '');
  const video = [.../** @type {any} */ (text.matchAll(/Stream #\d+:\d+[^\n]*?: Video: ([^\n]+)/g))].map((m) => m[1]).find((line) => !/attached pic/.test(line)) ?? '';
  const size = /(?:^|[ ,])(\d{2,5})x(\d{2,5})(?=[ ,\[]|$)/.exec(video);
  const turned = /rotation of (-?\d+(?:\.\d+)?) degrees/.exec(text);
  const sideways = turned ? Math.abs(Math.round(Number(turned[1]) / 90)) % 2 === 1 : false; // 휴대폰으로 세워 찍은 영상
  const still = /^(?:mjpeg|png|webp|bmp|gif)\b/.test(video) && !/, \d+(?:\.\d+)? fps/.test(video);
  return {
    dur: still ? 0 : seconds(/Duration: ([\d:.]+)/.exec(text)?.[1] ?? ''),
    w: size ? Number(sideways ? size[2] : size[1]) : 0,
    h: size ? Number(sideways ? size[1] : size[2]) : 0,
    fps: Number(/, (\d+(?:\.\d+)?) fps/.exec(video)?.[1] ?? 0),
    codec: /^(\w+)/.exec(video)?.[1] ?? '',
    sound: /Stream #\d+:\d+[^\n]*?: Audio: (\w+)/.exec(text)?.[1] ?? '',
    hdr: /smpte2084|arib-std-b67/.test(video),
    matrix: /bt2020/.test(video) ? 'bt2020' : /bt709/.test(video) ? 'bt709' : /smpte170m|bt470bg/.test(video) ? 'bt601' : size && Math.min(Number(size[1]), Number(size[2])) < 700 ? 'bt601' : 'bt709',
    hasVideo: Boolean(video) && !still,
    hasAudio: /Stream #\d+:\d+[^\n]*?: Audio: /.test(text),
  };
}

export async function probe(file) {
  const child = spawnFfmpeg(['-i', file]);
  child.stdout.resume();
  const { words } = await child.done;
  const info = readProbe(words);
  if (!info.w && !info.hasAudio) throw new MediaError('영상이나 소리로 읽을 수 없는 파일입니다.', lastWords(words));
  return info;
}

/** 빠르기를 바꿔도 높이는 그대로 두는 거름망. 한 번에 절반에서 두 배까지만 바꿀 수 있어서 여러 번 건다 */
export function tempo(speed) {
  const out = [];
  let rest = speed;
  while (rest > 2) { out.push('atempo=2'); rest /= 2; }
  while (rest < 0.5) { out.push('atempo=0.5'); rest /= 0.5; }
  if (Math.abs(rest - 1) > 0.001) out.push(`atempo=${rest.toFixed(4)}`);
  return out.join(',');
}

/** 소리에 적힌 시각을 지킨다. 화면보다 늦게 시작하거나 중간에 틈이 있는 소리를 그냥 이어 붙이면 뒤로 갈수록 화면과 어긋난다 */
export const inTime = (rate) => `aresample=${rate}:async=1:min_hard_comp=0.01:first_pts=0`;

/** 소리의 한 구간을 48kHz 스테레오로 꺼내는 인자. 조금 앞에서부터 풀고 앞을 버려야 첫머리가 뭉개지지 않는다 */
export function soundArgs(file, from, seconds, speed = 1) {
  const lead = Math.min(0.2, Math.max(0, from));
  const chain = [inTime(48000), lead ? `atrim=start=${lead.toFixed(4)},asetpts=PTS-STARTPTS` : '', tempo(speed)].filter(Boolean).join(',');
  return ['-ss', (from - lead).toFixed(4), '-t', (seconds + lead).toFixed(4), '-i', file, '-vn', '-ac', '2', '-ar', '48000', '-af', chain];
}

/** HDR로 찍은 영상(아이폰)을 보통 화면의 밝기로 바꾸는 거름망. 필요 없으면 빈 글 */
export const tame = (media) => (media.hdr ? 'zscale=t=linear:npl=100,format=gbrpf32le,tonemap=hable:desat=0,zscale=p=bt709:t=bt709:m=bt709:r=tv,format=yuv420p,' : '');

/** 소리의 크기(LUFS)와 가장 큰 값(dBTP). 소리가 없으면 null */
export async function loudness(file) {
  const words = await ffmpeg(['-i', file, '-vn', '-af', 'ebur128=framelog=quiet:peak=true', '-f', 'null', '-'], '소리 크기를 재는');
  const lufs = Number([...words.matchAll(/\bI:\s+(-?\d+(?:\.\d+)?) LUFS/g)].at(-1)?.[1] ?? NaN);
  const peak = Number([...words.matchAll(/Peak:\s+(-?\d+(?:\.\d+)?|-inf) dBFS/g)].at(-1)?.[1] ?? NaN);
  return Number.isFinite(lufs) && lufs > -69 ? { lufs, peak } : null; // -70은 소리가 없다는 뜻이다
}
