// JSON 파일로 저장한다. 쓰다가 꺼져도 깨지지 않게 옆에 새로 쓴 다음 이름을 바꾼다.
import fs from 'node:fs/promises';
import path from 'node:path';

export async function readJson(file, fallback = null) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

const lines = new Map();
/** 같은 파일에 쓰는 일은 차례로 한다 */
export function writeJson(file, value) {
  const text = JSON.stringify(value);
  const next = (lines.get(file) ?? Promise.resolve()).then(async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.new`;
    await fs.writeFile(temp, text);
    for (let turn = 0; ; turn += 1) {
      try {
        await fs.rename(temp, file);
        return;
      } catch (error) { // 윈도우에서는 백신이 잠깐 붙들고 있을 때가 있다
        if (turn >= 5) throw error;
        await new Promise((resolve) => { setTimeout(resolve, 60 * (turn + 1)); });
      }
    }
  });
  lines.set(file, next.catch(() => {}));
  return next;
}
export const settled = () => Promise.all(lines.values());

export const DEFAULTS = {
  model: 'claude-opus-5-6',
  effort: 'high',
  pace: 'normal', // 손 움직임을 보여 주는 빠르기: slow | normal | fast
  outputDir: '',
  guide: '', // 내 편집 기준. 모든 에이전트가 읽는다
  sfxDir: '', // 내 효과음 폴더
  last: '', // 마지막에 연 프로젝트
  claudePath: '',
};
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

export class Settings {
  constructor(file) {
    this.file = file;
    this.value = { ...DEFAULTS };
  }

  async load() {
    Object.assign(this.value, this.clean(await readJson(this.file, {})));
    return this;
  }

  clean(raw) {
    const out = {};
    const text = (key, max) => { if (typeof raw?.[key] === 'string') out[key] = raw[key].slice(0, max); };
    text('outputDir', 500); text('sfxDir', 500); text('claudePath', 500); text('last', 60);
    text('guide', 20000);
    if (typeof raw?.model === 'string' && /^[\w.[\]-]{0,60}$/.test(raw.model)) out.model = raw.model;
    if (EFFORTS.includes(raw?.effort)) out.effort = raw.effort;
    if (['slow', 'normal', 'fast'].includes(raw?.pace)) out.pace = raw.pace;
    return out;
  }

  async set(patch) {
    Object.assign(this.value, this.clean(patch));
    await writeJson(this.file, this.value);
    return this.value;
  }
}
