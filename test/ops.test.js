import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apply, inspect } from '../shared/ops.js';
import { end, mainOf, newProject, onLane, sourceEnd, spoken, total } from '../shared/project.js';

const media = (id, more = {}) => ({ id, kind: 'video', name: `${id}.mp4`, path: `/x/${id}.mp4`, dur: 60, w: 1920, h: 1080, fps: 30, hasAudio: true, ...more });
const run = (p, ...ops) => ops.reduce((now, op) => apply(now, op).project, p);
function base() {
  return run(newProject({ id: 'p1', now: 0 }), { type: 'media.add', media: media('m1') }, { type: 'media.add', media: media('m2', { kind: 'audio', dur: 5 }) },
    { type: 'main.insert', clips: [{ media: 'm1', in: 0, len: 90 }, { media: 'm1', in: 10, len: 60 }, { media: 'm1', in: 20, len: 30 }] });
}
const spans = (p, lane) => onLane(p, lane).map((item) => [item.id, item.at, end(item)]);

test('화면 줄은 빈틈없이 붙고, 받은 프로젝트는 고치지 않는다', () => {
  const p = base();
  assert.deepEqual(spans(p, 'main'), [['c1', 0, 90], ['c2', 90, 150], ['c3', 150, 180]]);
  const copy = JSON.stringify(p);
  const next = run(p, { type: 'main.insert', index: 1, clips: [{ media: 'm1', in: 40, len: 15 }] });
  assert.deepEqual(spans(next, 'main'), [['c1', 0, 90], ['c4', 90, 105], ['c2', 105, 165], ['c3', 165, 195]]);
  assert.equal(JSON.stringify(p), copy);
  assert.equal(total(next), 195);
});

test('앞을 자르면 뒤의 자막과 효과음이 함께 당겨진다', () => {
  let p = run(base(), { type: 'add', items: [{ lane: 'caption', at: 10, len: 20, text: '앞' }, { lane: 'caption', at: 95, len: 20, text: '둘' }, { lane: 'sfx', media: 'm2', at: 150, len: 20 }] });
  p = run(p, { type: 'main.trim', id: 'c1', head: 30 });
  assert.deepEqual(spans(p, 'main'), [['c1', 0, 60], ['c2', 60, 120], ['c3', 120, 150]]);
  assert.equal(p.items.c1.in, 1);
  assert.deepEqual(spans(p, 'caption'), [['s2', 65, 85]], '잘려 나간 곳에 있던 자막은 사라진다');
  assert.equal(p.items.e1.at, 120);
});

test('앞을 늘리면 뒤가 밀리고, 원본이 모자라면 있는 만큼만 늘어난다', () => {
  const p = run(base(), { type: 'add', items: [{ lane: 'caption', at: 95, len: 20, text: '둘' }] }, { type: 'main.trim', id: 'c2', head: -15 });
  assert.deepEqual(spans(p, 'main'), [['c1', 0, 90], ['c2', 90, 165], ['c3', 165, 195]]);
  assert.equal(p.items.c2.in, 9.5);
  assert.equal(p.items.s1.at, 110, '같은 말 위에 그대로 있다');
  const most = run(base(), { type: 'main.trim', id: 'c1', head: -15 });
  assert.equal(most.items.c1.len, 90);
});

test('가운데를 들어내면 걸친 조각이 나뉘고, 이어 붙은 자리의 원본 시각이 맞다', () => {
  const p = run(base(), { type: 'add', items: [{ lane: 'caption', at: 20, len: 50, text: '걸친 자막' }] }, { type: 'time.cut', from: 30, to: 60 });
  assert.deepEqual(spans(p, 'main'), [['c1', 0, 30], ['c4', 30, 60], ['c2', 60, 120], ['c3', 120, 150]]);
  assert.equal(sourceEnd(p, p.items.c1), 1);
  assert.equal(p.items.c4.in, 2);
  assert.deepEqual(spans(p, 'caption'), [['s1', 20, 40]]);
});

test('여러 조각에 걸쳐 들어낸다', () => {
  const p = run(base(), { type: 'time.cut', from: 60, to: 165 });
  assert.deepEqual(spans(p, 'main'), [['c1', 0, 60], ['c3', 60, 75]]);
  assert.equal(p.items.c3.in, 20.5);
});

test('순서를 바꾸면 그 위의 자막도 함께 간다', () => {
  const p = run(base(), { type: 'add', items: [{ lane: 'caption', at: 5, len: 20, text: '하나' }, { lane: 'caption', at: 95, len: 20, text: '둘' }, { lane: 'caption', at: 155, len: 20, text: '셋' }] }, { type: 'main.move', id: 'c3', to: 0 });
  assert.deepEqual(mainOf(p).map((clip) => clip.id), ['c3', 'c1', 'c2']);
  assert.deepEqual(onLane(p, 'caption').map((cap) => [cap.text, cap.at]), [['셋', 5], ['하나', 35], ['둘', 125]]);
});

