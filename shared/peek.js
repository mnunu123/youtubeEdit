// 아직 다 오지 않은 JSON을 읽는다. AI가 도구에 넘길 내용을 적는 동안 화면에 먼저 보여 줄 때 쓴다.

/** 끊긴 글을 닫아서 읽는다. 읽을 수 없으면 null */
export function peekJson(text) {
  const stack = [];
  let inside = false;
  let slash = false;
  let safe = 0; // 여기까지 자르면 언제나 읽히는 자리
  const marks = [];
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (inside) {
      if (slash) slash = false;
      else if (c === '\\') slash = true;
      else if (c === '"') inside = false;
      continue;
    }
    if (c === '"') inside = true;
    else if (c === '{' || c === '[') { stack.push(c); safe = i + 1; marks.push([safe, stack.length]); } else if (c === '}' || c === ']') { stack.pop(); safe = i + 1; marks.push([safe, stack.length]); } else if (c === ',') { safe = i; marks.push([safe, stack.length]); }
  }
  const close = (body, depth) => body + stack.slice(0, depth).reverse().map((c) => (c === '{' ? '}' : ']')).join('');
  const tries = [];
  if (inside) tries.push(close(`${slash ? text.slice(0, -1) : text.replace(/\\u[0-9a-f]{0,3}$/i, '')}"`, stack.length));
  else tries.push(close(text, stack.length));
  for (const one of tries) {
    try {
      return JSON.parse(one);
    } catch {
      // 키만 있고 값이 아직 없을 때가 많다. 아래에서 안전한 자리까지 물러난다
    }
  }
  for (let k = marks.length - 1; k >= 0 && k > marks.length - 6; k -= 1) {
    const [cut, depth] = marks[k];
    const open = [];
    let quoted = false;
    let esc = false;
    for (const c of text.slice(0, cut)) {
      if (quoted) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') quoted = false; continue; }
      if (c === '"') quoted = true; else if (c === '{' || c === '[') open.push(c); else if (c === '}' || c === ']') open.pop();
    }
    if (open.length !== depth && !Number.isFinite(depth)) continue;
    try {
      return JSON.parse(text.slice(0, cut) + open.reverse().map((c) => (c === '{' ? '}' : ']')).join(''));
    } catch {
      // 한 걸음 더 물러난다
    }
  }
  return null;
}
