// 연습용 원본 영상을 그린다. 지어낸 국숫집 인터뷰라서 저작권 걱정 없이 프로그램에 넣어 둘 수 있다.
//   node tools/make-sample.mjs <말소리.f32 (44.1kHz)> <marks.json> <나올 파일.mp4>
import { once } from 'node:events';
import fs from 'node:fs';
import { createCanvas } from '../server/media/canvas.js';
import { spawnFfmpeg } from '../server/media/ffmpeg.js';

const [, , VOICE, MARKS, OUT] = process.argv;
const [W, H, FPS] = [1920, 1080, 30];
const { dur, marks } = JSON.parse(fs.readFileSync(MARKS, 'utf8'));
const raw = fs.readFileSync(VOICE);
const voice = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
const level = (t) => { let s = 0; const a = Math.floor(t * 44100); for (let i = a; i < a + 1470 && i < voice.length; i += 1) s += voice[i] ** 2; return Math.min(1, Math.sqrt(s / 1470) * 7); };
const speaking = (t) => marks.find((m) => t >= m.from - 0.05 && t <= m.to + 0.05)?.who ?? '';

const canvas = createCanvas(W, H);
const c = canvas.getContext('2d');
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const noise = Array.from({ length: 200 }, () => ({ a: rand(), b: rand(), c: rand(), d: rand() }));
const fill = (style, path) => { c.fillStyle = style; c.beginPath(); path(); c.fill(); };
const grad = (x0, y0, x1, y1, ...stops) => { const g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach(([p, s]) => g.addColorStop(p, s)); return g; };
const glow = (x, y, r, color, alpha = 1) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)'); c.save(); c.globalAlpha = alpha; c.globalCompositeOperation = 'screen'; c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); c.restore(); };
const words = (text, x, y, size, color, { font = 'Pretendard', weight = 800, turn = 0, align = 'center' } = {}) => { c.save(); c.translate(x, y); c.rotate(turn); c.font = `${weight} ${size}px "${font}"`; c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = color; c.fillText(text, 0, 0); c.restore(); };

function steam(x, y, t, { count = 12, wide = 150, high = 420, size = 60, alpha = 0.16 } = {}) {
  c.save();
  c.filter = 'blur(22px)';
  for (let i = 0; i < count; i += 1) {
    const n = noise[i];
    const life = (t * (0.16 + n.a * 0.12) + n.b) % 1;
    const px = x + (n.c - 0.5) * wide + Math.sin(t * 0.9 + n.d * 9 + life * 4) * 34 * life;
    c.globalAlpha = alpha * Math.sin(life * Math.PI);
    fill('#FFF6E8', () => c.ellipse(px, y - life * high, size * (0.5 + life), size * (0.7 + life * 1.1), 0, 0, 7));
  }
  c.restore();
}

