// 받아쓰기를 실제로 하는 일꾼. 계산하는 동안 화면이 멈추지 않게 따로 돈다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';

const RATE = 16000;
const FRAME = 400; // 0.025초
const HOP = 160; // 0.01초
const SIZE = 512;
const BANDS = 80;
const STACK = 7; // 일곱 칸씩 묶고 여섯 칸씩 건너뛴다. 그래서 모델의 한 칸은 0.06초다
const SKIP = 6;
const STEP = (SKIP * HOP) / RATE;
const HEAD = 4; // 앞의 네 칸은 말이 아니라 언어, 기분, 소리의 갈래다
const AUTO = 0;
const WRITTEN = 14; // 숫자와 문장 부호를 글로 쓰는 모양으로
const SPOKEN = 15; // 들리는 그대로. 숫자도 한글로 적고 문장 부호는 없다

const { dir, mean, scale } = workerData;

// 소리를 모델이 읽는 모양으로 -------------------------------------------------

const TURN = (() => { // 칸을 뒤섞는 순서와 회전값을 미리 구해 둔다
  const bits = Math.log2(SIZE);
  const order = Uint16Array.from({ length: SIZE }, (_, i) => { let r = 0; for (let b = 0; b < bits; b += 1) r |= ((i >> b) & 1) << (bits - 1 - b); return r; });
  const cos = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.cos((-2 * Math.PI * i) / SIZE));
  const sin = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.sin((-2 * Math.PI * i) / SIZE));
  return { order, cos, sin };
})();
const re = new Float64Array(SIZE);
const im = new Float64Array(SIZE);
function fft(input) {
  for (let i = 0; i < SIZE; i += 1) { re[i] = input[TURN.order[i]]; im[i] = 0; }
  for (let size = 2; size <= SIZE; size *= 2) {
    const half = size / 2;
    const step = SIZE / size;
    for (let start = 0; start < SIZE; start += size) for (let k = 0; k < half; k += 1) {
      const c = TURN.cos[k * step];
      const s = TURN.sin[k * step];
      const a = start + k;
      const b = a + half;
      const tr = re[b] * c - im[b] * s;
      const ti = re[b] * s + im[b] * c;
      re[b] = re[a] - tr; im[b] = im[a] - ti;
      re[a] += tr; im[a] += ti;
    }
  }
}

const mel = (hz) => 1127 * Math.log(1 + hz / 700);
/** 멜 세모꼴 여든 개. 칼디(Kaldi)가 만드는 것과 같다 */
const FILTERS = (() => {
  const low = mel(20);
  const step = (mel(RATE / 2) - low) / (BANDS + 1);
  return Array.from({ length: BANDS }, (_, b) => {
    const [left, center, right] = [low + b * step, low + (b + 1) * step, low + (b + 2) * step];
    const list = [];
    for (let i = 0; i < SIZE / 2; i += 1) {
      const m = mel((RATE / SIZE) * i);
      if (m > left && m < right) list.push([i, m <= center ? (m - left) / (center - left) : (right - m) / (right - center)]);
    }
    return list;
  });
})();
const WINDOW = Float64Array.from({ length: FRAME }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (FRAME - 1)));

function features(x) {
  const count = Math.max(0, 1 + Math.floor((x.length - FRAME) / HOP));
  const bank = new Float32Array(count * BANDS);
  const w = new Float64Array(SIZE);
  for (let f = 0; f < count; f += 1) {
    let sum = 0;
    for (let i = 0; i < FRAME; i += 1) sum += (w[i] = x[f * HOP + i] * 32768);
    const middle = sum / FRAME;
    for (let i = 0; i < FRAME; i += 1) w[i] -= middle;
    for (let i = FRAME - 1; i > 0; i -= 1) w[i] -= 0.97 * w[i - 1];
    w[0] -= 0.97 * w[0];
    for (let i = 0; i < FRAME; i += 1) w[i] *= WINDOW[i];
    w.fill(0, FRAME);
    fft(w);
    for (let b = 0; b < BANDS; b += 1) {
      let power = 0;
      for (const [i, weight] of FILTERS[b]) power += weight * (re[i] * re[i] + im[i] * im[i]);
      bank[f * BANDS + b] = (Math.log(Math.max(power, 1.1920929e-7)) + mean[b]) * scale[b];
    }
  }
  const frames = Math.max(0, Math.floor((count - STACK) / SKIP) + 1);
  const data = new Float32Array(frames * STACK * BANDS);
  for (let f = 0; f < frames; f += 1) data.set(bank.subarray(f * SKIP * BANDS, (f * SKIP + STACK) * BANDS), f * STACK * BANDS);
  return { data, frames };
}

// 긴 소리를 말 한마디씩 나눈다 ----------------------------------------------------
// 긴 침묵이 섞인 토막을 주면 모델이 한 문장을 통째로 빠뜨린다. 그래서 말이 끊기는 곳마다 나누고, 음악이 깔려 끊기지 않으면 가장 조용한 자리에서 나눈다.

