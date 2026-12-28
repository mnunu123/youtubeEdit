// 받아쓰기. 원본의 말을 낱말마다의 시각과 함께 글로 바꾼다. 말을 보고 자르고, 자막을 말에 맞추는 일이 모두 여기서 시작한다.
// 모델은 FunAudioLLM의 SenseVoiceSmall을 sherpa-onnx가 ONNX로 바꾼 것(239MB)이고, 이 컴퓨터의 CPU로 돈다. 처음 한 번만 받는다.
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { getFiles, haveFiles } from './download.js';

const REPO = 'https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/2365baeacb507f821a0c8120fcee3d484dba7a07';

export class Ear {
  /** @param dir 모델을 두는 폴더 */
  constructor({ dir }) {
    this.dir = dir;
    this.worker = null;
    this.jobs = new Map();
    this.count = 0;
  }

  async about() {
    this.info ??= JSON.parse(await fs.readFile(new URL('./ear.json', import.meta.url), 'utf8'));
    return this.info;
  }

  /** 이 컴퓨터에서 돌릴 수 있는가. 계산하는 엔진(onnxruntime)이 있는지만 본다. 큰 파일이라 여기서 불러오면 그동안 창이 열리지 않는다 */
  async can() {
    this.able ??= (async () => {
      const home = path.dirname(path.dirname(createRequire(import.meta.url).resolve('onnxruntime-node')));
      for (const kind of await fs.readdir(path.join(home, 'bin'))) if (await fs.access(path.join(home, 'bin', kind, process.platform, process.arch, 'onnxruntime_binding.node')).then(() => true, () => false)) return true;
      return false;
    })().catch(() => false);
    return this.able;
  }

  async ready() {
    return haveFiles(this.dir, (await this.about()).files);
  }

  async download({ onStep, signal } = {}) {
    await getFiles({ dir: this.dir, list: (await this.about()).files, base: REPO, onStep, signal, what: '받아쓰기 모델' });
  }

  async open() {
    if (this.worker) return;
    const { mean, scale } = await this.about();
    this.worker = new Worker(new URL('./ear-worker.js', import.meta.url), { workerData: { dir: this.dir, mean, scale } });
    this.worker.unref();
    this.worker.on('message', ({ id, step, result, error }) => {
      const job = this.jobs.get(id);
      if (!job) return;
      if (step !== undefined) { job.onStep(step); return; }
      this.jobs.delete(id);
      if (error) job.reject(new Error(error)); else job.resolve(result);
      this.rest();
    });
    const broke = (error) => {
      for (const job of this.jobs.values()) job.reject(error instanceof Error ? error : new Error('받아쓰기가 멈췄습니다.'));
      this.jobs.clear();
      this.worker = null;
    };
    this.worker.on('error', broke);
    this.worker.on('exit', (code) => { if (code) broke(null); });
  }

  /** 한동안 쓰지 않으면 메모리를 돌려준다 */
  rest() {
    clearTimeout(this.sleep);
    if (this.jobs.size) return;
    this.sleep = setTimeout(() => this.close(), 60000);
    this.sleep.unref();
  }

  close() {
    this.worker?.terminate();
    this.worker = null;
  }

  /**
   * @param samples 16kHz 한 줄 소리 (Float32Array, -1~1)
   * @returns {Promise<{ words: { from, to, text }[], lines: { from, to, text }[] }>} 초
   */
  async hear(samples, { onStep = () => {} } = {}) {
    await this.open();
    clearTimeout(this.sleep);
    this.count += 1;
    const id = this.count;
    const copy = samples.buffer.byteLength === samples.byteLength ? samples : samples.slice();
    return new Promise((resolve, reject) => {
      this.jobs.set(id, { resolve, reject, onStep });
      this.worker.postMessage({ id, samples: copy }, [copy.buffer]);
    });
  }
}

export const modelDir = (data) => path.join(data, 'models', 'sensevoice');
