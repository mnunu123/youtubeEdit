// 받아쓰기 모델을 진짜로 받아서 연습용 영상의 말을 받아 적어 본다. 239MB를 받으므로 따로 돌린다.
//   node test/ear.js [프로그램 폴더]
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const from = (file) => import(pathToFileURL(path.join(root, file)).href);
const { Ear } = await from('server/media/ear.js');
const { Shelf } = await from('server/media/shelf.js');
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yte-ear-'));
const ear = new Ear({ dir: process.env.YOUTUBEEDIT_EAR || path.join(dir, 'model') });
assert.ok(await ear.can(), '받아쓰기를 돌리는 부품(onnxruntime)을 열지 못했습니다');
if (!(await ear.ready())) { console.log('모델 받는 중'); await ear.download(); }
const shelf = new Shelf({ dir: path.join(dir, 'shelf'), ear });
const media = await shelf.take(path.join(root, 'assets', 'sample', '국숫집 할머니 원본.mp4'), 'm1');
const began = Date.now();
await shelf.quick(media);
const { lines, words } = await shelf.words(media);
console.log(`${((Date.now() - began) / 1000).toFixed(1)}초 걸림`);
for (const line of lines) console.log(`${line.from.toFixed(2)} ${line.text}`);
const all = lines.map((line) => line.text).join(' ').replace(/\s/g, '');
for (const part of ['할머니', '학생', '봉투', '가게', '3000원']) assert.ok(all.includes(part), `"${part}"를 받아 적지 못했습니다`);
assert.ok(words.length > 40 && words.every((word, i) => word.to > word.from && (!i || word.from >= words[i - 1].to - 0.001)), '낱말의 시각이 차례대로가 아닙니다');
console.log('확인: 받아쓰기가 된다');
shelf.close();
await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
process.exit(0);
