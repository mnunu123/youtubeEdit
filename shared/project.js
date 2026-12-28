// 프로젝트의 모양과 시간 계산. 서버와 화면이 같은 코드를 쓴다.
//
// 시간의 단위는 장(frame)이다. 1초는 30장이고, 자르는 자리가 정확히 떨어진다.
// 원본 영상 속의 자리(in)만 초로 적는다. 원본마다 1초에 들어 있는 장수가 다르기 때문이다.

export const LANES = {
  title: { name: '제목', key: 't', kind: 'text' },
  caption: { name: '자막', key: 's', kind: 'text' },
  graphic: { name: '그래픽', key: 'g', kind: 'draw' },
  over: { name: '덧화면', key: 'o', kind: 'video' },
  main: { name: '화면', key: 'c', kind: 'video' },
  voice: { name: '목소리', key: 'v', kind: 'sound' },
  sfx: { name: '효과음', key: 'e', kind: 'sound' },
  music: { name: '음악', key: 'b', kind: 'sound' },
};
export const LANE_IDS = Object.keys(LANES);
export const isSound = (lane) => LANES[lane]?.kind === 'sound';
export const isVideo = (lane) => LANES[lane]?.kind === 'video';

const CAP = { font: 'Pretendard', weight: 800, tracking: -0.01, lineGap: 1.26, maxWidth: 980 };

/** 화면 틀. 1080x1920에서 영상이 놓이는 자리와 제목, 자막의 생김새 */
export const FRAMES = {
  story: {
    name: '제목 + 가운데 화면',
    about: '위에 제목 두 줄, 가운데에 영상. 이야기 쇼츠',
    w: 1080, h: 1920, bg: '#000000', win: { x: 0, y: 432, w: 1080, h: 1038, r: 0 },
    styles: {
      title: { ...CAP, maxWidth: 1026, lines: [{ size: 93, y: 221, color: '#FFFFFF' }, { size: 116, y: 345, color: '#FFCC00' }] },
      talk: { ...CAP, size: 68, color: '#FFE232', y: 1155, box: { color: '#000000', alpha: 1, padX: 27, padY: 21, radius: 15 } },
      tell: { ...CAP, size: 74, color: '#FFFFFF', y: 1155, stroke: { color: '#000000', width: 7 }, shadow: { color: 'rgba(0,0,0,.55)', blur: 16, y: 4 } },
    },
  },
  full: {
    name: '세로로 꽉 찬 화면',
    about: '영상이 화면 전체를 채운다',
    w: 1080, h: 1920, bg: '#000000', win: { x: 0, y: 0, w: 1080, h: 1920, r: 0 },
    styles: {
      title: { ...CAP, maxWidth: 980, stroke: { color: '#000000', width: 8 }, lines: [{ size: 84, y: 250, color: '#FFFFFF' }, { size: 100, y: 362, color: '#FFCC00' }] },
      talk: { ...CAP, size: 76, color: '#FFFFFF', y: 1330, maxWidth: 900, stroke: { color: '#000000', width: 9 }, shadow: { color: 'rgba(0,0,0,.5)', blur: 18, y: 5 } },
      tell: { ...CAP, size: 76, color: '#FFE232', y: 1330, maxWidth: 900, stroke: { color: '#000000', width: 9 }, shadow: { color: 'rgba(0,0,0,.5)', blur: 18, y: 5 } },
    },
  },
  round: {
    name: '모서리가 둥근 창',
    about: '검은 바탕에 둥근 창 하나, 위에 제목',
    w: 1080, h: 1920, bg: '#000000', win: { x: 63, y: 320, w: 953, h: 1283, r: 132 },
    styles: {
      title: { ...CAP, maxWidth: 1000, lines: [{ size: 88, y: 146, color: '#FFFFFF' }, { size: 96, y: 250, color: '#FFE232' }] },
      talk: { ...CAP, size: 78, color: '#FFFFFF', y: 1380, maxWidth: 860, stroke: { color: '#000000', width: 9 } },
      tell: { ...CAP, size: 74, color: '#FFE232', y: 1380, maxWidth: 860, stroke: { color: '#000000', width: 9 } },
    },
  },
  wide: {
    name: '가로 영상',
    about: '1920x1080. 긴 영상',
    w: 1920, h: 1080, bg: '#000000', win: { x: 0, y: 0, w: 1920, h: 1080, r: 0 },
    styles: {
      title: { ...CAP, maxWidth: 1500, stroke: { color: '#000000', width: 7 }, lines: [{ size: 72, y: 96, color: '#FFFFFF' }, { size: 84, y: 186, color: '#FFCC00' }] },
      talk: { ...CAP, size: 60, color: '#FFFFFF', y: 958, maxWidth: 1560, stroke: { color: '#000000', width: 7 }, shadow: { color: 'rgba(0,0,0,.5)', blur: 14, y: 4 } },
      tell: { ...CAP, size: 60, color: '#FFE232', y: 958, maxWidth: 1560, stroke: { color: '#000000', width: 7 }, shadow: { color: 'rgba(0,0,0,.5)', blur: 14, y: 4 } },
    },
  },
};

