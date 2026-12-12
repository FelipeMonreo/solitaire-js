const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const progression = runInNewContext(readFileSync(join(__dirname, '../Assets/progression.js'), 'utf8') + '\nProgression;');

test('ten levels become strictly more restrictive and level ten allows one mistake', () => {
  assert.equal(progression.levels.length, 10);
  for (let index = 1; index < 10; index++) {
    for (const constraint of ['moves', 'mistakes', 'redeals']) {
      assert.ok(progression.levels[index][constraint] <= (progression.levels[index - 1][constraint] ?? Infinity));
    }
    assert.ok(progression.levels[index].moves < (progression.levels[index - 1].moves ?? Infinity));
  }
  assert.equal(progression.levels[9].mistakes, 1);
  assert.equal(progression.levels[9].redeals, 0);
  assert.ok(Object.isFrozen(progression.levels));
});

test('ten perfect wins have an exact 15,000-point ceiling', () => {
  const reward = progression.reward({ moves: 95, mistakes: 0, redeals: 0 });
  assert.equal(reward, 1500);
  assert.equal(reward * progression.levels.length, 15000);
  assert.equal(progression.reward({ moves: 101, mistakes: 1, redeals: 1 }), 1381);
  assert.equal(progression.reward({ moves: 500, mistakes: 100, redeals: 100 }), 1000);
});

test('Endless uses an immutable moderate rule set', () => {
  assert.equal(progression.endless.moves, 180);
  assert.equal(progression.endless.redeals, 3);
  assert.equal(progression.endless.mistakes, 6);
  assert.ok(Object.isFrozen(progression.endless));
});

test('stored progress is bounded and cannot unlock Endless before ten completed levels', () => {
  const invalid = progression.normalizeProfile({ completedLevels: 3, campaignScore: 999999, endlessUnlocked: true, bestEndless: -1 });
  assert.equal(invalid.campaignScore, 4500);
  assert.equal(invalid.endlessUnlocked, false);
  assert.equal(invalid.bestEndless, 0);
  assert.equal(progression.normalizeProfile({ completedLevels: 10 }).endlessUnlocked, true);
  assert.equal(progression.normalizeProfile({ completedLevels: NaN }).completedLevels, 0);
  assert.equal(progression.normalizeProfile({ completedLevels: 1.5 }).completedLevels, 0);
});

test('corrupt, missing, or blocked storage cannot stop the game', () => {
  assert.equal(progression.readProfile({ getItem: () => '{broken' }).completedLevels, 0);
  assert.equal(progression.readProfile(null).completedLevels, 0);
  assert.equal(progression.writeProfile(null, progression.freshProfile()), false);
  let saved;
  const storage = { getItem: () => saved, setItem: (key, value) => { saved = value; } };
  assert.equal(progression.writeProfile(storage, { completedLevels: 2, campaignScore: 2500 }), true);
  assert.equal(progression.readProfile(storage).campaignScore, 2500);
});