/** 할머니. (x, y)는 턱 아래, s는 크기 */
function grandma(x, y, s, t, { smile = 0.3, look = 0, arm = 0 } = {}) {
  const talk = speaking(t) === 'H' ? level(t) : 0;
  const blink = (t * 0.27) % 1 > 0.965 ? 0.1 : 1;
  const nod = Math.sin(t * 2.1) * 3 * (talk > 0.05 ? 1.6 : 0.6);
  c.save();
  c.translate(x, y + nod * 0.4);
  c.scale(s, s);
  // 몸과 앞치마
  fill('#7A4B5C', () => { c.moveTo(-190, 420); c.bezierCurveTo(-215, 160, -150, 70, -58, 48); c.lineTo(58, 48); c.bezierCurveTo(150, 70, 215, 160, 190, 420); });
  for (let i = 0; i < 26; i += 1) { const n = noise[i + 40]; const px = (n.a - 0.5) * 330; const py = 90 + n.b * 320; if (Math.abs(px) > 92 - py * 0.02) fill(n.c > 0.5 ? '#E9B7A8' : '#F2DDC2', () => c.arc(px, py, 7, 0, 7)); }
  fill('#E8DCC4', () => { c.moveTo(-88, 128); c.lineTo(88, 128); c.lineTo(128, 420); c.lineTo(-128, 420); });
  c.strokeStyle = '#E8DCC4'; c.lineWidth = 15; c.beginPath(); c.moveTo(-74, 134); c.quadraticCurveTo(-66, 82, -34, 52); c.moveTo(74, 134); c.quadraticCurveTo(66, 82, 34, 52); c.stroke();
  if (arm) { c.save(); c.strokeStyle = '#7A4B5C'; c.lineWidth = 62; c.lineCap = 'round'; c.beginPath(); c.moveTo(140, 180); c.quadraticCurveTo(250, 250, 300 + Math.cos(arm) * 34, 196 + Math.sin(arm) * 20); c.stroke(); fill('#DDA583', () => c.arc(316 + Math.cos(arm) * 34, 186 + Math.sin(arm) * 20, 34, 0, 7)); c.restore(); }
  // 목과 머리
  fill('#C98F70', () => c.roundRect(-40, -20, 80, 92, 34));
  c.translate(look * 10, nod);
  fill('#B9B4AE', () => c.arc(0, -292, 58, 0, 7));
  fill('#CFCAC4', () => c.ellipse(0, -138, 152, 160, 0, 0, 7));
  fill('#DDA583', () => { c.ellipse(-128, -92, 24, 34, 0, 0, 7); c.ellipse(128, -92, 24, 34, 0, 0, 7); });
  fill(grad(0, -250, 0, 40, [0, '#EDBE9B'], [1, '#DBA27F']), () => { c.moveTo(-124, -126); c.bezierCurveTo(-128, -10, -74, 38, 0, 38); c.bezierCurveTo(74, 38, 128, -10, 124, -126); c.bezierCurveTo(112, -222, 50, -196, 0, -206); c.bezierCurveTo(-50, -196, -112, -222, -124, -126); });
  fill('#CFCAC4', () => { c.moveTo(-134, -120); c.bezierCurveTo(-120, -240, -30, -238, 6, -204); c.bezierCurveTo(-44, -196, -92, -180, -134, -120); });
  fill('#C3BEB8', () => { c.moveTo(134, -120); c.bezierCurveTo(120, -240, 30, -238, -6, -204); c.bezierCurveTo(44, -196, 92, -180, 134, -120); });
  // 볼, 눈, 주름
  c.save(); c.globalAlpha = 0.34; c.filter = 'blur(8px)'; fill('#E2766A', () => { c.ellipse(-76, -40, 30, 20, 0, 0, 7); c.ellipse(76, -40, 30, 20, 0, 0, 7); }); c.restore();
  c.strokeStyle = '#4A332B'; c.lineCap = 'round'; c.lineWidth = 9;
  for (const side of [-1, 1]) {
    c.beginPath();
    if (smile > 0.6 || blink < 1) c.arc(side * 54 + look * 5, -82, 21, Math.PI * 1.12, Math.PI * 1.88); else c.arc(side * 54 + look * 5, -84, 22, Math.PI * 1.14, Math.PI * 1.86);
    c.stroke();
    if (smile <= 0.6 && blink === 1) fill('#3A2620', () => c.ellipse(side * 54 + look * 8, -90, 10, 11.5, 0, 0, 7));
    c.save(); c.lineWidth = 7; c.strokeStyle = '#A9A29B'; c.beginPath(); c.arc(side * 54, -104, 32, Math.PI * 1.25, Math.PI * 1.75); c.stroke(); c.restore();
    c.save(); c.lineWidth = 3; c.strokeStyle = '#B97F62'; for (const k of [0, 1]) { c.beginPath(); c.moveTo(side * (88 + k * 3), -92 + k * 13); c.lineTo(side * (108 + k * 2), -98 + k * 18); c.stroke(); } c.beginPath(); c.moveTo(side * 38, -44); c.quadraticCurveTo(side * 58, -26, side * 54, -4); c.stroke(); c.restore();
  }
  c.lineWidth = 6; c.strokeStyle = '#C08A6B'; c.beginPath(); c.moveTo(-9, -52); c.quadraticCurveTo(0, -42, 9, -52); c.stroke();
  const open = talk * 25;
  if (open > 3) { fill('#7C2F2E', () => c.ellipse(0, -10 + open * 0.2, 27 + smile * 13 - open * 0.25, open, 0, 0, 7)); fill('#F4E9DD', () => c.rect(-15, -10 - open * 0.7, 30, Math.min(7, open * 0.4))); } else { c.strokeStyle = '#8E4A42'; c.lineWidth = 8; c.beginPath(); c.arc(0, -40 - smile * 6, 42 + smile * 10, Math.PI * (0.32 - smile * 0.06), Math.PI * (0.68 + smile * 0.06)); c.stroke(); }
  c.restore();
}

