// 에이전트에게 보여 줄 도구의 이름과 설명.
// 약속: from과 to는 언제나 원본의 초, start와 end와 at은 언제나 완성본의 초다.

const str = (description, more = {}) => ({ type: 'string', description, ...more });
const num = (description) => ({ type: 'number', description });
const bool = (description) => ({ type: 'boolean', description });
const list = (items, description) => ({ type: 'array', items, description });
const obj = (properties, required = [], description) => ({ type: 'object', properties, ...(required.length ? { required } : {}), ...(description ? { description } : {}) });
const pick = (values, description) => ({ type: 'string', enum: values, description });

const CLIP = str('화면 조각의 번호. 예: c3');
const LOOK = {
  zoom: num('화면을 당긴 정도. 1이면 영상 자리를 꽉 채운 상태, 1.3이면 30% 당김'),
  x: num('원본에서 가운데에 둘 곳의 가로 위치. 0 왼쪽 끝, 0.5 가운데, 1 오른쪽 끝'),
  y: num('원본에서 가운데에 둘 곳의 세로 위치. 0 위쪽 끝, 1 아래쪽 끝'),
};
const COLOR = str('#RRGGBB');

const TOOLS = {
  see_timeline: { words: '지금 편집된 모습을 글로 본다. 재료, 화면 조각, 자막, 소리, 제목의 번호와 시각이 나온다. 고치기 전에 보고, 다른 담당이 일한 뒤에는 다시 본다.', input: obj({ start: num('이 구간만 볼 때의 시작(완성본의 초)'), end: num('끝') }) },
  read_words: { words: '재료의 말을 받아쓴 글을 시각과 함께 읽는다. 한마디가 한 줄이고, 쉬는 시간도 적혀 있다. 기계가 받아쓴 것이라 틀린 글자가 있다. 자를 자리를 정할 때는 detail을 words로 해서 낱말마다의 시각을 본다.', input: obj({ media: str('재료의 번호. 예: m1'), from: num('원본의 초'), to: num('원본의 초'), detail: pick(['lines', 'words'], '기본은 lines') }, ['media']) },
  skim_source: { words: '원본 전체를 작은 그림 여러 장으로 훑는다. 어디에 어떤 장면이 있는지 처음 파악할 때 쓴다.', input: obj({ media: str('재료의 번호'), from: num('원본의 초'), to: num('원본의 초') }, ['media']) },
  look_source: { words: '원본의 정해진 순간들을 크게 본다. 얼굴의 자리, 박혀 있는 글씨, 장면이 바뀌는 곳을 확인할 때 쓴다.', input: obj({ media: str('재료의 번호'), at: list(num('원본의 초'), '볼 순간들. 12개까지') }, ['media', 'at']) },
  look_cut: { words: '지금 편집된 화면을 눈으로 본다. 제목, 자막, 그래픽까지 완성본 그대로 나온다. 고친 다음에는 이것으로 확인한다.', input: obj({ at: list(num('완성본의 초'), '볼 순간들. 12개까지'), start: num('at 대신 구간을 고르게 볼 때의 시작'), end: num('구간의 끝'), count: num('구간에서 몇 장을 볼지. 기본 8') }) },

  add_clips: { words: '원본에서 쓸 구간을 골라 화면 줄에 놓는다. 화면 줄은 빈틈없이 붙고, 가운데에 끼우면 뒤가 밀린다. 여러 개를 한 번에 순서대로 놓을 수 있다. 말은 낱말 가운데에서 자르지 말고, 첫 낱말보다 0.06초쯤 앞에서 시작해 마지막 낱말보다 0.1초쯤 뒤에서 끝낸다.', input: obj({
    clips: list(obj({ media: str('재료의 번호. 비우면 검은 화면'), from: num('원본의 초'), to: num('원본의 초. 검은 화면이나 사진이면 to - from이 길이'), ...LOOK, mute: bool('원본 소리를 끈다'), speed: num('빠르기. 1이 보통'), why: str('이 조각의 쓰임을 몇 글자로. 예: 훅, 육수 이야기') }, ['from', 'to']), '놓을 순서대로'),
    before: str('이 조각 앞에 끼운다'), after: str('이 조각 뒤에 끼운다. 둘 다 없으면 맨 끝에 붙인다') }, ['clips']) },
  trim_clip: { words: '화면 조각이 원본에서 쓰는 구간을 바꾼다. 길이가 바뀌면 뒤가 따라 움직인다.', input: obj({ clip: CLIP, from: num('새 시작(원본의 초). 안 바꾸면 비운다'), to: num('새 끝(원본의 초). 안 바꾸면 비운다') }, ['clip']) },
  split_clip: { words: '화면 조각을 완성본의 어느 순간에서 둘로 나눈다.', input: obj({ clip: CLIP, at: num('완성본의 초') }, ['clip', 'at']) },
  cut_out: { words: '완성본의 한 구간을 통째로 들어낸다. 화면, 자막, 효과음이 함께 빠지고 뒤가 당겨진다. 늘어지는 침묵이나 필요 없는 말을 뺄 때 쓴다.', input: obj({ start: num('완성본의 초'), end: num('완성본의 초'), why: str('까닭을 몇 글자로') }, ['start', 'end']) },
  move_clip: { words: '화면 조각의 순서를 바꾼다. 그 위의 자막과 소리도 함께 간다.', input: obj({ clip: CLIP, before: str('이 조각 앞으로'), after: str('이 조각 뒤로') }, ['clip']) },
  swap_clip: { words: '자리와 길이는 그대로 두고 화면만 다른 구간으로 바꾼다. 해설 위의 그림을 바꿀 때 쓴다.', input: obj({ clip: CLIP, media: str('재료의 번호'), from: num('원본의 초'), to: num('주면 길이도 바뀐다'), ...LOOK, mute: bool('원본 소리를 끈다') }, ['clip', 'media', 'from']) },
  frame_clip: { words: '화면을 잡는다. 당기기, 가운데에 둘 곳, 천천히 움직이기, 들어오는 모양, 밝기를 정한다. 같은 사람을 이어 붙인 곳은 당긴 정도를 0.15 넘게 바꿔야 툭 튀어 보이지 않는다.', input: obj({
    clips: list(CLIP, '함께 바꿀 조각들'), ...LOOK, to: obj(LOOK, [], '조각이 끝날 때까지 천천히 옮겨 갈 자리. 멈추려면 null'), fit: pick(['cover', 'contain', 'blur'], 'cover 꽉 채우기, contain 다 보이기, blur 다 보이고 남는 곳은 뿌옇게'),
    effect: pick(['none', 'punch', 'shake'], 'punch 확 당겨졌다 돌아옴, shake 흔들림. 한 편에 한두 번만'), enter: pick(['cut', 'dissolve', 'flash', 'black'], '앞 조각에서 넘어오는 모양. 거의 언제나 cut'), enter_seconds: num('넘어오는 길이'),
    bright: num('밝기. 1이 원본'), contrast: num('대비'), saturation: num('색의 진하기') }, ['clips']) },
  set_clip: { words: '화면 조각의 빠르기와 원본 소리를 정한다.', input: obj({ clips: list(CLIP, '함께 바꿀 조각들'), speed: num('빠르기'), volume: num('원본 소리의 크기(dB). 0이 그대로, -6이면 절반쯤'), mute: bool('원본 소리를 끈다'), fade_in: num('소리가 커지며 시작하는 길이(초)'), fade_out: num('소리가 작아지며 끝나는 길이(초)') }, ['clips']) },
  add_overlay: { words: '화면 줄 위에 다른 영상이나 사진을 겹친다. 말소리는 그대로 두고 그림만 바꿔 보여 줄 때 쓴다.', input: obj({ media: str('재료의 번호'), from: num('원본의 초. 사진이면 0'), at: num('완성본에서 시작할 초'), seconds: num('길이'), ...LOOK, box: obj({ x: num('왼쪽(px)'), y: num('위(px)'), w: num('폭'), h: num('높이'), r: num('모서리 둥글기') }, [], '작은 창으로 띄울 때의 자리. 비우면 영상 자리를 가득 채운다'), sound: bool('이 영상의 소리도 낸다'), fade: num('나타나고 사라지는 길이(초)') }, ['media', 'from', 'at', 'seconds']) },

  add_captions: { words: '자막을 단다. 말이 시작하는 순간에 뜨고 다음 자막이 뜰 때 사라지게 시각을 맞춘다. 한 장에 한 줄, 16자까지가 읽기 좋다. 여러 장을 한 번에 넣는다.', input: obj({ captions: list(obj({
    start: num('완성본의 초'), end: num('완성본의 초'), text: str('자막 글. 줄을 나누려면 \\n'), kind: pick(['말', '해설'], '화면 속 사람의 말인지 해설인지. 생김새가 다르다'), who: str('말하는 사람. 사람마다 색을 정해 두면 그 색으로 나온다'), tag: str('화면 밖에서 말하는 사람이면 자막 위에 붙일 이름표'),
    marks: list(obj({ text: str('자막 안에서 칠할 낱말'), color: COLOR }, ['text']), '색을 다르게 칠할 낱말'), size: num('글씨 크기(px). 비우면 기본'), color: COLOR, anim: pick(['none', 'fade', 'pop', 'rise', 'type', 'wipe'], '나타나는 모양. 거의 언제나 none') }, ['start', 'end', 'text']), '시각 순서대로') }, ['captions']) },
  captions_from_speech: { words: '지금 놓인 화면의 말을 받아쓴 글로 자막을 한꺼번에 단다. 시각은 말에 맞춰 준다. 받아쓰기가 틀린 글자는 그대로 들어가므로, 돌려받은 목록을 읽고 edit_captions로 고친다. 구간에 이미 자막이 있으면 지우고 새로 단다.', input: obj({ start: num('완성본의 초. 비우면 처음부터'), end: num('비우면 끝까지'), max_letters: num('한 장의 글자 수. 기본 14'), who: str('이 구간에서 말하는 사람') }) },
  edit_captions: { words: '이미 있는 자막의 글, 시각, 생김새를 고친다. 바꿀 것만 적는다.', input: obj({ edits: list(obj({ id: str('자막의 번호. 예: s12'), text: str('새 글'), start: num('완성본의 초'), end: num('완성본의 초'), kind: pick(['말', '해설'], '종류'), who: str('말하는 사람'), tag: str('이름표. 떼려면 빈 글'), marks: list(obj({ text: str('칠할 낱말'), color: COLOR }, ['text']), '칠할 낱말. 지우려면 빈 목록'), size: num('글씨 크기'), color: COLOR, x: num('가운데의 가로 자리(px)'), y: num('가운데의 세로 자리(px)'), anim: pick(['none', 'fade', 'pop', 'rise', 'type', 'wipe'], '나타나는 모양') }, ['id']), '고칠 자막들') }, ['edits']) },
  set_people: { words: '말하는 사람마다 자막 색을 정한다. 한 영상에서 한 사람의 색은 바꾸지 않는다.', input: obj({ people: list(obj({ name: str('이름이나 역할'), color: COLOR }, ['name', 'color']), '모두 다시 적는다') }, ['people']) },
  set_style: { words: '자막이나 제목의 생김새를 한꺼번에 바꾼다. 바꿀 것만 적는다.', input: obj({ target: pick(['말', '해설', '제목'], '무엇을'), font: str('Pretendard, Black Han Sans, Do Hyeon, Jua, Nanum Myeongjo 가운데 하나'), weight: num('700, 800, 900. Pretendard만'), size: num('글씨 크기(px). 제목은 lines로'), color: COLOR, y: num('세로 자리(px)'), box: obj({ on: bool('상자를 쓸지'), color: COLOR, opacity: num('0~1'), radius: num('모서리') }, [], '글 뒤의 상자'), stroke: obj({ on: bool('테두리를 쓸지'), color: COLOR, width: num('굵기(px)') }, [], '글씨 테두리'), anim: pick(['none', 'fade', 'pop', 'rise', 'type', 'wipe'], '나타나는 모양'), lines: list(obj({ size: num('크기'), y: num('세로 자리'), color: COLOR }), '제목 줄마다의 모양') }, ['target']) },
  set_title: { words: '화면 위의 제목을 단다. 처음부터 끝까지 떠 있다. 두 줄이고 한 줄에 12자까지가 좋다. 첫 줄은 누구, 둘째 줄은 무슨 일인지 쓴다.', input: obj({ lines: list(obj({ text: str('글'), color: COLOR, size: num('크기') }, ['text']), '위에서부터'), start: num('일부에만 띄울 때의 시작(완성본의 초)'), end: num('끝') }, ['lines']) },

  add_graphic: { words: '화면에 표시를 얹는다. box와 circle은 볼 곳을 둘러싸고 dim을 주면 나머지가 어두워진다. arrow는 가리키고, text는 글씨를 놓고, image는 사진을 놓고, screen은 검은 화면에 글씨만 크게, dim은 화면을 어둡게, mosaic은 가린다. 자리는 완성본의 px이다.', input: obj({ graphics: list(obj({ kind: pick(['box', 'circle', 'arrow', 'line', 'text', 'image', 'dim', 'screen', 'mosaic'], '종류'), start: num('완성본의 초'), end: num('완성본의 초'), x: num('왼쪽'), y: num('위'), w: num('폭'), h: num('높이'), to_x: num('화살표와 선의 끝'), to_y: num('화살표와 선의 끝'), text: str('글'), size: num('글씨 크기'), color: COLOR, width: num('선 굵기'), dim: num('둘레를 어둡게 하는 정도 0~1'), media: str('image의 재료 번호'), opacity: num('0~1'), anim: pick(['none', 'fade', 'pop', 'rise', 'type'], '나타나는 모양') }, ['kind', 'start', 'end']), '얹을 것들') }, ['graphics']) },

  find_sound: { words: '효과음 서랍에서 쓸 소리를 찾는다. 이름, 언제 쓰는지, 길이가 나온다. 비워서 부르면 모두 나온다.', input: obj({ query: str('찾는 느낌이나 물건. 예: 반전, 종이, 문') }) },
  add_sound: { words: '효과음, 목소리, 음악을 놓는다. 효과음은 서랍의 이름으로, 목소리와 음악은 재료 번호로 고른다. 효과음은 그 일이 일어나는 바로 그 순간에 놓는다.', input: obj({ sounds: list(obj({ name: str('서랍의 이름'), media: str('재료의 번호'), at: num('완성본의 초'), lane: pick(['효과음', '목소리', '음악'], '기본은 효과음'), volume: num('크기(dB). 비우면 알맞게'), from: num('재료의 어디부터(초)'), to: num('재료의 어디까지(초)'), whole: bool('음악을 처음부터 끝까지 깐다'), fade_in: num('초'), fade_out: num('초') }, ['at']), '놓을 소리들') }, ['sounds']) },
  adjust: { words: '이미 놓은 소리, 그래픽, 덧화면, 제목의 시각, 길이, 크기, 자리를 고친다. 바꿀 것만 적는다.', input: obj({ edits: list(obj({ id: str('번호. 예: e2, g1, o1, b1'), start: num('완성본의 초'), end: num('완성본의 초'), volume: num('dB'), fade_in: num('초'), fade_out: num('초'), speed: num('빠르기'), x: num('왼쪽'), y: num('위'), w: num('폭'), h: num('높이'), color: COLOR, text: str('글'), size: num('글씨 크기'), opacity: num('0~1') }, ['id']), '고칠 것들') }, ['edits']) },
  remove: { words: '조각, 자막, 그래픽, 소리를 지운다. 화면 조각을 지우면 뒤가 당겨진다.', input: obj({ ids: list(str('번호'), '지울 것들'), why: str('까닭을 몇 글자로') }, ['ids']) },

  set_frame: { words: '화면 틀과 전체 설정을 바꾼다. frame을 바꾸면 제목과 자막의 생김새도 그 틀의 것으로 바뀐다.', input: obj({ frame: pick(['story', 'full', 'round', 'wide'], 'story 제목과 가운데 화면(1080x1920), full 세로로 꽉 찬 화면, round 둥근 창, wide 가로 1920x1080'), video_area: obj({ x: num('px'), y: num('px'), w: num('px'), h: num('px'), r: num('모서리') }, [], '영상이 놓이는 자리'), background: COLOR, follow: bool('화면을 자르거나 옮길 때 자막과 소리가 따라 움직일지. 해설 목소리를 먼저 깔고 그림을 맞추는 편집이면 끈다'), music_down: num('말하는 동안 음악을 줄이는 크기(dB)'), loudness: num('완성본의 소리 크기(LUFS). 쇼츠는 -9에서 -14') }) },
  check: { words: '계산으로 찾을 수 있는 문제를 찾는다. 잘린 말, 겹친 자막, 너무 짧은 자막, 튀는 컷, 소리가 빈 곳, 영상이 끝난 뒤에 남은 것. 일을 마치기 전에 부른다.', input: obj({}) },

  assign: { words: '담당 에이전트에게 일을 맡긴다. 맡기면 바로 돌아오고, 담당은 옆에서 동시에 일한다. 무엇을 왜 하는지, 어느 구간인지, 지킬 것이 무엇인지 적는다. 이미 일하는 담당에게 보내면 하던 일에 끼어들어 전해진다.', input: obj({ who: pick(['컷', '자막', '소리', '그림', '검수'], '컷: 고르고 자르기. 자막: 자막과 제목 글. 소리: 효과음, 목소리, 음악. 그림: 화면 당기기, 그래픽, 틀. 검수: 눈으로 보고 문제 찾기'), task: str('맡길 일') }, ['who', 'task']) },
  wait_for: { words: '맡긴 담당들이 끝낼 때까지 기다렸다가 보고를 받는다. 기다리는 동안 사람이 말하면 먼저 돌아온다.', input: obj({ who: list(pick(['컷', '자막', '소리', '그림', '검수'], '담당'), '비우면 지금 일하는 모두') }) },
  ask_person: { words: '사람만 정할 수 있는 것을 묻고 답을 기다린다. 스스로 정할 수 있는 것은 묻지 말고 정한 다음 알린다.', input: obj({ question: str('한 문장'), options: list(str('고를 것'), '두 개에서 네 개') }, ['question']) },
  undo_last: { words: '마지막 편집 한 묶음을 되돌린다.', input: obj({}) },
  make_film: { words: '완성본 영상 파일을 만든다. 사람이 만들어 달라고 했을 때만 부른다.', input: obj({ name: str('파일 이름. 비우면 프로젝트 이름') }) },
};