const LONG = 1200; // 한 토막은 12초까지 (0.01초 단위)
const REST = 32; // 이만큼 조용하면 말이 끊긴 것으로 본다
function pieces(x) {
  const n = Math.ceil(x.length / HOP);
  const loud = new Float32Array(n); // 0.01초마다의 크기(dB)
  for (let i = 0; i < n; i += 1) {
    let sum = 0;
    const stop = Math.min(x.length, (i + 1) * HOP);
    for (let k = i * HOP; k < stop; k += 1) sum += x[k] * x[k];
    loud[i] = 10 * Math.log10(sum / HOP + 1e-9);
  }
  // 바탕 소리는 때마다 달라서 앞뒤 20초를 보고 정한다
  const quiet = new Float32Array(n);
  for (let from = 0; from < n; from += 500) {
    const near = Float32Array.from(loud.subarray(Math.max(0, from - 1000), Math.min(n, from + 1500))).sort();
    const floor = near[Math.floor(near.length * 0.08)] ?? -90;
    const top = near[Math.floor(near.length * 0.96)] ?? -30;
    quiet.fill(Math.max(-62, Math.min(floor + 13, top - 17)), from, Math.min(n, from + 500));
  }
  const talks = [];
  let open = -1;
  let last = -1;
  for (let i = 0; i <= n; i += 1) {
    if (i < n && loud[i] > quiet[i]) { if (open < 0) open = i; last = i; } else if (open >= 0 && (i === n || i - last > REST)) {
      if (last - open > 8) talks.push([open, last + 1]);
      open = -1;
    }
  }
  const list = [];
  for (let [from, to] of talks) {
    while (to - from > LONG) {
      let best = Infinity;
      let spot = from + LONG;
      let sum = 0;
      for (let i = from + 400; i < from + LONG; i += 1) {
        sum += loud[i];
        if (i >= from + 420) sum -= loud[i - 20];
        if (i >= from + 419 && sum < best) { best = sum; spot = i - 10; }
      }
      list.push([from, spot]);
      from = spot;
    }
    const before = list.at(-1);
    // 짧은 대답은 옆의 말과 붙여야 잘 알아듣는다
    if (before && (to - from < 90 || before[1] - before[0] < 90) && from - before[1] < 60 && to - before[0] < LONG) before[1] = to;
    else list.push([from, to]);
  }
  return { list: list.map(([from, to]) => [Math.max(0, from - 12), Math.min(n, to + 14)]), loud, quiet };
}

// 모델 -----------------------------------------------------------------------

let session;
let ort;
let words;
async function open() {
  if (session) return;
  ort = (await import('onnxruntime-node')).default;
  words = fs.readFileSync(path.join(dir, 'tokens.txt'), 'utf8').split('\n').map((line) => line.slice(0, Math.max(0, line.lastIndexOf(' '))));
  session = await ort.InferenceSession.create(path.join(dir, 'model.int8.onnx'), { executionProviders: ['cpu'], intraOpNumThreads: Math.max(1, Math.min(6, Math.ceil(os.cpus().length / 2))), graphOptimizationLevel: 'all', logSeverityLevel: 3 });
}

/** 한 토막을 받아 적는다 → [{ text, at }] 초. 앞에 붙은 ▁는 띄어쓰기다 */
async function tokens(x, style = WRITTEN) {
  const padded = new Float32Array(x.length + 0.4 * RATE);
  padded.set(x, 0.2 * RATE);
  const { data, frames } = features(padded);
  if (!frames) return [];
  const one = (value) => new ort.Tensor('int32', Int32Array.of(value), [1]);
  const { logits } = await session.run({ x: new ort.Tensor('float32', data, [1, frames, STACK * BANDS]), x_length: one(frames), language: one(AUTO), text_norm: one(style) });
  const [, steps, size] = logits.dims;
  const out = [];
  let last = -1;
  for (let t = HEAD; t < steps; t += 1) {
    let best = 0;
    for (let v = 1; v < size; v += 1) if (logits.data[t * size + v] > logits.data[t * size + best]) best = v;
    if (best !== last && best !== 0) {
      const text = words[best] ?? '';
      if (!/^<\|/.test(text)) out.push({ text, at: (t - HEAD) * STEP - 0.2 });
    } else if (best === last && best !== 0 && out.length) out.at(-1).stay = (t - HEAD + 1) * STEP - 0.2;
    last = best;
  }
  return out;
}

