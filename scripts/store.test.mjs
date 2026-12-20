import test from 'node:test';
import assert from 'node:assert/strict';
import { applyChange, buildStore, emptyCuration, readCuration, removeGame, validNote, validPreset, validTags } from './store.mjs';

test('form fields: new games go to the front; edits keep their place', () => {
  let c = emptyCuration();
  [c] = applyChange(c, { id: '111', verified: 'yes', recommended: 'no' });
  [c] = applyChange(c, { id: '222', verified: 'yes', recommended: 'yes' });
  const [after, summary] = applyChange(c, { id: '111', verified: 'keep', recommended: 'yes' });
  assert.deepEqual(after.verified, ['222', '111']); // editing 111 doesn't make it look new
  assert.deepEqual(after.recommended, ['111', '222']); // but it's new to Recommended, so it goes first there
  assert.equal(summary, 'edit 111 (recommended)');
});

test('form fields: every game is in the all-games list; keep / yes / no for Recommended', () => {
  let c = emptyCuration();
  // A new game with everything on keep: in the Store, not Recommended.
  let summary;
  [c, summary] = applyChange(c, { id: '5', verified: 'keep', recommended: 'keep' });
  assert.equal(summary, 'add 5');
  [c] = applyChange(c, { id: '5', verified: 'keep', recommended: 'yes' });
  // Editing only the tags with both on keep: still verified and recommended.
  [c] = applyChange(c, { id: '5', verified: 'keep', recommended: 'keep', tags: 'cozy' });
  assert.deepEqual([c.verified, c.recommended, c.info['5'].tags], [['5'], ['5'], ['cozy']]);
  // Un-recommend without touching anything else.
  [c] = applyChange(c, { id: '5', verified: 'keep', recommended: 'no' });
  assert.deepEqual([c.verified, c.recommended, c.info['5'].tags], [['5'], [], ['cozy']]);
  // The old Verified choice is gone: an old "no" from a stale form doesn't take a game out of the Store.
  [c] = applyChange(c, { id: '5', verified: 'no', recommended: 'keep' });
  assert.deepEqual(c.verified, ['5']);
  assert.throws(() => applyChange(c, { id: '5', recommended: 'maybe' }), /Unexpected choice/);
});

test('form fields: tags, note and settings; "keep" leaves earlier choices alone', () => {
  let [c, summary] = applyChange(emptyCuration(), {
    id: '5', verified: 'true', tags: 'Platformer, controller , platformer', note: 'Great with a\ncontroller!',
    profile: 'enhanced', framerate: '60', interpolation: 'on', controller: 'keep',
  });
  assert.equal(summary, 'add 5 (preset, tags: platformer controller)');
  assert.deepEqual(c.info['5'], { tags: ['platformer', 'controller'], note: 'Great with a controller!' });
  assert.deepEqual(c.presets['5'], { profile: 'enhanced', settings: { framerate: 60, interpolation: true } });

  // Second visit: only turn controller support on and recommend it. Everything else is kept.
  [c] = applyChange(c, { id: '5', verified: 'true', recommended: 'true', profile: 'keep', framerate: 'keep', interpolation: 'keep', controller: 'on', tags: '', note: '' });
  assert.deepEqual(c.presets['5'], { profile: 'enhanced', settings: { framerate: 60, interpolation: true, gamepad: true } });
  assert.deepEqual(c.info['5'].tags, ['platformer', 'controller']);
  assert.deepEqual(c.recommended, ['5']);

  // "off" is a real choice, not "keep".
  [c] = applyChange(c, { id: '5', verified: 'true', interpolation: 'off' });
  assert.equal(c.presets['5'].settings.interpolation, false);
});

test('pasted line from Flagship replaces the tags, note and preset', () => {
  let [c] = applyChange(emptyCuration(), { id: '7', verified: 'true', tags: 'old', profile: 'vanilla', framerate: '30' });
  const line = JSON.stringify({ id: '7', verified: true, tags: ['rpg'], note: 'Long but worth it', preset: { profile: 'enhanced', settings: { turbo: true } } });
  let summary;
  [c, summary] = applyChange(c, { entry: line });
  assert.equal(summary, 'edit 7 (preset, tags: rpg)');
  assert.deepEqual(c.presets['7'], { profile: 'enhanced', settings: { turbo: true } });
  assert.deepEqual(c.info['7'], { tags: ['rpg'], note: 'Long but worth it' });
});