const SCENES = [
  { to: 7.62, paint: (t) => { // 새벽 골목
    c.fillStyle = grad(0, 0, 0, H, [0, '#141E3C'], [0.45, '#34466F'], [0.72, '#B0715C'], [1, '#3A2A35']); c.fillRect(-60, -60, W + 120, H + 120);
    for (const n of noise.slice(0, 40)) { c.globalAlpha = 0.25 + 0.5 * n.c; fill('#FFFFFF', () => c.arc(n.a * W, n.b * 360, 1.6 + n.d * 1.4, 0, 7)); } c.globalAlpha = 1;
    fill('#1A2140', () => { c.moveTo(-60, 640); [[0, 470], [180, 470], [240, 420], [420, 420], [420, 520], [640, 520], [700, 440], [900, 440], [900, 560], [1180, 560], [1240, 470], [1480, 470], [1480, 540], [1720, 540], [1780, 450], [1990, 450], [1990, 1160], [-60, 1160]].forEach(([x, y]) => c.lineTo(x, y)); });
    fill('#221C2B', () => c.rect(-60, 900, W + 120, 260));
    fill('#4B2F33', () => c.rect(360, 330, 1000, 610)); fill('#33212A', () => c.rect(330, 290, 1060, 62));
    fill(grad(0, 440, 0, 900, [0, '#FFD98C'], [1, '#E98F47']), () => { c.rect(420, 470, 440, 330); });
    c.strokeStyle = '#33212A'; c.lineWidth = 16; c.beginPath(); c.moveTo(640, 470); c.lineTo(640, 800); c.moveTo(420, 630); c.lineTo(860, 630); c.stroke();
    fill('#F3B463', () => c.rect(930, 430, 320, 510)); fill(grad(0, 430, 0, 940, [0, '#FFE2A0'], [1, '#D97E43']), () => c.rect(950, 450, 280, 490));
    for (const [i, word] of ['국', '수'].entries()) { const x = 960 + i * 134; const sway = Math.sin(t * 1.3 + i) * 5; fill('#B33A34', () => { c.moveTo(x, 440); c.lineTo(x + 126, 440); c.lineTo(x + 126 + sway, 606); c.lineTo(x + sway, 606); }); words(word, x + 63 + sway * 0.6, 526, 92, '#FBEFD9', { font: 'Black Han Sans', weight: 400 }); }
    glow(640, 640, 560, '#FF9E4A', 0.35); glow(1090, 640, 520, '#FFB45E', 0.32);
    steam(470, 330, t, { count: 9, wide: 60, high: 330, size: 54, alpha: 0.13 });
    fill('#2A2433', () => c.rect(1640, 250, 18, 700)); fill('#FFE9B8', () => c.ellipse(1600, 262, 54, 22, 0, 0, 7)); glow(1600, 300, 420, '#FFD48A', 0.4);
    grandma(1448, 832, 0.92, t, { smile: 0.4, look: -0.8 });
  } },
  { to: 20.86, paint: (t) => { // 육수 솥
    c.fillStyle = grad(0, 0, 0, H, [0, '#A8896A'], [1, '#6E533F']); c.fillRect(-60, -60, W + 120, H + 120);
    c.strokeStyle = 'rgba(70,48,34,.28)'; c.lineWidth = 5; for (let y = -40; y < 760; y += 92) { c.beginPath(); c.moveTo(-60, y); c.lineTo(W + 60, y); c.stroke(); for (let x = (Math.round(y / 92) % 2) * 80 - 60; x < W + 60; x += 160) { c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + 92); c.stroke(); } }
    fill('#4A382D', () => c.rect(-60, 812, W + 120, 340)); fill('#5F4839', () => c.rect(-60, 800, W + 120, 26));
    for (const [x, h] of [[1650, 150], [1740, 190], [1820, 130]]) { fill('#8C5A3C', () => c.roundRect(x, 802 - h, 66, h, 12)); fill('#C98A4F', () => c.rect(x + 8, 802 - h * 0.6, 50, h * 0.3)); }
    glow(1180, 860, 340, '#4A8BFF', 0.35);
    for (let i = 0; i < 16; i += 1) { const x = 1010 + i * 24; const h = 30 + 12 * Math.sin(t * 17 + i * 2.1); fill('rgba(110,170,255,.85)', () => { c.moveTo(x - 9, 848); c.quadraticCurveTo(x, 848 - h * 1.7, x + 9, 848); }); }
    grandma(560, 700, 1.12, t, { smile: t > 16.7 ? 0.05 : 0.25, look: 0.9, arm: t * 2.2 });
    fill(grad(860, 0, 1500, 0, [0, '#7E858B'], [0.28, '#D9DEE1'], [0.55, '#A3AAB0'], [1, '#61676D']), () => c.roundRect(870, 470, 620, 352, [16, 16, 60, 60])); fill('#C9CFD3', () => c.ellipse(1180, 472, 318, 60, 0, 0, 7)); fill(grad(0, 430, 0, 520, [0, '#C99A55'], [1, '#E7C27C']), () => c.ellipse(1180, 474, 286, 46, 0, 0, 7));
    for (let i = 0; i < 9; i += 1) { const n = noise[i + 90]; const life = (t * (0.7 + n.a) + n.b) % 1; c.globalAlpha = 0.6 * (1 - life); fill('#FBE7B8', () => c.ellipse(960 + n.c * 440, 460 + n.d * 26, 10 + life * 16, 5 + life * 6, 0, 0, 7)); } c.globalAlpha = 1;
    c.save(); c.translate(1010 + Math.cos(t * 2.2) * 52, 462 + Math.sin(t * 2.2) * 10); c.rotate(-0.5); c.strokeStyle = '#8A6A46'; c.lineWidth = 20; c.lineCap = 'round'; c.beginPath(); c.moveTo(0, 0); c.lineTo(-20, -210); c.stroke(); c.restore();
    steam(1180, 440, t, { count: 22, wide: 480, high: 560, size: 96, alpha: 0.24 });
  } },
  { to: 33.42, paint: (t) => { // 삼천 원짜리 국수
    c.fillStyle = grad(0, 0, 0, H, [0, '#C9A27A'], [1, '#8E6647']); c.fillRect(-60, -60, W + 120, H + 120);
    glow(420, 160, 720, '#FFE1A6', 0.5);
    fill('#3B4A3E', () => c.roundRect(150, 150, 520, 360, 14)); c.strokeStyle = '#8A6242'; c.lineWidth = 20; c.stroke();
    words('잔치국수', 410, 270, 92, '#F4EFE0', { font: 'Jua', weight: 400 }); words('3,000원', 410, 396, 104, '#FFD75E', { font: 'Jua', weight: 400 });
    grandma(1230, 640, 1.24, t, { smile: t > 29 ? 0.15 : 0.45, look: -0.4 });
    fill('#6A4630', () => c.rect(-60, 830, W + 120, 330)); fill('#815A3F', () => c.rect(-60, 816, W + 120, 34));
    c.save(); c.globalAlpha = 0.35; c.filter = 'blur(14px)'; fill('#2A1A12', () => c.ellipse(560, 966, 330, 44, 0, 0, 7)); c.restore();
    fill(grad(260, 0, 860, 0, [0, '#D8CDB9'], [0.4, '#FBF6EA'], [1, '#BFB29B']), () => { c.moveTo(250, 760); c.bezierCurveTo(270, 960, 410, 984, 560, 984); c.bezierCurveTo(710, 984, 850, 960, 870, 760); }); fill('#EFE6D3', () => c.ellipse(560, 762, 312, 74, 0, 0, 7)); fill('#D9AE6B', () => c.ellipse(560, 768, 284, 58, 0, 0, 7));
    c.save(); c.beginPath(); c.ellipse(560, 768, 280, 56, 0, 0, 7); c.clip(); c.lineCap = 'round'; for (let i = 0; i < 34; i += 1) { const n = noise[i + 120]; c.strokeStyle = i % 3 ? '#F8EBCB' : '#E9D3A2'; c.lineWidth = 9; c.beginPath(); c.ellipse(560 + (n.a - 0.5) * 130, 766 + (n.b - 0.5) * 34, 60 + n.c * 170, 14 + n.d * 30, (n.a - 0.5) * 0.3, n.b * 6, n.b * 6 + 2.6); c.stroke(); } c.restore();
    for (let i = 0; i < 14; i += 1) { const n = noise[i + 150]; fill(i % 3 ? '#4F8A45' : '#D9573F', () => c.ellipse(470 + n.a * 180, 744 + n.b * 34, 13, 7, n.c * 3, 0, 7)); } fill('#F7D35B', () => c.roundRect(600, 730, 96, 22, 8));
    steam(560, 740, t, { count: 14, wide: 330, high: 470, size: 70, alpha: 0.2 });
  } },
  { to: 46.2, paint: (t) => { // 벽에 붙은 종이
    c.fillStyle = grad(0, 0, W, H, [0, '#D3B28C'], [1, '#9A7452']); c.fillRect(-60, -60, W + 120, H + 120);
    for (const n of noise.slice(0, 60)) { c.globalAlpha = 0.08; fill('#6B4B33', () => c.ellipse(n.a * W, n.b * H, 30 + n.c * 90, 8 + n.d * 18, n.a * 3, 0, 7)); } c.globalAlpha = 1;
    glow(640, 330, 760, '#FFE6B4', 0.45);
    c.save(); c.translate(610, 340); c.rotate(-0.035); c.scale(0.86, 0.86);
    c.save(); c.globalAlpha = 0.3; c.filter = 'blur(16px)'; fill('#3A2415', () => c.rect(-372, -262, 760, 540)); c.restore();
    fill('#FBF3DF', () => c.rect(-380, -272, 760, 530)); c.strokeStyle = 'rgba(120,150,190,.35)'; c.lineWidth = 3; for (let y = -160; y < 250; y += 78) { c.beginPath(); c.moveTo(-340, y); c.lineTo(340, y); c.stroke(); }
    words('할머니,', -330, -196, 74, '#2D3E63', { font: 'Jua', weight: 400, align: 'left' }); words('저 취직했어요!', -330, -86, 88, '#2D3E63', { font: 'Jua', weight: 400, align: 'left' }); words('그때 국수, 안 잊었습니다', -330, 60, 58, '#2D3E63', { font: 'Jua', weight: 400, align: 'left' });
    fill('rgba(240,214,130,.85)', () => { c.rect(-70, -306, 150, 54); }); c.restore();
    c.save(); c.translate(560, 716); c.rotate(0.05); c.save(); c.globalAlpha = 0.35; c.filter = 'blur(14px)'; fill('#3A2415', () => c.rect(-236, -88, 486, 200)); c.restore(); fill('#F6F1E6', () => c.rect(-240, -96, 480, 196)); c.strokeStyle = '#D6CCB8'; c.lineWidth = 5; c.beginPath(); c.moveTo(-240, -96); c.lineTo(0, 24); c.lineTo(240, -96); c.stroke(); words('국수 값', 0, 58, 52, '#8E3B34', { font: 'Jua', weight: 400 }); c.restore();
    grandma(1490, 690, 1.18, t, { smile: t > 41 ? 0.8 : 0.35, look: -0.9 });
  } },
  { to: 999, paint: (t) => { // 웃는 얼굴
    c.fillStyle = grad(0, 0, 0, H, [0, '#8E5B3A'], [1, '#4A2C20']); c.fillRect(-60, -60, W + 120, H + 120);
    c.save(); c.filter = 'blur(26px)'; for (const n of noise.slice(60, 84)) { c.globalAlpha = 0.16 + n.c * 0.2; fill(n.d > 0.5 ? '#FFC876' : '#FF9F55', () => c.arc(n.a * W, n.b * 800, 40 + n.c * 80, 0, 7)); } c.restore();
    grandma(960, 616, 1.5, t, { smile: 0.9 });
    glow(500, 200, 900, '#FFD08A', 0.3);
  } },
];