const PUNCT = /^[.,!?…·、。，？！]+$/;
/** 토막을 낱말로 묶고, 앞뒤를 소리의 크기에 맞춘다 */
function join(list, from, to, loud, silent) {
  const out = [];
  const quiet = silent[Math.min(silent.length - 1, Math.round(from))];
  for (const token of list) {
    const text = token.text.replaceAll('▁', '');
    const fresh = token.text.startsWith('▁') || !out.length || token.at - out.at(-1).to > 0.3;
    if (!text) { if (fresh) out.pending = true; continue; }
    if (PUNCT.test(text)) { if (out.length) out.at(-1).text += text; continue; }
    if (fresh || out.pending) out.push({ text, from: token.at, to: token.stay ?? token.at + STEP });
    else { out.at(-1).text += text; out.at(-1).to = token.stay ?? token.at + STEP; }
    out.pending = false;
  }
  const level = (s) => loud[Math.max(0, Math.min(loud.length - 1, Math.round((from + s) * 100)))];
  const length = to - from;
  out.forEach((word, i) => {
    const before = i ? out[i - 1].to : 0;
    const after = i + 1 < out.length ? out[i + 1].from : length;
    let a = Math.max(before, word.from - 0.09); // 모델은 소리가 난 조금 뒤에 글자를 낸다
    while (a > before && a > word.from - 0.3 && level(a - 0.01) > quiet) a -= 0.01;
    while (a < word.from && level(a) <= quiet) a += 0.01;
    let b = Math.min(after, word.to + 0.12);
    while (b < after - 0.02 && b < word.to + 0.5 && level(b) > quiet) b += 0.01;
    while (b > word.to && level(b) <= quiet) b -= 0.01;
    word.from = Math.max(0, a);
    word.to = Math.max(word.from + 0.05, b);
  });
  for (let i = 1; i < out.length; i += 1) if (out[i].from < out[i - 1].to) { const mid = (out[i].from + out[i - 1].to) / 2; out[i - 1].to = mid; out[i].from = mid; }
  return out.map((word) => ({ from: Math.round((from + word.from) * 1000) / 1000, to: Math.round((from + word.to) * 1000) / 1000, text: word.text }));
}

// 모델이 낱말을 잘못 띄어 쓴 것을 붙인다. 혼자서는 쓰이지 않는 조사와 어미, 숫자에 붙는 단위만 붙여서 뜻이 바뀌지 않게 한다
const BOUND = /^(?:은|는|을|를|에|의|로|으로|에게|에서|한테|부터|까지|처럼|보다|이랑|이라|이라고|이다|이야|이에요|이예요|에요|예요|입니다|이니까|니까|으니까|라고|라는|라서|다고|다는|네요|거든|거든요|는데|은데|인데|던데|지만|면서|잖아|잖아요|었어|았어|었다|았다|었는데|았는데|습니다|습니까|겠다|겠어|겠네|겠습니다)[.,!?…]*$/;
const ssang = (text) => { const code = text.replace(/[^가-힣]+$/, '').charCodeAt(text.replace(/[^가-힣]+$/, '').length - 1) - 0xac00; return code >= 0 && code < 11172 && code % 28 === 20; }; // 갔, 했처럼 쌍시옷으로 끝나는가
function sticks(before, word) {
  if (word.from - before.to > 0.2 || /[.,!?…]$/.test(before.text)) return false;
  if (BOUND.test(word.text)) return true;
  if (/\d$/.test(before.text) && /^(?:만|천|백|억|원|년|월|일|시|분|초|살|개|명|번|배)(?:[^가-힣]|$)/.test(word.text)) return true;
  if (/들$/.test(before.text) && /^이[.,!?…]*$/.test(word.text)) return true;
  return ssang(before.text) && /^(?:어|다|지|네|고|던|나|는|을|습|으|음|기|거든|잖)/.test(word.text);
}
function mend(list) {
  const out = [];
  for (const word of list) {
    out.push({ ...word });
    while (out.length > 1 && sticks(out.at(-2), out.at(-1))) { const last = out.pop(); out.at(-1).text += last.text; out.at(-1).to = last.to; }
  }
  return out;
}

/** 낱말을 말 한마디씩 묶는다. 쉬는 곳이나 문장이 끝나는 곳에서 끊는다 */
export function lines(list) {
  const out = [];
  for (const word of list) {
    const last = out.at(-1);
    const letters = last ? last.text.length : 0;
    if (!last || word.from - last.to > 0.55 || /[.!?…]$/.test(last.text) || (letters > 34 && word.from - last.to > 0.18) || letters > 60) out.push({ ...word });
    else { last.text += ` ${word.text}`; last.to = word.to; }
  }
  return out;
}

parentPort?.on('message', async ({ id, samples }) => {
  try {
    await open();
    const { list, loud, quiet } = pieces(samples);
    const all = [];
    for (const [i, [from, to]] of list.entries()) {
      const part = samples.subarray(from * HOP, to * HOP);
      let heard = await tokens(part);
      // 이 모델은 우리말 숫자를 아라비아 숫자로 바꾸다가 자주 깨뜨린다. 숫자가 나온 토막은 들리는 그대로 다시 적는다
      if (heard.some((token) => /\d/.test(token.text))) heard = [...await tokens(part, SPOKEN), ...heard.slice(-1).filter((token) => PUNCT.test(token.text.replace('▁', '')))];
      all.push(...mend(join(heard, from / 100, to / 100, loud, quiet)));
      parentPort.postMessage({ id, step: (i + 1) / list.length });
    }
    parentPort.postMessage({ id, result: { words: all, lines: lines(all) } });
  } catch (error) {
    parentPort.postMessage({ id, error: error.message });
  }
});
