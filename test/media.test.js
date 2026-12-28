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
import { ffmpeg, grab, kindOf, probe } from '../server/media/ffmpeg.js';
import { makeFilm } from '../server/media/film.js';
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
