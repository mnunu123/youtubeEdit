// 완성본의 한 장을 그린다. 미리보기와 완성본, AI가 보는 화면이 모두 이 함수 하나로 그려져서 서로 다를 수가 없다.
import { at, colorOf, end, mainOf, sourceAt } from './project.js';
import { entrance, layout, paint } from './text.js';

const mix = (a, b, t) => a + (b - a) * t;

/** 이 순간의 카메라: 얼마나 당겼는지, 원본의 어디를 가운데에 두는지 */
export function camera(p, item, f) {
  const t = item.len > 1 ? Math.min(1, Math.max(0, (f - item.at) / (item.len - 1))) : 0;
  let { zoom, x, y } = item.cam;
  if (item.camTo) { zoom = mix(zoom, item.camTo.zoom, t); x = mix(x, item.camTo.x, t); y = mix(y, item.camTo.y, t); }
  const n = ((f - item.at) * 30) / p.fps;
  if (item.fx === 'punch' && n < 9) zoom *= 1 + 0.14 * (1 - (n + 1) / 10) ** 2;
  let dx = 0;
  let dy = 0;
  if (item.fx === 'shake' && n < 14) {
    const power = 26 * (1 - n / 14);
    dx = Math.sin(n * 2.9) * power;
    dy = Math.cos(n * 3.7) * power * 0.7;
    zoom *= 1.05;
  }
  return { zoom, x, y, dx, dy };
}

/** 원본의 어느 네모를 상자의 어디에 놓을지 */
export function fitting(img, box, cam, fit = 'cover') {
  const cover = Math.max(box.w / img.w, box.h / img.h);
  const contain = Math.min(box.w / img.w, box.h / img.h);
  const s = (fit === 'cover' ? cover : contain) * cam.zoom;
  const w = img.w * s;
  const h = img.h * s;
  const slide = (start, size, length, focus) => (length <= size ? start + (size - length) / 2 : Math.min(start, Math.max(start + size - length, start + size / 2 - length * focus)));
  return { x: slide(box.x, box.w, w, cam.x) + (cam.dx ?? 0), y: slide(box.y, box.h, h, cam.y) + (cam.dy ?? 0), w, h, s };
}

function picture(ctx, img, box, cam, item, env) {
  if (item.fit === 'blur') { // 남는 자리를 같은 그림을 뿌옇게 키워서 채운다
    const small = env.canvas(Math.max(2, Math.round(box.w / 26)), Math.max(2, Math.round(box.h / 26)));
    const g = small.getContext('2d');
    const back = fitting(img, { x: 0, y: 0, w: small.width, h: small.height }, { zoom: 1.15, x: 0.5, y: 0.5 });
    g.imageSmoothingQuality = 'high';
    g.drawImage(img.image, back.x, back.y, back.w, back.h);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, box.x, box.y, box.w, box.h);
    ctx.fillStyle = 'rgba(0,0,0,.38)';
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.restore();
  }
  const place = fitting(img, box, cam, item.fit);
  // 상자 밖으로 나가는 부분은 읽지도 그리지도 않는다
  const x0 = Math.max(place.x, box.x - 60);
  const y0 = Math.max(place.y, box.y - 60);
  const x1 = Math.min(place.x + place.w, box.x + box.w + 60);
  const y1 = Math.min(place.y + place.h, box.y + box.h + 60);
  if (x1 <= x0 || y1 <= y0) return;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (img.part) { // 보이는 데만 풀어 둔 그림. 전체에서 그 조각이 놓일 자리에 그린다
    ctx.drawImage(img.image, place.x + img.part.x * place.s, place.y + img.part.y * place.s, img.part.w * place.s, img.part.h * place.s);
    return;
  }
  ctx.drawImage(img.image, (x0 - place.x) / place.s, (y0 - place.y) / place.s, (x1 - x0) / place.s, (y1 - y0) / place.s, x0, y0, x1 - x0, y1 - y0);
}

function clip(ctx, p, item, f, box, env, alpha = 1) {
  ctx.save();
  ctx.beginPath();
  if (box.r) ctx.roundRect(box.x, box.y, box.w, box.h, box.r); else ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  ctx.globalAlpha *= alpha;
  if (!item.media) {
    ctx.fillStyle = item.color || '#000000';
    ctx.fillRect(box.x, box.y, box.w, box.h);
  } else {
    if (item.tone) ctx.filter = `brightness(${item.tone.bright}) contrast(${item.tone.contrast}) saturate(${item.tone.sat})`;
    const img = env.frame(item, sourceAt(p, item, f), f);
    if (img) picture(ctx, img, box, camera(p, item, f), item, env);
    else if (env.empty) env.empty(ctx, box, item);
    if (item.tone) ctx.filter = 'none';
  }
  ctx.restore();
}