test('Remove from Store takes everything about a game out', () => {
  let [c] = applyChange(emptyCuration(), { entry: JSON.stringify({ id: '5', verified: true, recommended: true, tags: ['x'], preset: { profile: 'vanilla' } }) });
  [c] = removeGame(c, '5');
  assert.deepEqual(c, emptyCuration());
  assert.throws(() => removeGame(c, '5'), /isn't in the Store/);
});

test('rejects anything that isn\'t a clean ID, tag, note or real setting', () => {
  const c = emptyCuration();
  for (const id of ['abc', '12; rm -rf /', '', '1234567890123', '../1']) {
    assert.throws(() => applyChange(c, { id, verified: 'true' }), /isn't a Scratch project ID/);
  }
  assert.throws(() => applyChange(c, { entry: '{oops' }), /isn't valid/);
  assert.throws(() => applyChange(c, { entry: 'null' }), /isn't valid/);
  assert.throws(() => applyChange(c, { id: '5', verified: 'true', framerate: '60; echo' }), /Unexpected choice/);
  assert.throws(() => applyChange(c, { id: '5', verified: 'true', profile: 'my-secret-profile' }), /Profile must be/);
  assert.throws(() => validPreset({ settings: { framerate: '60' } }), /must be a number/);
  assert.throws(() => validPreset({ settings: { notASetting: true } }), /Unknown setting/);
  assert.throws(() => validPreset({ evil: 1 }), /Unknown preset field/);
  assert.deepEqual(validPreset({ settings: { framerate: 99999 } }), { settings: { framerate: 4096 } });
  assert.throws(() => validTags('<script>'), /isn't a valid tag/);
  assert.throws(() => validTags('a,b,c,d,e,f,g,h,i'), /At most 8/);
  assert.deepEqual(validTags('2.5D, platformer'), ['2.5d', 'platformer']); // dots are fine inside a tag
  for (const bad of ['.5d', '2.', '2..5d']) assert.throws(() => validTags(bad), /isn't a valid tag/, bad);
  assert.equal(validNote('  hi\u0000there \n'), 'hi there');
  assert.throws(() => validNote('x'.repeat(201)), /under 200/);
});

test('hand-edited curation.json is checked too', () => {
  assert.throws(() => readCuration('{"verified": ["12", "x"], "recommended": []}'), /isn't a Scratch project ID/);
  assert.deepEqual(readCuration('{"verified": ["12", "12"], "recommended": []}').verified, ['12']);
  assert.throws(() => readCuration('{"verified": [], "recommended": [], "info": {"12": {"tags": ["Bad Tag!"]}}}'), /isn't a valid tag/);
});

test('build: looks games up, adds tags/notes, keeps last known info when Scratch is down, marks unshared games', async () => {
  const curation = { verified: ['1', '2', '3'], recommended: ['1'], presets: { 1: { profile: 'enhanced' } }, info: { 1: { tags: ['rpg'], note: 'Nice' } } };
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
    stats: { loves: 5, favorites: 2, views: 90 }, verified: true, recommended: true,
    tags: ['rpg'], note: 'Nice', preset: { profile: 'enhanced' },
  });
  assert.equal(store.games['2'].title, 'Old title');
  assert.equal(store.games['3'].unavailable, true);
  assert.equal(problems.length, 2);
});

test('staff picks: newest first, one entry per game, message, unpick, survive edits, cleaned on remove', async () => {
  const { staffPick } = await import('./store.mjs');
  let c = emptyCuration();
  [c] = applyChange(c, { id: '1', verified: 'yes' });
  [c] = applyChange(c, { id: '2', verified: 'yes', recommended: 'yes' });
  assert.throws(() => staffPick(c, '9', 'pick', ''), /isn't in the Store yet/);
  let summary;
  [c, summary] = staffPick(c, '1', 'pick', 'My favorite\nof the month');
  assert.equal(summary, 'staff pick: 1');
  [c] = staffPick(c, '2', 'pick', '');
  [c] = staffPick(c, '1', 'pick', 'Back again!'); // re-picking moves it to the top, no duplicate
  assert.deepEqual(c.staffPicks, [{ id: '1', message: 'Back again!' }, { id: '2' }]);
  // Editing a game doesn't lose the picks.
  [c] = applyChange(c, { id: '1', verified: 'keep', tags: 'cozy' });
  assert.equal(c.staffPicks.length, 2);
  [c] = staffPick(c, '2', 'unpick');
  assert.deepEqual(c.staffPicks, [{ id: '1', message: 'Back again!' }]);
  assert.throws(() => staffPick(c, '2', 'unpick'), /isn't a staff pick/);
  assert.throws(() => staffPick(c, '1', 'pick', 'x'.repeat(201)), /under 200/);
  assert.throws(() => staffPick(c, '1', 'delete-everything'), /Unexpected choice/);
  // Removing the game from the Store removes its staff pick too.
  [c] = removeGame(c, '1');
  assert.deepEqual(c.staffPicks, []);
});

test('staff picks: hand edits are checked, and store.json carries them', async () => {
  const c = readCuration(JSON.stringify({ verified: ['1'], recommended: [], staffPicks: [{ id: '1', message: 'hi' }, { id: '1' }, { id: '7' }] }));
  assert.deepEqual(c.staffPicks, [{ id: '1', message: 'hi' }]); // duplicates and games not in the Store dropped
  assert.throws(() => readCuration(JSON.stringify({ verified: [], recommended: [], staffPicks: [{ id: 'x' }] })), /isn't a Scratch project ID/);
  const ok = async () => ({ ok: true, status: 200, json: async () => ({ title: 'One', author: { username: 'a' }, stats: {} }) });
  const { store } = await buildStore(c, null, ok);
  assert.deepEqual(store.staffPicks, [{ id: '1', message: 'hi' }]);
});

test('editing: empty keeps tags and note, "-" clears them', () => {
  let c = emptyCuration();
  [c] = applyChange(c, { id: '1', verified: 'yes', tags: 'cozy, puzzle', note: 'Nice one' });
  [c] = applyChange(c, { id: '1', verified: 'keep', tags: '', note: '  ' });
  assert.deepEqual(c.info['1'], { tags: ['cozy', 'puzzle'], note: 'Nice one' });
  [c] = applyChange(c, { id: '1', verified: 'keep', tags: '-', note: '' });
  assert.deepEqual(c.info['1'], { note: 'Nice one' });
  [c] = applyChange(c, { id: '1', verified: 'keep', note: '-' });
  assert.equal(c.info['1'], undefined);
});

test('forms take a Scratch or TurboWarp link instead of the ID', async () => {
  const { formId, staffPick } = await import('./store.mjs');
  assert.equal(formId('https://scratch.mit.edu/projects/818748698/'), '818748698');
  assert.equal(formId('scratch.mit.edu/projects/818748698/fullscreen'), '818748698');
  assert.equal(formId('https://turbowarp.org/818748698?fps=60'), '818748698');
  assert.equal(formId(' 818748698 '), '818748698');
  assert.throws(() => formId('https://evil.example/projects/818748698'), /isn't a Scratch project ID/);
  assert.throws(() => formId('https://scratch.mit.edu/users/someone'), /isn't a Scratch project ID/);
  let c = emptyCuration();
  [c] = applyChange(c, { id: 'https://scratch.mit.edu/projects/5/', verified: 'yes' });
  assert.deepEqual(c.verified, ['5']);
  [c] = staffPick(c, 'https://scratch.mit.edu/projects/5', 'pick', 'So good', 'Techrul');
  assert.deepEqual(c.staffPicks, [{ id: '5', message: 'So good', signed: 'Techrul' }]);
  [c] = removeGame(c, 'scratch.mit.edu/projects/5');
  assert.deepEqual(c.verified, []);
});

test('staff picks can be signed; the signature is checked', async () => {
  const { staffPick } = await import('./store.mjs');
  let c = emptyCuration();
  [c] = applyChange(c, { id: '1', verified: 'yes' });
  [c] = staffPick(c, '1', 'pick', 'Glaze', '');
  assert.deepEqual(c.staffPicks, [{ id: '1', message: 'Glaze' }]);
  assert.throws(() => staffPick(c, '1', 'pick', 'x', 'a'.repeat(41)), /under 40/);
  assert.throws(() => staffPick(c, '1', 'pick', 'x', 'evil\u202Ename'), /aren't allowed/);
  const back = readCuration(JSON.stringify({ verified: ['1'], recommended: [], staffPicks: [{ id: '1', message: 'hi', signed: 'Techrul' }] }));
  assert.deepEqual(back.staffPicks, [{ id: '1', message: 'hi', signed: 'Techrul' }]);
});

test('a hand-edited game listed only as recommended is still in the Store', () => {
  const c = readCuration(JSON.stringify({ verified: ['1'], recommended: ['2'] }));
  assert.deepEqual(c.verified, ['1', '2']);
});

test('touch: its own yes / no / keep, separate from tags; pasted lines; removed with the game; in store.json', async () => {
  let c = emptyCuration();
  let summary;
  [c, summary] = applyChange(c, { id: '1', touch: 'yes', tags: 'platformer' });
  assert.deepEqual(c.touch, ['1']);
  assert.equal(summary, 'add 1 (touch, tags: platformer)');
  assert.deepEqual(c.info['1'].tags, ['platformer']); // not mixed into the tags
  [c] = applyChange(c, { id: '1', touch: 'keep', note: 'hi' });
  assert.deepEqual(c.touch, ['1']);
  [c] = applyChange(c, { id: '1', touch: 'no' });
  assert.deepEqual(c.touch, []);
  [c] = applyChange(c, { id: '2' }); // new game, keep: no
  assert.deepEqual(c.touch, []);
  // A line from Flagship's Add to Store…, with and without the touch field (older versions).
  [c] = applyChange(c, { entry: JSON.stringify({ id: '2', touch: true }) });
  assert.deepEqual(c.touch, ['2']);
  [c] = applyChange(c, { entry: JSON.stringify({ id: '2' }) });
  assert.deepEqual(c.touch, ['2']);
  // Hand edits: games not in the Store are dropped. Removing a game removes it from touch.
  const back = readCuration(JSON.stringify({ verified: ['2'], recommended: [], touch: ['2', '9', '2'] }));
  assert.deepEqual(back.touch, ['2']);
  assert.throws(() => readCuration(JSON.stringify({ verified: [], recommended: [], touch: 'yes' })), /must be a list/);
  [c] = removeGame(c, '2');
  assert.deepEqual(c.touch, []);
  const ok = async () => ({ ok: true, status: 200, json: async () => ({ title: 'T', author: { username: 'a' }, stats: {} }) });
  const { store } = await buildStore(back, null, ok);
  assert.deepEqual(store.touch, ['2']);
  assert.equal(store.games['2'].touch, true);
});
