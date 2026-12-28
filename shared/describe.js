// 사람이 직접 한 편집을 우리말 한 줄로. 기록과, 에이전트에게 알려 주는 소식에 쓴다.
import { LANES } from './project.js';

const cut = (text, max = 14) => { const line = String(text ?? '').replace(/\s+/g, ' ').trim(); return line.length > max ? `${line.slice(0, max)}…` : line; };
const PROPS = { text: '글', volume: '소리 크기', speed: '빠르기', mute: '소리 켜고 끄기', cam: '화면 잡기', camTo: '화면 움직임', fit: '화면 맞춤', color: '색', size: '글씨 크기', pos: '자리', rect: '자리', box: '자리', kind: '종류', who: '말하는 사람', marks: '칠한 낱말', lines: '제목', anim: '나타나는 모양', font: '글꼴', fadeIn: '소리 커지기', fadeOut: '소리 작아지기', fx: '효과', enter: '넘어오는 모양', tone: '밝기' };

export function describe(op, p) {
  const s = (f) => (f / p.fps).toFixed(1);
  const item = p.items[op.id];
  const name = item ? `${LANES[item.lane].name} ${op.id}${item.text ? ` "${cut(item.text)}"` : ''}` : '';
  switch (op.type) {
    case 'main.insert': return `화면 ${op.clips.length === 1 ? '한 조각' : `${op.clips.length}조각`} 놓기`;
    case 'main.trim':
    case 'trim': return `${name} ${op.head ? `앞 ${s(Math.abs(op.head))}초 ${op.head > 0 ? '자르기' : '늘리기'}` : ''}${op.head && op.tail ? ', ' : ''}${op.tail ? `뒤 ${s(Math.abs(op.tail))}초 ${op.tail > 0 ? '자르기' : '늘리기'}` : ''}`.trim();
    case 'split': return `${name}를 ${s(op.at)}초에서 나누기`;
    case 'main.move': return `${name} 순서 바꾸기`;
    case 'main.replace': return `${name}의 화면 바꾸기`;
    case 'time.cut': return `${s(op.from)}~${s(op.to)}초 들어내기`;
    case 'add': return op.items.length === 1 ? `${LANES[op.items[0].lane].name} 넣기${op.items[0].text ? ` "${cut(op.items[0].text)}"` : ''}` : `${op.items.length}개 넣기`;
    case 'set': return `${name} ${Object.keys(op.patch).map((key) => PROPS[key]).filter(Boolean).join(', ') || '손보기'}${typeof op.patch.text === 'string' ? ` → "${cut(op.patch.text)}"` : ''}`;
    case 'place': return op.len !== undefined && op.at === undefined ? `${name} 길이 바꾸기` : `${name} 옮기기`;
    case 'remove': return op.ids.length === 1 ? `${p.items[op.ids[0]] ? `${LANES[p.items[op.ids[0]].lane].name} ${op.ids[0]}${p.items[op.ids[0]].text ? ` "${cut(p.items[op.ids[0]].text)}"` : ''}` : op.ids[0]} 지우기` : `${op.ids.length}개 지우기`;
    case 'style': return `${{ title: '제목', talk: '말 자막', tell: '해설 자막' }[op.target]} 모양 바꾸기`;
    case 'frame': return '화면 틀 바꾸기';
    case 'project': return `전체 설정 바꾸기${op.patch.name ? ` (이름 ${cut(op.patch.name)})` : ''}`;
    default: return op.type;
  }
}
