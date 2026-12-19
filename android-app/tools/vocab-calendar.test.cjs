const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

// node:test runs each test file in its own process.
process.env.TZ = 'America/New_York';
const context = { window: {} };
vm.runInNewContext(readFileSync(join(__dirname, '../web-src/srs-engine.jsx'), 'utf8'), context);
const srs = context.window.SrsEngine;

test('4am study days follow the local clock across both DST changes', () => {
  for (const [month, date] of [[3, 8], [11, 1]]) {
    const before = new Date(2026, month - 1, date, 3, 59);
    const boundary = new Date(2026, month - 1, date, 4);
    const yesterday = new Date(2026, month - 1, date - 1, 12);
    assert.equal(srs.dayKey(before), srs.dayKey(yesterday));
    assert.notEqual(srs.dayKey(boundary), srs.dayKey(yesterday));
    assert.equal(srs.dayEnd(yesterday), boundary.getTime());
    assert.equal(srs.dayStart(boundary), boundary.getTime());
    assert.equal(srs.streak([{ t: +before }, { t: +boundary }], +boundary), 2);
  }
});

test('review budgets and forecasts place a due card on the same local study day', () => {
  for (const [month, date] of [[3, 8], [11, 1]]) {
    const now = new Date(2026, month - 1, date - 1, 12).getTime();
    const due = new Date(2026, month - 1, date, 4).getTime();
    const cards = [{ word: 'first', srs: { state: 'review', due: due - 1 } },
      { word: 'second', srs: { state: 'review', due } }];
    assert.deepEqual(Array.from(srs.buildSession(cards, {}, [], now).queue), ['first']);
    assert.deepEqual(Array.from(srs.forecast(cards, 2, now), (bucket) => bucket.count), [1, 1]);
  }
});
