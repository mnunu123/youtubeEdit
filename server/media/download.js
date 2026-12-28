// 큰 모델 파일을 받는다. 크기와 SHA-256이 맞을 때만 쓴다.
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

/** 파일이 모두 있는지. list는 { 이름: { size, sha256 } } */
export async function haveFiles(dir, list) {
  for (const [name, { size }] of Object.entries(list)) if ((await fsp.stat(path.join(dir, name)).catch(() => null))?.size !== size) return false;
  return true;
}

/** @param onStep(받은 비율 0~1) */
export async function getFiles({ dir, list, base, onStep = () => {}, signal = null, what }) {
  const total = Object.values(list).reduce((sum, item) => sum + item.size, 0);
  let done = 0;
  for (const [name, { size, sha256 }] of Object.entries(list)) {
    const target = path.join(dir, name);
    if ((await fsp.stat(target).catch(() => null))?.size === size) { done += size; continue; }
    await fsp.mkdir(path.dirname(target), { recursive: true });
    const temp = `${target}.part`;
    const answer = await fetch(`${base}/${name}`, { signal, redirect: 'follow' });
    if (!answer.ok || !answer.body) throw new Error(`${what}을 받지 못했습니다. (${answer.status})`);
    const hash = crypto.createHash('sha256');
    const file = fs.createWriteStream(temp);
    try {
      for await (const chunk of answer.body) {
        hash.update(chunk);
        done += chunk.length;
        if (!file.write(chunk)) await new Promise((resolve) => { file.once('drain', resolve); });
        onStep(Math.min(1, done / total));
      }
      await new Promise((resolve, reject) => { file.end((error) => (error ? reject(error) : resolve())); });
      if (hash.digest('hex') !== sha256) throw new Error(`받은 ${what}이 원래 파일과 다릅니다. 다시 받아 주세요.`);
      await fsp.rename(temp, target);
    } catch (error) {
      file.destroy();
      await fsp.rm(temp, { force: true });
      throw error;
    }
  }
}