function entering(ctx, p, item, f, box, env) {
  const n = f - item.at;
  if (!item.enter || n >= item.enterLen) return false;
  if (item.enter === 'dissolve') {
    const before = mainOf(p).find((other) => end(other) === item.at);
    if (!before) return false;
    clip(ctx, p, before, f, box, env);
    clip(ctx, p, item, f, box, env, (n + 1) / (item.enterLen + 1));
    return true;
  }
  clip(ctx, p, item, f, box, env);
  ctx.save();
  ctx.globalAlpha = 1 - (n + 1) / (item.enterLen + 1);
  ctx.fillStyle = item.enter === 'flash' ? '#FFFFFF' : '#000000';
  ctx.beginPath();
  if (box.r) ctx.roundRect(box.x, box.y, box.w, box.h, box.r); else ctx.rect(box.x, box.y, box.w, box.h);
  ctx.fill();
  ctx.restore();
  return true;
}

const outline = (ctx, r, extra = 0) => { ctx.beginPath(); ctx.roundRect(r.x - extra, r.y - extra, r.w + extra * 2, r.h + extra * 2, r.r || 10); };

function graphic(ctx, p, item, f, env) {
  const t = f - item.at;
  const look = entrance(item.anim, t, p.fps);
  const r = item.rect ?? { x: p.win.x + p.win.w * 0.25, y: p.win.y + p.win.h * 0.25, w: p.win.w * 0.5, h: p.win.h * 0.5, r: 10 };
  const grow = Math.min(1, (t + 1) / 7);
  ctx.save();
  ctx.globalAlpha *= item.alpha * look.alpha;
  ctx.strokeStyle = item.color;
  ctx.fillStyle = item.color;
  ctx.lineWidth = item.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (item.kind) {
    case 'box':
    case 'circle': {
      if (item.dim) {
        ctx.save();
        ctx.fillStyle = `rgba(0,0,0,${item.dim * grow})`;
        ctx.beginPath();
        ctx.rect(p.win.x, p.win.y, p.win.w, p.win.h);
        if (item.kind === 'box') ctx.roundRect(r.x, r.y, r.w, r.h, r.r || 10); else ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
        ctx.fill('evenodd');
        ctx.restore();
      }
      if (item.kind === 'box') outline(ctx, r, 10 * (1 - grow));
      else { ctx.beginPath(); ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, -0.06, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * grow); }
      if (item.width) ctx.stroke();
      break;
    }
    case 'line':
    case 'arrow': {
      const to = item.to ?? { x: r.x + r.w, y: r.y + r.h };
      const x = mix(r.x, to.x, grow);
      const y = mix(r.y, to.y, grow);
      ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(x, y); ctx.stroke();
      if (item.kind === 'arrow') {
        const turn = Math.atan2(to.y - r.y, to.x - r.x);
        const size = item.width * 3.4;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(turn) * size * 0.6, y + Math.sin(turn) * size * 0.6);
        ctx.lineTo(x - Math.cos(turn - 0.5) * size, y - Math.sin(turn - 0.5) * size);
        ctx.lineTo(x - Math.cos(turn + 0.5) * size, y - Math.sin(turn + 0.5) * size);
        ctx.closePath(); ctx.fill();
      }
      break;
    }
    case 'text': {
      const base = p.styles.tell;
      const style = { ...base, font: item.font || base.font, box: null, maxWidth: item.rect ? Math.max(120, r.w) : p.win.w * 0.9 };
      ctx.globalAlpha = item.alpha;
      paint(ctx, layout(ctx, item.text, style, { size: item.size ?? base.size, color: item.color }), r.x + r.w / 2, r.y + r.h / 2, { scale: env.scale, look });
      break;
    }
    case 'image': {
      const img = env.still(item.media);
      if (!img) break;
      const s = Math.min(r.w / img.w, r.h / img.h) * look.scale;
      ctx.translate(0, look.dy);
      if (r.r) { ctx.beginPath(); ctx.roundRect(r.x + (r.w - img.w * s) / 2, r.y + (r.h - img.h * s) / 2, img.w * s, img.h * s, r.r); ctx.clip(); }
      ctx.drawImage(img.image, r.x + (r.w - img.w * s) / 2, r.y + (r.h - img.h * s) / 2, img.w * s, img.h * s);
      break;
    }
    case 'dim':
      ctx.fillStyle = '#000000';
      ctx.fillRect(p.win.x, p.win.y, p.win.w, p.win.h);
      break;
    case 'screen': { // 글씨만 있는 화면
      const base = p.styles.tell;
      ctx.fillStyle = '#000000';
      ctx.globalAlpha = item.alpha;
      ctx.fillRect(p.win.x, p.win.y, p.win.w, p.win.h);
      paint(ctx, layout(ctx, item.text, { ...base, font: item.font || base.font, box: null, stroke: null, shadow: null, maxWidth: p.win.w * 0.88 }, { size: item.size ?? Math.round(base.size * 1.9), color: item.color }), p.win.x + p.win.w / 2, p.win.y + p.win.h / 2, { scale: env.scale, look });
      break;
    }
    case 'mosaic': {
      const small = env.canvas(Math.max(2, Math.round(r.w / 34)), Math.max(2, Math.round(r.h / 34)));
      const g = small.getContext('2d');
      const k = env.scale;
      g.drawImage(ctx.canvas, r.x * k, r.y * k, r.w * k, r.h * k, 0, 0, small.width, small.height);
      ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, r.r || 0); ctx.clip();
      ctx.globalAlpha = 1;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, r.x, r.y, r.w, r.h);
      ctx.imageSmoothingEnabled = true;
      break;
    }
    default:
  }
  ctx.restore();
}

