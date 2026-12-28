// web/icon.svg를 윈도우 아이콘(windows/icon.ico)으로 바꾼다. 아이콘을 고쳤을 때만 돌린다.
//   node tools/make-icon.mjs
import fs from 'node:fs/promises';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { openBrowser } from '../test/fake/browser.js';

const svg = await fs.readFile(new URL('../web/icon.svg', import.meta.url), 'utf8');
const browser = await openBrowser();
const page = await browser.newPage();
const pictures = [];
for (const size of [16, 20, 24, 32, 40, 48, 64, 256]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  const png = await page.screenshot({ omitBackground: true });
  if (size === 256) { pictures.push({ size, data: png }); continue; }
  // 작은 크기는 오래된 도구도 읽는 비트맵으로 넣는다. 아래에서 위로, 파랑 초록 빨강 투명도 순서
  const image = await loadImage(png);
  const canvas = createCanvas(size, size);
  canvas.getContext('2d').drawImage(image, 0, 0);
  const { data } = canvas.getContext('2d').getImageData(0, 0, size, size);
  const head = Buffer.alloc(40);
  head.writeUInt32LE(40, 0); head.writeInt32LE(size, 4); head.writeInt32LE(size * 2, 8); head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14);
  const body = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) { const a = (y * size + x) * 4; const b = ((size - 1 - y) * size + x) * 4; body[b] = data[a + 2]; body[b + 1] = data[a + 1]; body[b + 2] = data[a]; body[b + 3] = data[a + 3]; }
  const mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size);
  pictures.push({ size, data: Buffer.concat([head, body, mask]) });
}
await browser.close();
const list = Buffer.alloc(6 + pictures.length * 16);
list.writeUInt16LE(1, 2); list.writeUInt16LE(pictures.length, 4);
let at = list.length;
pictures.forEach(({ size, data }, i) => { const o = 6 + i * 16; list[o] = size % 256; list[o + 1] = size % 256; list.writeUInt16LE(1, o + 4); list.writeUInt16LE(32, o + 6); list.writeUInt32LE(data.length, o + 8); list.writeUInt32LE(at, o + 12); at += data.length; });
await fs.writeFile(new URL('../windows/icon.ico', import.meta.url), Buffer.concat([list, ...pictures.map((one) => one.data)]));
console.log(`icon.ico: ${pictures.map((one) => one.size).join(', ')}`);
