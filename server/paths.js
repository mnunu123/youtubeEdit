import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 설정과 중간 파일(미리보기용 영상, 모델)을 두는 곳. 사용자가 직접 열 일은 거의 없다 */
export function dataDir(env = process.env, platform = process.platform) {
  if (env.YOUTUBEEDIT_HOME) return path.resolve(env.YOUTUBEEDIT_HOME);
  if (platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'youtubeEdit');
  if (platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'youtubeEdit');
  return path.join(env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'youtubeedit');
}

/** 완성본을 저장하는 기본 폴더. 탐색기에서 바로 보이는 자리에 둔다 */
export const defaultOutputDir = () => path.join(os.homedir(), 'Videos', 'youtubeEdit 완성본');

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
/** 윈도우에서도 쓸 수 있는 파일 이름으로 바꾼다 */
export function safeName(text, fallback = '이름 없음') {
  const name = String(text ?? '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '');
  if (!name || /^\.+$/.test(name)) return fallback;
  return RESERVED.test(name.split('.')[0]) ? `${name}_` : name;
}