test('처음부터 끝까지 떠 있는 제목과 음악은 길이가 저절로 맞는다', () => {
  let p = run(base(), { type: 'add', items: [{ lane: 'title', lines: [{ text: '첫 줄' }, { text: '둘째 줄' }], full: true }] });
  assert.deepEqual(spans(p, 'title'), [['t1', 0, 180]]);
  p = run(p, { type: 'remove', ids: ['c2'] });
  assert.deepEqual(spans(p, 'title'), [['t1', 0, 120]]);
  p = run(p, { type: 'add', items: [{ lane: 'title', lines: [{ text: '새 제목' }], full: true }] });
  assert.equal(onLane(p, 'title').length, 1, '제목은 하나만 남는다');
});

test('나누면 앞뒤 원본 시각이 이어지고, 빠르기를 바꾸면 길이와 자막이 함께 바뀐다', () => {
  let p = run(base(), { type: 'split', id: 'c1', at: 45 });
  assert.deepEqual(spans(p, 'main').slice(0, 2), [['c1', 0, 45], ['c4', 45, 90]]);
  assert.equal(p.items.c4.in, 1.5);
  p = run(base(), { type: 'add', items: [{ lane: 'caption', at: 30, len: 30, text: '안' }, { lane: 'caption', at: 100, len: 30, text: '뒤' }] }, { type: 'set', id: 'c1', patch: { speed: 2 } });
  assert.equal(p.items.c1.len, 45);
  assert.deepEqual([p.items.s1.at, p.items.s1.len, p.items.s2.at], [15, 15, 55]);
});

test('해설을 먼저 깔고 화면을 뒤에 붙여도 해설은 움직이지 않는다', () => {
  let p = run(newProject({ id: 'p', now: 0 }), { type: 'media.add', media: media('m1') }, { type: 'media.add', media: media('m2', { kind: 'audio', dur: 30 }) }, { type: 'add', items: [{ lane: 'voice', media: 'm2', at: 0, len: 600 }] });
  p = run(p, { type: 'main.insert', clips: [{ media: 'm1', in: 0, len: 60 }] }, { type: 'main.insert', clips: [{ media: 'm1', in: 9, len: 60 }] });
  assert.equal(p.items.v1.at, 0);
  p = run(p, { type: 'main.replace', id: 'c1', clip: { media: 'm1', in: 30 } });
  assert.deepEqual(spans(p, 'main'), [['c1', 0, 60], ['c2', 60, 120]]);
  assert.equal(p.items.c1.in, 30);
  assert.equal(p.items.v1.len, 600);
  assert.equal(run(p, { type: 'main.insert', clips: [{ media: 'm1', in: 1, len: 30 }] }).items.c3.len, 30, '번호가 이어진다');
});

test('없는 조각이나 너무 많이 자르는 연산은 까닭을 말하고 멈춘다', () => {
  assert.throws(() => apply(base(), { type: 'main.trim', id: 'c9', head: 1 }), /없는 조각/);
  assert.throws(() => apply(base(), { type: 'main.trim', id: 'c3', head: 40 }), /많이 자를 수 없/);
  assert.throws(() => apply(base(), { type: 'add', items: [{ lane: 'sfx', media: 'm9', at: 0 }] }), /재료 m9/);
});

test('잘린 말과 겹친 자막을 찾는다', () => {
  const words = { m1: [{ from: 0.2, to: 0.6, text: '안녕' }, { from: 2.8, to: 3.4, text: '하세요' }] };
  const p = run(base(), { type: 'add', items: [{ lane: 'caption', at: 5, len: 40, text: '안녕' }, { lane: 'caption', at: 30, len: 30, text: '하세요' }] });
  const heard = spoken(p, words);
  assert.deepEqual(heard.map((word) => [word.text, word.cut]), [['안녕', ''], ['하세요', 'tail']]);
  const found = inspect(p, heard).map((item) => item.text).join('\n');
  assert.match(found, /하세요"의 말이 잘립니다/);
  assert.match(found, /같은 자리에서 겹칩니다/);
});

test('되돌리기는 옛 모습 그대로 돌아간다', () => {
  const p = base();
  const next = run(p, { type: 'remove', ids: ['c1', 'c3'] }, { type: 'frame', frame: 'full' });
  assert.deepEqual(run(next, { type: 'restore', project: p }), p);
});
