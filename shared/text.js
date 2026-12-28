// 글씨의 자리를 잡고 그린다. 미리보기(브라우저)와 완성본(서버)이 같은 코드를 쓴다.
import { weightOf } from './project.js';

const setFont = (ctx, style, size) => {
  ctx.font = `${weightOf(style.font, style.weight)} ${size}px "${style.font}", "Pretendard", sans-serif`;
  ctx.letterSpacing = `${((style.tracking ?? 0) * size).toFixed(2)}px`;
};
const widthOf = (ctx, line) => ctx.measureText(line).width;

/** 폭이 비슷한 두 줄로 나눈다. 나눌 데가 없으면 그대로 둔다 */
function halves(ctx, line) {
  const words = line.split(' ');
  let best = null;
  for (let i = 1; i < words.length; i += 1) {
    const pair = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const wide = Math.max(...pair.map((part) => widthOf(ctx, part)));
    if (!best || wide < best.wide) best = { wide, pair };
  }
  return best?.pair ?? [line];
}

/** 칠할 낱말을 찾아 한 줄을 색이 다른 토막으로 나눈다 */
function runs(line, color, marks) {
  const paint = new Array(line.length).fill(color);
  for (const mark of marks ?? []) for (let i = line.indexOf(mark.text); i >= 0; i = line.indexOf(mark.text, i + mark.text.length)) paint.fill(mark.color, i, i + mark.text.length);
  const out = [];
  for (let i = 0; i < line.length; i += 1) {
    if (out.length && out.at(-1).color === paint[i]) out.at(-1).text += line[i];
    else out.push({ text: line[i], color: paint[i] });
  }
  return out;
}

/**
 * 글을 폭에 맞춘다. 조금 넘치면 글씨를 줄이고, 많이 넘치면 두 줄로 나눈다
 * @param style { font, weight, size, tracking, lineGap, maxWidth, color }
 */
