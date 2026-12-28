// 시연. AI를 부르지 않고, 미리 적어 둔 순서대로 진짜 손을 움직여서 한 편을 만드는 모습을 보여 준다.
// 처음 켠 사람이 어떻게 보이는지 알 수 있고, 자동 시험도 이것으로 화면을 끝까지 돌려 본다.
import { mainOf, onLane } from '../../shared/project.js';
import { CREW } from './words.js';

const SAMPLE = /^국숫집 할머니 원본/;
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export class Practice {
  constructor({ crew, studio, push }) {
    Object.assign(this, { crew, studio, push });
    this.running = false;
    this.turn = 0;
  }

  /** 지금 열린 프로젝트가 연습용 샘플이고 아직 손대지 않았는가 */
  fits() {
    const p = this.studio.project;
    return Boolean(p) && Object.values(p.media).some((media) => SAMPLE.test(media.name)) && Object.keys(p.items).length === 0;
  }

  stop() {
    if (!this.running) return;
    this.turn += 1;
    this.running = false;
    for (const worker of Object.values(this.crew.workers)) if (!worker.mind) { worker.halt.abort(); worker.halt = new AbortController(); this.crew.ghost(worker, null); worker.show('off', ''); }
    this.push('practice', { running: false });
  }

  async begin({ speed = 1 } = {}) {
    if (this.running) return;
    this.running = true;
    this.turn += 1;
    const mine = this.turn;
    const live = () => { if (this.turn !== mine) throw new Error('멈춤'); };
    this.push('practice', { running: true });
    const { crew, studio } = this;
    const rest = async (ms) => { await wait(ms * speed); live(); };

    const think = async (role, text, ms = 900) => { crew.workers[role].show('thinking', text); await rest(ms); };
    const say = async (role, text) => {
      for (let i = 2; i < text.length; i += 3) { this.push('speak', { by: role, text: text.slice(0, i), done: false }); await rest(28); }
      this.push('speak', { by: role, text, done: true });
      studio.tell({ kind: 'say', by: role, text });
    };
    /** 도구에 넘길 내용을 적어 나가는 모습까지 보여 준 다음 실제로 부른다 */
    const use = async (role, name, input = {}) => {
      live();
      const worker = crew.workers[role];
      const text = JSON.stringify(input);
      if (/^(add_captions|edit_captions|set_title|add_clips)$/.test(name)) for (let i = 0; i < text.length; i += 26) { crew.drafting(worker, name, text.slice(0, i)); await rest(34); if (i + 26 >= text.length) crew.drafting(worker, name, text); } else crew.drafting(worker, name, '');
      const result = await crew.call(worker, name, input);
      live();
      if (result.wrong) throw new Error(`${name}: ${result.text}`);
      return result;
    };
    const give = (to, text) => { this.push('act', { id: `${Date.now()}${to}`, by: 'pd', verb: 'assign', spot: { kind: 'crew', role: to }, text: `${CREW[to].name}에게 맡기기`, ms: 400 }); const entry = studio.tell({ kind: 'task', by: 'pd', to, text, state: 'doing' }); crew.workers[to].job = { text, entry }; crew.workers[to].show('thinking', '읽는 중'); return entry; };
    const back = (to, entry, report) => { studio.amend(entry, { state: 'done', report, ended: Date.now() }); crew.workers[to].job = null; crew.workers[to].show('idle', ''); };

    try {
      const media = Object.values(studio.project.media).find((one) => SAMPLE.test(one.name));
      for (let i = 0; i < 80 && !studio.gear.get(media.id)?.words; i += 1) await rest(100);
      const m = media.id;
      studio.tell({ kind: 'note', text: '시연입니다. AI를 부르지 않고, 정해 둔 편집을 보여 드립니다.' });
      studio.tell({ kind: 'me', to: 'pd', text: '이 원본으로 30초 안쪽 쇼츠 만들어 줘. 여운이 남게.', state: 'heard', example: true });
      await think('pd', '무엇을 물으며 시작할지 고르는 중');
      await use('pd', 'read_words', { media: m });
      await use('pd', 'skim_source', { media: m });
      await say('pd', '"이 가게를 못 닫아"를 맨 앞에 놓고, 왜 못 닫는지를 끝에서 풀겠습니다. 육수 이야기와 헛말은 뺍니다.');

      const cutJob = give('cut', '47.0초 "그래서 내가 이 가게를 못 닫아"로 시작. 이어서 21.9초 국수 값, 26.2초 돌아간 학생, 34.4초 벽의 종이, 41.4초 봉투. 끝은 첫 말을 다시, 웃는 얼굴로 2초.');
      crew.workers.pd.show('waiting', '컷 기다리는 중');
      await think('cut', '낱말의 시각을 확인하는 중', 600);
      await use('cut', 'read_words', { media: m, detail: 'words', from: 21, to: 50 });
      await use('cut', 'look_source', { media: m, at: [22.5, 27, 35.2, 38.5, 43, 48.2] });
      await use('cut', 'add_clips', { clips: [
        { media: m, from: 47.05, to: 49.16, zoom: 1.24, x: 0.5, y: 0.5, why: '훅' },
        { media: m, from: 21.86, to: 23.86, zoom: 1, x: 0.24, y: 0.5, why: '국수 값' },
        { media: m, from: 24.16, to: 25.66, zoom: 1.32, x: 0.64, y: 0.56, why: '학생들' },
        { media: m, from: 26.2, to: 28.84, zoom: 1.02, x: 0.6, y: 0.5, why: '돌아간 아이' },
        { media: m, from: 29.5, to: 32.9, zoom: 1.5, x: 0.64, y: 0.55, why: '마음에 걸려' },
        { media: m, from: 34.44, to: 36.16, zoom: 1.12, x: 0.32, y: 0.44, why: '벽의 종이' },
        { media: m, from: 36.79, to: 40.26, zoom: 1.28, x: 0.77, y: 0.6, why: '취직' },
        { media: m, from: 41.42, to: 45.38, zoom: 1.6, x: 0.31, y: 0.85, why: '봉투' },
        { media: m, from: 47.05, to: 51.4, zoom: 1.04, x: 0.5, y: 0.5, why: '끝말과 여운' },
      ] });
      await use('cut', 'check');
      const quiet = mainOf(studio.project).find((clip) => clip.note === '마음에 걸려');
      await use('cut', 'trim_clip', { clip: quiet.id, to: 32.1 });
      await use('cut', 'look_cut', { start: 0, end: 24, count: 6 });
      back('cut', cutJob, '아홉 조각, 24초로 놓았습니다. 헛말과 침묵은 뺐고, 이어 붙은 자리마다 당긴 정도를 바꿨습니다.');
      await think('pd', '컷을 받아 보고 나눠 맡기는 중', 700);

      const wordJob = give('words', '말에 맞춰 자막. 할머니는 노랑, 피디는 흰색에 이름표. 제목은 "국수 한 그릇 3천 원" / "못 올리는 이유".');
      const soundJob = give('sound', '종이가 나오는 곳과 봉투가 나오는 곳에만 작은 소리. 처음 1초는 비운다.');
      const artJob = give('art', '끝말에서 천천히 당기고, 가격표를 동그라미로 짚는다.');
      crew.workers.pd.show('waiting', '자막, 소리, 그림 기다리는 중');
      const spot = (note) => mainOf(studio.project).find((clip) => clip.note === note);
      const S = (f) => f / studio.project.fps;

      await Promise.all([
        (async () => {
          await think('words', '누가 말하는지 나누는 중', 500);
          await use('words', 'set_people', { people: [{ name: '할머니', color: '#FFE232' }, { name: '피디', color: '#FFFFFF' }] });
          await use('words', 'set_title', { lines: [{ text: '국수 한 그릇 3천 원' }, { text: '못 올리는 이유' }] });
          const cap = (clip, from, to, text, who = '할머니', more = {}) => ({ start: S(clip.at) + from - clip.in, end: S(clip.at) + to - clip.in, text, who, kind: '말', ...more });
          const [hook, price, kids, gone, heart, paper, job, money, last] = mainOf(studio.project);
          const list = [
            cap(hook, 47.08, 49.16, '이 가게를 못 닫아'),
            cap(price, 21.92, 23.84, '국수가 아직도 3천 원이에요?', '피디', { tag: '피디' }),
            cap(kids, 24.2, 25.64, '응 학생들이 와'),
            cap(gone, 26.24, 27.36, '돈 없다고'), cap(gone, 27.4, 28.82, '그냥 돌아가는 애가 있었어'),
            cap(heart, 29.56, 30.86, '그게 마음에 걸려서'), cap(heart, 30.9, 32.08, '못 올리겠더라고'),
            cap(paper, 34.48, 36.14, '저 벽에 붙은 종이는 뭐예요?', '피디', { tag: '피디' }),
            cap(job, 36.82, 38.08, '그때 그 학생이'), cap(job, 38.1, 40.24, '취직했다고 붙이고 간 거야', '할머니', { marks: [{ text: '취직했다고', color: '#7CE08A' }] }),
            cap(money, 41.46, 42.8, '국수 값이라고'), cap(money, 42.84, 45.36, '봉투에 30만 원을 넣어 놓고', '할머니', { marks: [{ text: '30만 원', color: '#7CE08A' }] }),
            cap(last, 47.08, 49.4, '그래서 내가 이 가게를 못 닫아'),
          ];
          await use('words', 'add_captions', { captions: list });
        })(),
        (async () => {
          await think('sound', '소리가 필요한 자리를 찾는 중', 1600);
          await use('sound', 'find_sound', { query: '종이 동전' });
          await use('sound', 'add_sound', { sounds: [{ name: '종이', at: S(spot('벽의 종이').at) + 0.05 }, { name: '반짝', at: S(spot('봉투').at) + 1.9 }] });
        })(),
        (async () => {
          await think('art', '짚어 줄 곳을 눈으로 확인하는 중', 900);
          const price = spot('국수 값');
          await use('art', 'look_cut', { at: [S(price.at) + 1] });
          await use('art', 'add_graphic', { graphics: [{ kind: 'circle', start: S(price.at) + 0.7, end: S(price.at + price.len), x: 150, y: 726, w: 460, h: 146, color: '#FF5A4E', width: 11 }] });
          await use('art', 'frame_clip', { clips: [spot('끝말과 여운').id], to: { zoom: 1.2, x: 0.5, y: 0.5 } });
        })(),
      ]);
      back('sound', soundJob, '종이와 봉투가 나오는 두 곳에만 소리를 놓았습니다.');
      back('art', artJob, '가격표에 동그라미를 치고, 끝말은 천천히 당겼습니다.');
      back('words', wordJob, '자막 13장과 제목을 달았습니다. 받아쓰기가 틀린 네 곳을 고쳤습니다.');

      studio.tell({ kind: 'me', to: 'pd', text: '첫 자막 더 크게. 튀어나오듯이.', state: 'heard', example: true });
      await think('pd', '첫 자막을 고치는 중', 500);
      await use('pd', 'edit_captions', { edits: [{ id: onLane(studio.project, 'caption')[0].id, size: 92, anim: 'pop', text: '이 가게를 못 닫아' }] });

      const checkJob = give('check', '처음부터 끝까지 보고 잘린 얼굴, 겹친 글씨, 잘린 말을 찾기.');
      crew.workers.pd.show('waiting', '검수 기다리는 중');
      await use('check', 'check');
      await use('check', 'look_cut', { start: 0, end: 24.5, count: 12 });
      back('check', checkJob, '고칠 것이 없습니다. 자막만 이어 읽어도 이야기가 이해됩니다.');
      await think('pd', '처음부터 다시 보는 중', 500);
      await say('pd', '24초로 만들었습니다. 첫 말이 끝에서 풀립니다. 고칠 곳이 있으면 자막이나 화면을 누르고 말씀해 주세요.');
      crew.workers.pd.show('idle', '');
      studio.tell({ kind: 'note', text: '시연이 끝났습니다. 이제 아래 칸에 직접 시켜 보세요.' });
    } catch (error) {
      if (error.message !== '멈춤') throw error;
    } finally {
      if (this.turn === mine) {
        this.running = false;
        for (const worker of Object.values(crew.workers)) if (!worker.mind) { worker.job = null; worker.show('off', ''); }
        this.push('practice', { running: false });
      }
    }
  }
}