const SEE = ['see_timeline', 'read_words', 'skim_source', 'look_source', 'look_cut', 'check'];
const CUT = ['add_clips', 'trim_clip', 'split_clip', 'cut_out', 'move_clip', 'swap_clip', 'frame_clip', 'set_clip', 'add_overlay', 'remove'];
const WORDS = ['add_captions', 'captions_from_speech', 'edit_captions', 'set_people', 'set_style', 'set_title', 'remove'];
const SOUND = ['find_sound', 'add_sound', 'adjust', 'set_clip', 'remove'];
const ART = ['frame_clip', 'add_graphic', 'add_overlay', 'set_title', 'set_style', 'set_frame', 'adjust', 'remove'];
export const KIT = {
  pd: Object.keys(TOOLS),
  cut: [...SEE, ...CUT],
  words: ['see_timeline', 'read_words', 'look_cut', 'check', ...WORDS],
  sound: ['see_timeline', 'read_words', 'look_cut', 'check', ...SOUND],
  art: [...SEE, ...ART],
  check: SEE,
};

/** 한 에이전트에게 줄 도구 목록 */
export const toolsFor = (role) => [...new Set(KIT[role])].map((name) => ({ name, description: TOOLS[name].words, inputSchema: TOOLS[name].input }));
export const TOOL_NAMES = Object.keys(TOOLS);
