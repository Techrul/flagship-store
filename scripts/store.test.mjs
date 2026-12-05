import test from 'node:test';
import assert from 'node:assert/strict';
import { applyChange, buildStore, emptyCuration, readCuration, validPreset } from './store.mjs';

test('form fields: add verified + recommended, newest first, no duplicates', () => {
  let c = emptyCuration();
  [c] = applyChange(c, { id: '111', verified: 'true', recommended: 'false' });
  [c] = applyChange(c, { id: '222', verified: 'true', recommended: 'true' });
  const [after, summary] = applyChange(c, { id: '111', verified: 'true', recommended: 'true' });
  assert.deepEqual(after.verified, ['111', '222']);
  assert.deepEqual(after.recommended, ['111', '222']);
  assert.equal(summary, 'add 111 (verified, recommended)');
});

test('pasted line from Flagship, with a preset; later changes keep the preset', () => {
  const line = JSON.stringify({ id: '10128407', verified: true, preset: { profile: 'enhanced', settings: { framerate: 60, interpolation: true } } });
  let [c, summary] = applyChange(emptyCuration(), { entry: line });
  assert.equal(summary, 'add 10128407 (verified, preset)');
  assert.deepEqual(c.presets['10128407'], { profile: 'enhanced', settings: { framerate: 60, interpolation: true } });
  [c] = applyChange(c, { id: '10128407', verified: 'true', recommended: 'true' });
  assert.equal(c.presets['10128407'].settings.framerate, 60);
});

test('remove takes a game out of every list and drops its preset', () => {
  let [c] = applyChange(emptyCuration(), { entry: JSON.stringify({ id: '5', verified: true, recommended: true, preset: { profile: 'vanilla' } }) });
  [c] = applyChange(c, { id: '5', remove: 'true' });
  assert.deepEqual(c, emptyCuration());
});

test('rejects anything that isn\'t a clean ID or a real setting', () => {
  const c = emptyCuration();
  for (const id of ['abc', '12; rm -rf /', '', '1234567890123', '../1']) {
    assert.throws(() => applyChange(c, { id, verified: 'true' }), /isn't a Scratch project ID/);
  }
  assert.throws(() => applyChange(c, { entry: '{oops' }), /isn't valid/);
  assert.throws(() => applyChange(c, { id: '5', verified: 'false', recommended: 'false' }), /Tick Verified/);
  assert.throws(() => validPreset({ settings: { framerate: '60' } }), /must be a number/);
  assert.throws(() => validPreset({ settings: { notASetting: true } }), /Unknown setting/);
  assert.throws(() => validPreset({ profile: 'my-secret-profile' }), /Profile must be/);
  assert.throws(() => validPreset({ evil: 1 }), /Unknown preset field/);
  assert.deepEqual(validPreset({ settings: { framerate: 99999 } }), { settings: { framerate: 4096 } });
});

test('hand-edited curation.json is checked too', () => {
  assert.throws(() => readCuration('{"verified": ["12", "x"], "recommended": []}'), /isn't a Scratch project ID/);
  assert.deepEqual(readCuration('{"verified": ["12", "12"], "recommended": []}').verified, ['12']);
});

test('build: looks games up, keeps last known info when Scratch is down, marks unshared games', async () => {
  const curation = { verified: ['1', '2', '3'], recommended: ['1'], presets: { 1: { profile: 'enhanced' } } };
  const fetchMock = async (url) => {
    const id = url.split('/').pop();
    if (id === '1') return { ok: true, status: 200, json: async () => ({ title: 'Kiki', author: { username: 'Henry' }, stats: { loves: 5, favorites: 2, views: 90 } }) };
    if (id === '2') return { ok: false, status: 503 };
    return { ok: false, status: 404 };
  };
  const previous = { games: { 2: { title: 'Old title', author: 'a', thumbnail: 't', stats: { loves: 1, favorites: 1, views: 1 } } } };
  const { store, problems } = await buildStore(curation, previous, fetchMock);
  assert.deepEqual(store.games['1'], {
    title: 'Kiki', author: 'Henry', thumbnail: 'https://cdn2.scratch.mit.edu/get_image/project/1_480x360.png',
    stats: { loves: 5, favorites: 2, views: 90 }, verified: true, recommended: true, preset: { profile: 'enhanced' },
  });
  assert.equal(store.games['2'].title, 'Old title');
  assert.equal(store.games['3'].unavailable, true);
  assert.equal(problems.length, 2);
});