/** 완성본에 쓸 수 있는 글꼴. 파일은 assets/fonts에 있다 */
export const FONTS = [
  { family: 'Pretendard', name: '프리텐다드', weights: { 700: 'Pretendard-Bold.otf', 800: 'Pretendard-ExtraBold.otf', 900: 'Pretendard-Black.otf' } },
  { family: 'Black Han Sans', name: '검은고딕', weights: { 400: 'BlackHanSans-Regular.ttf' } },
  { family: 'Do Hyeon', name: '도현', weights: { 400: 'DoHyeon-Regular.ttf' } },
  { family: 'Jua', name: '주아', weights: { 400: 'Jua-Regular.ttf' } },
  { family: 'Nanum Myeongjo', name: '나눔명조', weights: { 800: 'NanumMyeongjo-ExtraBold.ttf' } },
];
export const weightOf = (family, want) => {
  const have = Object.keys(FONTS.find((font) => font.family === family)?.weights ?? { [want ?? 800]: 1 }).map(Number);
  return have.reduce((best, weight) => (Math.abs(weight - want) < Math.abs(best - want) ? weight : best), have[0]);
};

export function newProject({ id, name = '새 영상', frame = 'story', now = Date.now() } = {}) {
  const { w, h, bg, win, styles } = structuredClone(FRAMES[frame] ?? FRAMES.story);
  return {
    v: 1, id, name, frame: FRAMES[frame] ? frame : 'story', w, h, fps: 30, bg, win, styles,
    people: [], // 말하는 사람마다의 자막 색 [{ name, color }]
    link: true, // 화면을 자르거나 옮기면 그 위의 자막과 소리도 따라 움직인다
    duck: 10, // 말하는 동안 음악을 줄이는 크기(dB)
    loud: -11, // 완성본의 소리 크기(LUFS)
    media: {}, items: {}, seq: {}, made: now,
  };
}

// 고르기 ---------------------------------------------------------------------

export const end = (item) => item.at + item.len;
const byTime = (a, b) => a.at - b.at || (Number(a.id.slice(1)) || 0) - (Number(b.id.slice(1)) || 0);
export const onLane = (p, lane) => Object.values(p.items).filter((item) => item.lane === lane).sort(byTime);
export const mainOf = (p) => onLane(p, 'main');

/** 영상의 길이(장). 화면 줄이 끝나는 곳에서 끝난다. 화면이 아직 없으면 놓인 것들의 끝 */
export function total(p) {
  let main = 0;
  let rest = 0;
  for (const item of Object.values(p.items)) {
    if (item.lane === 'main') main = Math.max(main, end(item));
    else if (!item.full) rest = Math.max(rest, end(item));
  }
  return Math.ceil(main || rest);
}

/** 그 순간에 걸쳐 있는 것들 */
export const at = (p, lane, f) => onLane(p, lane).filter((item) => f >= item.at && f < end(item));

// 시간 -----------------------------------------------------------------------

export const toFrames = (p, seconds) => Math.round(Number(seconds) * p.fps);
export const toSeconds = (p, frames) => frames / p.fps;
/** 사람이 읽는 초. 12.4 */
export const sec = (p, frames, digits = 1) => (frames / p.fps).toFixed(digits);
/** 타임코드. 00:12.40 */
export function clock(p, frames) {
  const f = Math.max(0, Math.round(frames));
  const s = Math.floor(f / p.fps);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${String(Math.floor(((f % p.fps) / p.fps) * 100)).padStart(2, '0')}`;
}
export function minutes(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const rest = `${String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`;
  return h ? `${h}:${rest}` : rest;
}

/** 완성본의 f번째 장이 원본의 몇 초인지 */
export const sourceAt = (p, item, f) => (item.in ?? 0) + ((f - item.at) / p.fps) * (item.speed ?? 1);
/** 원본에서 쓰는 끝 자리(초) */
export const sourceEnd = (p, item) => (item.in ?? 0) + (item.len / p.fps) * (item.speed ?? 1);
/** 원본 구간을 몇 장으로 놓는지 */
export const framesFor = (p, from, to, speed = 1) => Math.max(1, Math.round(((to - from) / speed) * p.fps));

// 말 -------------------------------------------------------------------------

/** 소리가 나는 화면 조각인가 */
export const audible = (p, item) => {
  const media = p.media[item.media];
  if (!media || item.mute) return false;
  return media.kind === 'audio' || media.hasAudio === true;
};

/**
 * 완성본에서 들리는 낱말들. 원본을 받아 적은 글을 지금 놓인 자리로 옮긴다
 * @param words { [media id]: [{ from, to, text }] } 원본의 초
 * @returns [{ at, to, text, item, cut }] 장 단위. cut은 잘린 낱말이면 'head'나 'tail'
 */
export function spoken(p, words) {
  const out = [];
  for (const item of Object.values(p.items)) {
    if (!['main', 'over', 'voice'].includes(item.lane) || !words[item.media] || !audible(p, item)) continue;
    const speed = item.speed ?? 1;
    const from = item.in ?? 0;
    const to = sourceEnd(p, item);
    for (const word of words[item.media]) {
      if (word.to <= from + 0.02 || word.from >= to - 0.02) continue;
      const shown = (Math.min(word.to, to) - Math.max(word.from, from)) / Math.max(0.01, word.to - word.from);
      if (shown < 0.25) continue; // 끝자락만 걸린 낱말은 들리지 않는 것으로 본다
      out.push({
        at: item.at + ((Math.max(word.from, from) - from) / speed) * p.fps,
        to: item.at + ((Math.min(word.to, to) - from) / speed) * p.fps,
        text: word.text, item: item.id,
        cut: word.from < from - 0.06 ? 'head' : word.to > to + 0.06 ? 'tail' : '',
      });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

export const colorOf = (p, name) => p.people.find((person) => person.name === name)?.color ?? null;
