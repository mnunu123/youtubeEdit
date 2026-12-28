// 어떤 소리를 언제, 얼마나 크게 낼지 정한다. 미리보기와 완성본이 같은 계획을 쓴다.
import { audible, end, isSound, sourceEnd } from './project.js';

const gain = (db) => 10 ** (db / 20);
const EDGE = 0.008; // 자른 자리에서 '틱' 소리가 나지 않게 아주 짧게 줄인다
const HOLD = 0.35; // 말과 말 사이가 이보다 짧으면 음악을 다시 키우지 않는다

/** 말이 들리는 구간들 [[처음, 끝]] 초. 받아쓰기가 있으면 낱말로, 없으면 소리가 있는 조각으로 */
export function talking(p, speech, words = {}) {
  const spans = speech.map((word) => [word.at / p.fps, word.to / p.fps]);
  for (const item of Object.values(p.items)) {
    const heard = words[item.media];
    if (item.lane === 'voice' && !heard && audible(p, item)) spans.push([item.at / p.fps, end(item) / p.fps]);
    if (item.lane === 'main' && !heard && audible(p, item)) spans.push([item.at / p.fps, end(item) / p.fps]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [from, to] of spans) {
    if (out.length && from - out.at(-1)[1] < HOLD) out.at(-1)[1] = Math.max(out.at(-1)[1], to);
    else out.push([from, to]);
  }
  return out;
}

/**
 * @param talks talking()의 결과
 * @returns [{ id, lane, media, in, at, dur, speed, points: [[초, 크기]] }] at과 points의 초는 완성본의 시각
 */
export function plan(p, talks = []) {
  const out = [];
  const items = Object.values(p.items).filter((item) => (isSound(item.lane) || item.lane === 'main' || item.lane === 'over') && audible(p, item));
  for (const item of items) {
    const at = item.at / p.fps;
    const dur = item.len / p.fps;
    const level = gain(item.volume ?? 0);
    const joins = (other, seam) => other && other.media === item.media && other.speed === item.speed && Math.abs(seam) < 0.002 && audible(p, other);
    const before = item.lane === 'main' ? items.find((other) => other.lane === 'main' && end(other) === item.at) : null;
    const after = item.lane === 'main' ? items.find((other) => other.lane === 'main' && other.at === end(item)) : null;
    const rise = item.fadeIn ? item.fadeIn / p.fps : joins(before, before ? sourceEnd(p, before) - item.in : 1) ? 0 : EDGE;
    const fall = item.fadeOut ? item.fadeOut / p.fps : joins(after, after ? sourceEnd(p, item) - after.in : 1) ? 0 : EDGE;
    let points = [[at, rise ? 0 : level]];
    if (rise) points.push([at + Math.min(rise, dur / 2), level]);
    if (fall) points.push([at + dur - Math.min(fall, dur / 2), level]);
    points.push([at + dur, fall ? 0 : level]);
    if (item.lane === 'music' && item.duck !== false && p.duck > 0) points = under(points, talks, gain(-p.duck));
    out.push({ id: item.id, lane: item.lane, media: item.media, in: item.in ?? 0, at, dur, speed: item.speed ?? 1, points });
  }
  return out.sort((a, b) => a.at - b.at);
}

const valueAt = (points, t) => {
  if (t <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i += 1) if (t <= points[i][0]) {
    const [[a, x], [b, y]] = [points[i - 1], points[i]];
    return b === a ? y : x + ((y - x) * (t - a)) / (b - a);
  }
  return points.at(-1)[1];
};
export const levelAt = valueAt;

/** 말하는 동안 음악을 낮춘다. 말보다 조금 먼저 내려가고 천천히 올라온다 */
function under(points, talks, low) {
  const duck = [];
  for (const [from, to] of talks) duck.push([from - 0.18, 1], [from - 0.02, low], [to + 0.12, low], [to + 0.6, 1]);
  duck.sort((a, b) => a[0] - b[0]);
  const clean = [];
  for (const point of duck) { // 다시 올라오기 전에 다음 말이 시작하면 그냥 낮게 둔다
    if (clean.length && point[0] <= clean.at(-1)[0]) { clean.at(-1)[1] = Math.min(clean.at(-1)[1], point[1]); continue; }
    clean.push([...point]);
  }
  if (!clean.length) return points;
  const start = points[0][0];
  const stop = points.at(-1)[0];
  const times = [...new Set([...points.map(([t]) => t), ...clean.map(([t]) => t).filter((t) => t > start && t < stop)])].sort((a, b) => a - b);
  return times.map((t) => [t, valueAt(points, t) * valueAt(clean, t)]);
}