export function layout(ctx, value, style, { size = style.size, color = style.color, marks = [] } = {}) {
  let lines = String(value ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
  let now = size;
  setFont(ctx, style, now);
  const widest = () => Math.max(1, ...lines.map((line) => widthOf(ctx, line)));
  if (widest() > style.maxWidth) {
    const ratio = style.maxWidth / widest();
    if (ratio >= 0.84 || lines.length > 1) now = Math.max(12, Math.floor(now * ratio));
    else lines = lines.flatMap((line) => (widthOf(ctx, line) > style.maxWidth ? halves(ctx, line) : [line]));
    setFont(ctx, style, now);
    if (widest() > style.maxWidth) { now = Math.max(12, Math.floor(now * (style.maxWidth / widest()))); setFont(ctx, style, now); }
  }
  const look = ctx.measureText('한');
  const rise = (look.actualBoundingBoxAscent - look.actualBoundingBoxDescent) / 2;
  const gap = now * (style.lineGap ?? 1.26);
  const rows = lines.map((line) => ({ text: line, width: widthOf(ctx, line) - (style.tracking ?? 0) * now, runs: runs(line, color, marks) }));
  return { style, size: now, rows, rise, gap, width: Math.max(0, ...rows.map((row) => row.width)), height: gap * rows.length };
}

const easeOut = (t) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

/** 나타나는 모양. t는 뜨고 나서 지난 장 수 */
export function entrance(anim, t, fps = 30) {
  const k = 30 / fps;
  const n = t * k;
  switch (anim) {
    case 'fade': return { alpha: Math.min(1, (n + 1) / 9), scale: 1, dy: 0, shown: 1 };
    case 'pop': return { alpha: Math.min(1, (n + 1) / 3), scale: n < 4 ? 0.7 + 0.38 * easeOut((n + 1) / 5) : 1 + 0.08 * Math.max(0, 1 - (n - 3) / 4), dy: 0, shown: 1 };
    case 'rise': return { alpha: Math.min(1, (n + 1) / 6), scale: 1, dy: 34 * (1 - easeOut((n + 1) / 8)), shown: 1 };
    case 'type': return { alpha: 1, scale: 1, dy: 0, shown: null, letters: Math.floor((n + 1) / 1.6) + 1 };
    case 'wipe': return { alpha: 1, scale: 1, dy: 0, shown: Math.min(1, Math.max(0, (n - 1) / 8)) };
    default: return { alpha: 1, scale: 1, dy: 0, shown: 1 };
  }
}

/**
 * 자리를 잡은 글을 그린다. (x, y)는 글 덩어리의 가운데
 * @param scale 지금 캔버스가 줄어든 비율. 그림자는 캔버스의 비율을 따르지 않아서 따로 맞춘다
 * @returns 글이 차지한 자리 { x, y, w, h }
 */
export function paint(ctx, laid, x, y, { scale = 1, look = entrance(''), tag = '', tagColor = '#FFFFFF' } = {}) {
  const { style, size, rows, rise, gap, width, height } = laid;
  const { box, stroke, shadow } = style;
  const padX = box ? box.padX : 0;
  const padY = box ? box.padY : 0;
  const area = { x: x - width / 2 - padX, y: y - height / 2 - padY, w: width + padX * 2, h: height + padY * 2 };
  if (!rows.length) return area;
  ctx.save();
  ctx.globalAlpha *= look.alpha;
  if (look.dy) ctx.translate(0, look.dy);
  if (look.scale !== 1) { ctx.translate(x, y); ctx.scale(look.scale, look.scale); ctx.translate(-x, -y); }

  if (tag) {
    const small = Math.round(size * 0.52);
    setFont(ctx, { ...style, weight: 700, tracking: 0 }, small);
    const wide = widthOf(ctx, tag) + small * 0.9;
    const top = area.y - small * 1.5 - 6;
    ctx.fillStyle = tagColor;
    ctx.beginPath();
    ctx.roundRect(x - wide / 2, top, wide, small * 1.5, small * 0.3);
    ctx.fill();
    ctx.fillStyle = '#111111';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText('한');
    ctx.fillText(tag, x, top + small * 0.75 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  }
  if (box) {
    ctx.save();
    ctx.globalAlpha *= box.alpha ?? 1;
    ctx.fillStyle = box.color;
    ctx.beginPath();
    ctx.roundRect(area.x, area.y, area.w, area.h, box.radius ?? 0);
    ctx.fill();
    ctx.restore();
  }
  if (look.shown !== null && look.shown < 1) {
    ctx.beginPath();
    ctx.rect(area.x - 40, area.y - 40, 40 + padX + width * look.shown, area.h + 80);
    ctx.clip();
  }

  setFont(ctx, style, size);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  let letters = look.letters ?? Infinity;
  const draws = rows.map((row, i) => {
    let left = x - row.width / 2;
    const base = y - height / 2 + gap * (i + 0.5) + rise;
    return row.runs.map((run) => {
      const part = letters >= run.text.length ? run.text : [...run.text].slice(0, Math.max(0, letters)).join('');
      letters -= run.text.length;
      const spot = { text: part, x: left, y: base, color: run.color };
      left += widthOf(ctx, run.text);
      return spot;
    });
  }).flat().filter((spot) => spot.text);

  if (stroke?.width) {
    ctx.save();
    if (shadow) { ctx.shadowColor = shadow.color; ctx.shadowBlur = shadow.blur * scale; ctx.shadowOffsetY = shadow.y * scale; }
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.width * 2 * (size / (style.size ?? size));
    for (const spot of draws) ctx.strokeText(spot.text, spot.x, spot.y);
    ctx.restore();
  } else if (shadow) { ctx.shadowColor = shadow.color; ctx.shadowBlur = shadow.blur * scale; ctx.shadowOffsetY = shadow.y * scale; }
  for (const spot of draws) { ctx.fillStyle = spot.color; ctx.fillText(spot.text, spot.x, spot.y); }
  ctx.restore();
  return area;
}
