// 서버에서 그림을 그리는 준비: 글꼴을 올리고, 작은 캔버스와 사진을 만든다.
import path from 'node:path';
import { GlobalFonts, ImageData, createCanvas, loadImage } from '@napi-rs/canvas';
import { FONTS } from '../../shared/project.js';
import { ROOT } from '../paths.js';

for (const { family, weights } of FONTS) for (const file of Object.values(weights)) GlobalFonts.registerFromPath(path.join(ROOT, 'assets', 'fonts', file), family);

export { createCanvas, loadImage };

/** ffmpeg이 준 날것의 그림(rgba)을 캔버스로 */
export function toCanvas(raw, w, h, into = null) {
  const canvas = into ?? createCanvas(w, h);
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(raw.buffer, raw.byteOffset, w * h * 4), w, h), 0, 0);
  return canvas;
}