const enc = spawnFfmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-', '-f', 'f32le', '-ar', '44100', '-ac', '1', '-i', VOICE,
  '-filter_complex', `anoisesrc=color=brown:amplitude=0.012:duration=${dur}:sample_rate=48000[room];[1:a]aresample=48000,volume=1.15[v];[v][room]amix=inputs=2:normalize=0,pan=stereo|c0=c0|c1=c0[a]`,
  '-map', '0:v', '-map', '[a]', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '27', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', '-shortest', '-y', OUT], { input: true });
enc.stdout.resume();
const only = process.env.ONLY ? Number(process.env.ONLY) : null;
for (let f = 0; f < Math.floor(dur * FPS); f += 1) {
  const t = only ?? f / FPS;
  const scene = SCENES.find((s) => t < s.to);
  c.save();
  c.translate(W / 2 + Math.sin(t * 0.8) * 7 + Math.sin(t * 2.3) * 2, H / 2 + Math.cos(t * 0.7) * 5); // 손에 든 카메라처럼 조금씩 흔들린다
  c.scale(1.02, 1.02); c.translate(-W / 2, -H / 2);
  scene.paint(t);
  c.restore();
  if (only !== null) { fs.writeFileSync(OUT.replace(/\.mp4$/, '.jpg'), canvas.toBuffer('image/jpeg', 90)); process.exit(0); }
  if (!enc.stdin.write(Buffer.from(canvas.data()))) await once(enc.stdin, 'drain');
}
enc.stdin.end();
const end = await enc.done;
if (end.code) { console.error(end.words); process.exit(1); }
console.log(`${OUT} ${(fs.statSync(OUT).size / 1e6).toFixed(1)}MB`);