function caption(ctx, p, item, f, env) {
  const base = p.styles[item.kind] ?? p.styles.talk;
  const style = item.font ? { ...base, font: item.font } : base;
  const color = item.color || colorOf(p, item.who) || style.color;
  const laid = layout(ctx, item.text, style, { size: item.size ?? style.size, color, marks: item.marks });
  const spot = item.pos ?? { x: p.w / 2, y: style.y };
  return paint(ctx, laid, spot.x, spot.y, { scale: env.scale, look: entrance(item.anim || style.anim, f - item.at, p.fps), tag: item.tag, tagColor: color });
}

function title(ctx, p, item, f, env) {
  const style = p.styles.title;
  const look = entrance(item.anim, f - item.at, p.fps);
  item.lines.forEach((line, i) => {
    const base = style.lines[Math.min(i, style.lines.length - 1)];
    const y = i < style.lines.length ? base.y : base.y + (i - style.lines.length + 1) * base.size * 1.15;
    paint(ctx, layout(ctx, line.text, { ...style, size: base.size }, { size: line.size ?? base.size, color: line.color ?? base.color }), p.w / 2, y, { scale: env.scale, look });
  });
}

/**
 * @param env.frame(item, seconds, f) → { image, w, h, part? } 또는 null. 영상이나 사진의 그 순간
 *        w와 h는 원본 전체의 크기. part { x, y, w, h }가 있으면 image에는 그 조각만 들어 있다
 * @param env.still(media id) → { image, w, h } 또는 null. 사진
 * @param env.canvas(w, h) → 작은 캔버스
 * @param env.scale 캔버스가 줄어든 비율. 부르기 전에 ctx.scale을 해 둔다
 * @param env.hide 그리지 않을 조각의 번호들 (화면에서 끌고 있는 것)
 */
export function draw(ctx, p, f, env) {
  ctx.save();
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, p.w, p.h);
  const seen = (item) => !env.hide?.has(item.id);
  for (const item of at(p, 'main', f)) if (!entering(ctx, p, item, f, p.win, env)) clip(ctx, p, item, f, p.win, env);
  for (const item of at(p, 'over', f)) {
    const n = f - item.at;
    const fade = Math.min(item.fadeIn ? (n + 1) / (item.fadeIn + 1) : 1, item.fadeOut ? (item.len - n) / (item.fadeOut + 1) : 1);
    clip(ctx, p, item, f, item.box ?? p.win, env, item.alpha * fade);
  }
  for (const item of at(p, 'graphic', f)) if (seen(item)) graphic(ctx, p, item, f, env);
  for (const item of at(p, 'caption', f)) if (seen(item)) caption(ctx, p, item, f, env);
  for (const item of at(p, 'title', f)) if (seen(item)) title(ctx, p, item, f, env);
  ctx.restore();
}

/** 글씨가 놓인 자리. 화면에서 글씨를 눌러 고르고 끌 때 쓴다 */
export function areas(ctx, p, f) {
  const env = { scale: 1 };
  const out = [];
  ctx.save();
  ctx.globalAlpha = 0;
  for (const item of at(p, 'title', f)) {
    const style = p.styles.title;
    item.lines.forEach((line, i) => {
      const base = style.lines[Math.min(i, style.lines.length - 1)];
      const laid = layout(ctx, line.text, { ...style, size: base.size }, { size: line.size ?? base.size });
      const y = i < style.lines.length ? base.y : base.y + (i - style.lines.length + 1) * base.size * 1.15;
      out.push({ id: item.id, line: i, x: p.w / 2 - laid.width / 2, y: y - laid.height / 2, w: laid.width, h: laid.height });
    });
  }
  for (const item of at(p, 'graphic', f)) if (item.rect && !['line', 'arrow', 'dim', 'screen'].includes(item.kind)) out.push({ id: item.id, ...item.rect });
  for (const item of at(p, 'caption', f)) out.push({ id: item.id, ...caption(ctx, p, item, f, env) });
  ctx.restore();
  return out;
}
