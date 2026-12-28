import assert from 'node:assert/strict';
import { test } from 'node:test';
import { peekJson } from '../shared/peek.js';

test('오는 중인 JSON을 어디서 끊어도 앞부분을 읽는다', () => {
  const whole = JSON.stringify({ captions: [{ start: 0.5, end: 1.25, text: '할머니는 "매일"\n이 길을' }, { start: 1.25, end: 2, text: '걷는다', marks: [{ text: '걷', color: '#FFCC00' }] }], note: null });
  let read = 0;
  let last = 0;
  for (let i = 1; i <= whole.length; i += 1) {
    const got = peekJson(whole.slice(0, i));
    if (!got) continue;
    read += 1;
    const count = got.captions?.length ?? 0;
    assert.ok(count >= last, '읽은 것이 줄어들지 않는다');
    last = count;
    if (count && got.captions[0].text) assert.ok('할머니는 "매일"\n이 길을'.startsWith(got.captions[0].text));
  }
  assert.ok(read > whole.length * 0.9, `${read} / ${whole.length}`);
  assert.deepEqual(peekJson(whole), JSON.parse(whole));
  assert.equal(peekJson(''), null);
});
