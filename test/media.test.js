// 여러 가지 모양의 재료를 넣어 본다. 시험에 쓸 파일은 그 자리에서 만든다.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { apply } from '../shared/ops.js';
import { newProject, total } from '../shared/project.js';
import { plan } from '../shared/sound.js';
import { createCanvas, loadImage, toCanvas } from '../server/media/canvas.js';
import { Eyes } from '../server/media/eyes.js';
import { ffmpeg, grab, kindOf, probe, soundArgs } from '../server/media/ffmpeg.js';
import { makeFilm } from '../server/media/film.js';
import { mix } from '../server/media/mix.js';
import { Shelf } from '../server/media/shelf.js';

let dir;
let shelf;
const news = [];
const ear = { can: async () => true, ready: async () => true, close() {}, async hear(samples, { onStep }) { onStep(1); return { words: [{ from: 0.1, to: 0.4, text: `${(samples.length / 16000).toFixed(0)}초` }], lines: [{ from: 0.1, to: 0.4, text: '한 토막' }] }; } };
before(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yte-media-')); shelf = new Shelf({ dir: path.join(dir, 'shelf'), ear, tell: (id, one) => news.push({ id, ...one }) }); });
after(async () => { shelf.close(); await fs.rm(dir, { recursive: true, force: true }).catch(() => {}); });

const at = (name) => path.join(dir, name);
/** 왼쪽 위는 빨강, 오른쪽 위는 초록, 아래는 파랑인 영상 */
const PICTURE = (w, h, fps) => `color=c=blue:s=${w}x${h}:r=${fps}:d=3,drawbox=x=0:y=0:w=${w / 2}:h=${h / 2}:color=red:t=fill,drawbox=x=${w / 2}:y=0:w=${w / 2}:h=${h / 2}:color=lime:t=fill`;
async function make(name, { w = 640, h = 360, fps = 30, sound = true, extra = [], codec = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'] } = {}) {
  await ffmpeg(['-f', 'lavfi', '-i', PICTURE(w, h, fps), ...(sound ? ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=3'] : []), ...codec, ...(sound ? ['-shortest'] : []), ...extra, '-y', at(name)], '시험 영상을 만드는');
  return at(name);
}
const near = (pixel, want, gap = 40) => want.every((v, i) => Math.abs(pixel[i] - v) <= gap);
const RED = [254, 0, 0]; const LIME = [0, 255, 1]; const BLUE = [0, 0, 254];
/** 완성본의 한 순간에서 점들의 색을 읽는다 */
async function dots(file, seconds, points) {
  const info = await probe(file);
  const raw = await grab(['-ss', String(seconds), '-i', file, '-frames:v', '1', '-vf', 'scale=in_color_matrix=bt709,format=rgba', '-f', 'rawvideo', '-'], '한 장면을 꺼내는');
  const data = toCanvas(raw, info.w, info.h).getContext('2d');
  return points.map(([x, y]) => [...data.getImageData(Math.round(x), Math.round(y), 1, 1).data].slice(0, 3));
}
async function film(items, media, more = {}) {
  let p = { ...newProject({ id: 'test', frame: 'full' }), ...more };
  for (const one of media) p = apply(p, { type: 'media.add', media: one }).project;
  p = apply(p, { type: 'main.insert', clips: items }).project;
  const file = at(`film${Math.random().toString(36).slice(2, 7)}.mp4`);
  return { p, made: await makeFilm({ project: p, parts: plan(p, []), file, eyes: new Eyes({ shelf }), dir: at('work'), quality: 'fast' }) };
}

test('파일 이름으로 종류를 가린다', () => {
  assert.equal(kindOf('여행.MP4'), 'video');
  assert.equal(kindOf('녹음.m4a'), 'audio');
  assert.equal(kindOf('사진.JPeG'), 'image');
  assert.equal(kindOf('문서.pdf'), null);
});

test('휴대폰으로 세워 찍은 영상은 세워서 나온다', async () => {
  const flat = await make('flat.mp4');
  await ffmpeg(['-display_rotation', '90', '-i', flat, '-c', 'copy', '-y', at('turned.mp4')], '돌리는');
  const media = await shelf.take(at('turned.mp4'), 'm1');
  assert.deepEqual([media.w, media.h], [360, 640]);
  const { made } = await film([{ media: 'm1', in: 0.5, len: 30 }], [media]);
  const [a, b, c] = await dots(made.file, 0.5, [[200, 300], [200, 1600], [900, 900]]);
  // 왼쪽으로 90도 돌면 오른쪽 위(초록)가 왼쪽 위로, 왼쪽 위(빨강)가 왼쪽 아래로 간다
  assert.ok(near(a, LIME) && near(b, RED) && near(c, BLUE), JSON.stringify([a, b, c]));
});

test('60프레임, 소리 없는 영상, webm도 같은 색과 길이로 나온다', async () => {
  const [fast, mute, web] = [await make('fast.mp4', { fps: 60 }), await make('mute.mp4', { sound: false }), await make('web.webm', { codec: ['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-pix_fmt', 'yuv420p'] })];
  const list = await Promise.all([fast, mute, web].map((file, i) => shelf.take(file, `m${i + 1}`)));
  assert.deepEqual(list.map((one) => one.hasAudio), [true, false, true]);
  const { made } = await film(list.map((one) => ({ media: one.id, in: 1, len: 30, cam: { zoom: 1, x: 0.5, y: 0.5 }, fit: 'contain' })), list);
  assert.ok(Math.abs(made.seconds - 3) < 0.01);
  const info = await probe(made.file);
  assert.deepEqual([info.w, info.h, Math.round(info.fps)], [1080, 1920, 30]);
  assert.ok(Math.abs(info.dur - 3) < 0.12, String(info.dur));
  for (const seconds of [0.5, 1.5, 2.5]) {
    const [a, b, c] = await dots(made.file, seconds, [[270, 800], [810, 800], [540, 1100]]);
    assert.ok(near(a, RED) && near(b, LIME) && near(c, BLUE), `${seconds}초 ${JSON.stringify([a, b, c])}`);
  }
});

test('방향이 적힌 사진은 미리보기와 완성본에서 똑같이 선다', async () => {
  const canvas = createCanvas(600, 400);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0000FF'; ctx.fillRect(0, 0, 600, 400);
  ctx.fillStyle = '#FF0000'; ctx.fillRect(0, 0, 300, 200);
  const jpg = canvas.toBuffer('image/jpeg', 95);
  const tiff = Buffer.alloc(26);
  tiff.write('II', 0); tiff.writeUInt16LE(42, 2); tiff.writeUInt32LE(8, 4); tiff.writeUInt16LE(1, 8); tiff.writeUInt16LE(0x0112, 10); tiff.writeUInt16LE(3, 12); tiff.writeUInt32LE(1, 14); tiff.writeUInt16LE(6, 18);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  await fs.writeFile(at('turned.jpg'), Buffer.concat([jpg.subarray(0, 2), head, body, jpg.subarray(2)]));
  const media = await shelf.take(at('turned.jpg'), 'm1');
  assert.deepEqual([media.kind, media.w, media.h], ['image', 400, 600]);
  const { made } = await film([{ media: 'm1', in: 0, len: 15, fit: 'contain' }], [media]);
  const [a, b] = await dots(made.file, 0.2, [[800, 400], [200, 400]]); // 오른쪽으로 90도 돌면 빨강은 오른쪽 위
  assert.ok(near(a, RED) && near(b, BLUE), JSON.stringify([a, b]));
});

test('소리만 있는 파일과 긴 소리를 받아 적는다', async () => {
  await ffmpeg(['-f', 'lavfi', '-i', 'sine=frequency=300:duration=1300', '-c:a', 'libmp3lame', '-b:a', '32k', '-y', at('long.mp3')], '긴 소리를 만드는');
  const media = await shelf.take(at('long.mp3'), 'm9');
  assert.equal(media.kind, 'audio');
  await shelf.quick(media);
  const words = await shelf.words(media);
  assert.ok(words.words.length >= 2, '10분마다 끊어서 받아 적는다');
  assert.ok(words.words[1].from > 500 && words.words[1].from < 640, String(words.words[1].from));
  const peaks = await shelf.peaks(media);
  assert.ok(Math.abs(peaks.length - 1300 * 50) < 60, String(peaks.length));
  assert.ok(news.some((one) => one.id === 'm9' && one.hearing > 0 && one.hearing < 1), '어디까지 했는지 알려 준다');
});

test('필름띠와 미리보기용 영상을 만든다', async () => {
  const media = await shelf.take(at('flat.mp4'), 'm5');
  await shelf.quick(media);
  const { strip } = shelf.state(media);
  assert.ok(strip.count >= 5 && strip.h === 90);
  const image = await loadImage(shelf.file(media, 'strip.jpg'));
  assert.equal(image.width, strip.w * strip.cols);
  await shelf.proxy(media);
  const small = await probe(shelf.file(media, 'proxy.mp4'));
  assert.ok(Math.abs(small.dur - media.dur) < 0.1 && small.codec === 'h264');
  assert.ok((await shelf.still(media.key, 1)).length > 500, '목록에 쓸 작은 그림');
});

/** 소리가 나기 시작하는 시각들(초) */
async function beeps(args) {
  const raw = await grab([...args, '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], '소리를 읽는');
  const x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const list = [];
  let last = -1e9;
  for (let i = 0; i < x.length; i += 1) if (Math.abs(x[i]) > 0.1) { if (i - last > 4800) list.push(i / 48000); last = i; }
  return list;
}
const close = (list, want, gap = 0.03) => assert.ok(list.length === want.length && want.every((t, i) => Math.abs(list[i] - t) <= gap), `${list.map((t) => t.toFixed(3))} ≠ ${want}`);

test('소리가 늦게 시작하거나 중간에 틈이 있어도 화면과 맞는다', async () => {
  // 소리는 0.5초 늦게 시작하고, 2초를 지나서 0.3초가 빈다. 그래서 1초와 3초의 삐 소리는 1.5초와 3.8초에 나야 한다
  const file = at('gap.mp4');
  await ffmpeg(['-f', 'lavfi', '-i', 'color=c=blue:s=320x180:r=30:d=6', '-itsoffset', '0.5', '-f', 'lavfi', '-i', "aevalsrc='0.6*sin(2*PI*1000*t)*(between(t,1,1.1)+between(t,3,3.1))':d=5", '-af', 'asetpts=PTS+gte(T\\,2)*0.3/TB', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-y', file], '틈이 있는 영상을 만드는');
  const media = await shelf.take(file, 'm1');
  close(await beeps(soundArgs(file, 0, 6)), [1.5, 3.8]);
  close(await beeps(soundArgs(file, 1.2, 4)), [0.3, 2.6]);
  close(await beeps(soundArgs(file, 1.2, 4, 2)), [0.15, 1.3], 0.05);
  const { made } = await film([{ media: 'm1', in: 1, len: 45 }, { media: 'm1', in: 3.5, len: 45 }], [media]);
  close(await beeps(['-i', made.file]), [0.5, 1.8], 0.04);
});

test('긴 소리를 나누어 꺼내도 이은 자리가 티 나지 않는다', async () => {
  // 1분마다 나누어 꺼낸다. 끊기지 않는 소리의 이은 자리가 앞뒤와 똑같이 이어져야 한다
  const file = at('tone.m4a');
  await ffmpeg(['-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*200*t)':d=130", '-c:a', 'aac', '-b:a', '192k', '-y', file], '긴 소리를 만드는');
  const folder = await fs.mkdtemp(at('mix'));
  const { file: out } = await mix({ parts: [{ media: 'm1', in: 2.345, at: 0, dur: 125, speed: 1, points: [[0, 1], [125, 1]] }], seconds: 125, pathOf: () => file, dir: folder });
  const raw = await grab(['-ss', '59.9', '-t', '0.2', '-i', out, '-ac', '1', '-f', 'f32le', '-'], '이은 자리를 읽는');
  const x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const top = Math.max(...x.map(Math.abs));
  let worst = 0;
  for (let i = 1; i < x.length; i += 1) worst = Math.max(worst, Math.abs(x[i] - x[i - 1]));
  assert.ok(worst < top * ((2 * Math.PI * 200) / 48000) * 1.3, `튀는 폭 ${worst.toFixed(4)}, 소리의 폭 ${top.toFixed(3)}`);
});

test('빠르기를 바꾼 조각은 길이가 맞는다', async () => {
  const media = await shelf.take(at('flat.mp4'), 'm1');
  const { p, made } = await film([{ media: 'm1', in: 0, len: 30, speed: 2 }, { media: 'm1', in: 0, len: 30, speed: 0.5 }], [media]);
  assert.equal(total(p), 60);
  assert.ok(Math.abs((await probe(made.file)).dur - 2) < 0.12);
});

test('읽을 수 없는 파일은 까닭을 알려 준다', async () => {
  await fs.writeFile(at('broken.mp4'), 'not a video');
  await assert.rejects(shelf.take(at('broken.mp4'), 'm1'), (error) => /읽을 수 없는/.test(error.message));
  await assert.rejects(shelf.take(at('note.txt'), 'm1'), (error) => /다룰 수 없는/.test(error.message));
});
