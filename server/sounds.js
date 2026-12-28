// 효과음 서랍. 프로그램에 들어 있는 소리와, 사용자가 고른 폴더의 소리를 이름으로 찾는다.
import fs from 'node:fs/promises';
import path from 'node:path';
import { kindOf, probe } from './media/ffmpeg.js';
import { ROOT } from './paths.js';

const DIR = path.join(ROOT, 'assets', 'sfx');
const MOST = 600;

export class Sounds {
  constructor() {
    this.own = null;
    this.mine = { dir: '', list: [] };
    this.turn = new Map(); // 여러 벌이 있는 소리는 쓸 때마다 다른 것을 준다
  }

  async load() {
    const raw = JSON.parse(await fs.readFile(path.join(DIR, 'sfx.json'), 'utf8'));
    this.own = Object.entries(raw).map(([name, { files, about, db, seconds }]) => ({ name, about, db, seconds, files, dir: DIR, own: true }));
  }

  /** 사용자의 효과음 폴더를 훑는다. 하위 폴더 이름이 언제 쓰는 소리인지 알려 줄 때가 많아서 함께 적는다 */
  async scan(dir) {
    this.mine = { dir, list: [] };
    if (!dir) return this.mine.list;
    const walk = async (folder, depth) => {
      for (const entry of await fs.readdir(folder, { withFileTypes: true }).catch(() => [])) {
        if (this.mine.list.length >= MOST) return;
        const file = path.join(folder, entry.name);
        if (entry.isDirectory()) { if (depth < 3) await walk(file, depth + 1); continue; }
        if (kindOf(entry.name) !== 'audio') continue;
        const place = path.relative(dir, folder).split(path.sep).filter(Boolean).join(' / ');
        this.mine.list.push({ name: path.basename(entry.name, path.extname(entry.name)).normalize('NFC'), about: place ? `내 폴더: ${place}` : '내 폴더', db: 0, files: [file], own: false });
      }
    };
    await walk(dir, 0);
    return this.mine.list;
  }

  all() {
    return [...this.mine.list, ...(this.own ?? [])];
  }

  find(query = '') {
    const words = String(query).toLowerCase().split(/[\s,]+/).filter(Boolean);
    if (!words.length) return this.all();
    const score = (sound) => words.reduce((sum, word) => sum + (sound.name.toLowerCase().includes(word) ? 3 : 0) + (sound.about.toLowerCase().includes(word) ? 1 : 0), 0);
    return this.all().map((sound) => [score(sound), sound]).filter(([n]) => n > 0).sort((a, b) => b[0] - a[0]).map(([, sound]) => sound);
  }

  /** 들어 보기만 할 파일 */
  peek(name) {
    const sound = this.all().find((item) => item.name === String(name).normalize('NFC'));
    return sound ? (sound.own ? path.join(DIR, sound.files[0]) : sound.files[0]) : null;
  }

  /** 이름으로 하나를 꺼낸다 → { name, file, path, seconds, db } */
  async take(name) {
    const want = String(name).trim().normalize('NFC');
    const sound = this.all().find((item) => item.name === want) ?? this.all().find((item) => item.name.replace(/\s/g, '') === want.replace(/\s/g, ''));
    if (!sound) return null;
    const n = this.turn.get(sound.name) ?? 0;
    this.turn.set(sound.name, n + 1);
    const file = sound.files[n % sound.files.length];
    const full = sound.own ? path.join(DIR, file) : file;
    return { name: sound.name, file: sound.own ? file.replace(/\.\w+$/, '') : path.basename(file), path: full, db: sound.db, seconds: (await probe(full)).dur };
  }
}
