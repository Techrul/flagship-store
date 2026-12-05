// The Store's only script. Two jobs:
//   node scripts/store.mjs add    → apply one change (from the "Add to Store" form) to curation.json
//   node scripts/store.mjs build  → look every game up on Scratch and write store.json, which Flagship downloads
//
// Everything from outside (the form, Scratch's API) is treated as untrusted: IDs must be digits, presets may
// only contain real Flagship settings, and nothing from the form ever reaches a shell.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const CURATION = 'curation.json';
export const STORE = 'store.json';

/** The settings a preset may change, with their type. Keep in sync with PlayerSettings in Flagship (src/shared/settings.ts). */
export const SETTINGS = {
  framerate: 'number', interpolation: 'boolean', turbo: 'boolean', highQualityPen: 'boolean', compiler: 'boolean',
  warpTimer: 'boolean', infiniteClones: 'boolean', removeFencing: 'boolean', removeMiscLimits: 'boolean',
  stageWidth: 'number', stageHeight: 'number', cloudSaves: 'boolean', gamepad: 'boolean', pointerLock: 'boolean',
  pauseButton: 'boolean', autoplay: 'boolean',
};
/** Built-in profiles only: custom profiles live on one person's computer. */
export const PROFILES = ['enhanced', 'vanilla'];

const ID = /^\d{1,12}$/;

export function validId(value) {
  const id = String(value ?? '').trim();
  if (!ID.test(id)) throw new Error(`"${String(value).slice(0, 40)}" isn't a Scratch project ID (digits only).`);
  return id;
}

/** Checks a preset and returns a clean copy. Throws with a readable message on anything unexpected. */
export function validPreset(preset) {
  if (preset === undefined || preset === null) return undefined;
  if (typeof preset !== 'object' || Array.isArray(preset)) throw new Error('The preset must be an object.');
  const clean = {};
  for (const key of Object.keys(preset)) {
    if (key !== 'profile' && key !== 'settings') throw new Error(`Unknown preset field "${key}".`);
  }
  if (preset.profile !== undefined) {
    if (!PROFILES.includes(preset.profile)) throw new Error(`Profile must be one of: ${PROFILES.join(', ')}.`);
    clean.profile = preset.profile;
  }
  if (preset.settings !== undefined) {
    if (typeof preset.settings !== 'object' || preset.settings === null || Array.isArray(preset.settings)) {
      throw new Error('Preset settings must be an object.');
    }
    clean.settings = {};
    for (const [key, value] of Object.entries(preset.settings)) {
      const type = SETTINGS[key];
      if (!type) throw new Error(`Unknown setting "${key}".`);
      if (typeof value !== type || (type === 'number' && !Number.isFinite(value))) {
        throw new Error(`Setting "${key}" must be a ${type}.`);
      }
      clean.settings[key] = type === 'number' ? Math.round(Math.min(4096, Math.max(1, value))) : value;
    }
  }
  return Object.keys(clean).length ? clean : undefined;
}

export function emptyCuration() {
  return { verified: [], recommended: [], presets: {} };
}

/** Reads curation.json and checks every part of it (also catches mistakes from editing it by hand). */
export function readCuration(text) {
  const raw = JSON.parse(text);
  const out = emptyCuration();
  for (const list of ['verified', 'recommended']) {
    if (!Array.isArray(raw[list])) throw new Error(`"${list}" must be a list of IDs.`);
    out[list] = [...new Set(raw[list].map(validId))];
  }
  for (const [id, preset] of Object.entries(raw.presets ?? {})) {
    const clean = validPreset(preset);
    if (clean) out.presets[validId(id)] = clean;
  }
  return out;
}

/**
 * One change from the form. Either a pasted line from Flagship (`entry`, JSON) or the separate fields.
 * Returns [new curation, a short description for the commit message].
 */
export function applyChange(curation, input) {
  let change;
  if (input.entry && input.entry.trim()) {
    let parsed;
    try {
      parsed = JSON.parse(input.entry);
    } catch {
      throw new Error("The pasted line isn't valid. Copy it again from Flagship's Add to Store.");
    }
    change = {
      id: parsed.id, verified: parsed.verified === true, recommended: parsed.recommended === true,
      preset: parsed.preset, remove: parsed.remove === true,
    };
  } else {
    change = {
      id: input.id, verified: input.verified === 'true', recommended: input.recommended === 'true',
      preset: undefined, remove: input.remove === 'true',
    };
  }
  const id = validId(change.id);
  const preset = validPreset(change.preset);
  const next = {
    verified: curation.verified.filter((x) => x !== id),
    recommended: curation.recommended.filter((x) => x !== id),
    presets: { ...curation.presets },
  };
  delete next.presets[id];
  if (change.remove) return [next, `remove ${id}`];
  if (!change.verified && !change.recommended) {
    throw new Error('Tick Verified and/or Recommended (or Remove to take a game out).');
  }
  // New games go to the front, so the Store shows them first.
  if (change.verified) next.verified.unshift(id);
  if (change.recommended) next.recommended.unshift(id);
  // A change without a preset keeps the one the game already had.
  if (preset) next.presets[id] = preset;
  else if (curation.presets[id]) next.presets[id] = curation.presets[id];
  const tags = [change.verified && 'verified', change.recommended && 'recommended', next.presets[id] && 'preset'].filter(Boolean);
  return [next, `add ${id} (${tags.join(', ')})`];
}

/** Looks one project up on Scratch. null = gone (unshared or deleted). Throws on network trouble. */
export async function lookUp(id, fetchImpl = fetch) {
  const res = await fetchImpl(`https://api.scratch.mit.edu/projects/${id}`, { headers: { 'user-agent': 'flagship-store' } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Scratch answered ${res.status} for ${id}`);
  const p = await res.json();
  const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const count = (v) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  return {
    title: text(p.title, 200) || `Project ${id}`,
    author: text(p.author?.username, 60),
    // Linked, not copied: thumbnails stay on Scratch's servers.
    thumbnail: `https://cdn2.scratch.mit.edu/get_image/project/${id}_480x360.png`,
    stats: { loves: count(p.stats?.loves), favorites: count(p.stats?.favorites), views: count(p.stats?.views) },
  };
}

/** Builds store.json. If Scratch can't be reached for a game, the last known info is kept rather than dropping it. */
export async function buildStore(curation, previous, fetchImpl = fetch) {
  const ids = [...new Set([...curation.verified, ...curation.recommended])];
  const games = {};
  const problems = [];
  for (const id of ids) {
    let info;
    try {
      info = await lookUp(id, fetchImpl);
    } catch (error) {
      info = previous?.games?.[id] ? { ...previous.games[id] } : undefined;
      problems.push(`${id}: ${error.message}${info ? ' (kept last known info)' : ''}`);
      if (!info) info = { title: `Project ${id}`, author: '', thumbnail: '', stats: { loves: 0, favorites: 0, views: 0 } };
    }
    if (info === null) {
      problems.push(`${id}: not on Scratch any more (unshared or deleted), marked unavailable`);
      info = { ...(previous?.games?.[id] ?? { title: `Project ${id}`, author: '', thumbnail: '', stats: { loves: 0, favorites: 0, views: 0 } }), unavailable: true };
    } else {
      delete info.unavailable;
    }
    const preset = curation.presets[id];
    games[id] = {
      ...info,
      verified: curation.verified.includes(id),
      recommended: curation.recommended.includes(id),
      ...(preset ? { preset } : {}),
    };
  }
  return {
    store: { version: 1, verified: curation.verified, recommended: curation.recommended, games },
    problems,
  };
}

/** Only rewrite store.json when something real changed (not just the order of keys). */
function sameStore(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

async function main() {
  const command = process.argv[2];
  const curation = existsSync(CURATION) ? readCuration(readFileSync(CURATION, 'utf8')) : emptyCuration();
  if (command === 'add') {
    const [next, summary] = applyChange(curation, {
      entry: process.env.ENTRY, id: process.env.ID, verified: process.env.VERIFIED,
      recommended: process.env.RECOMMENDED, remove: process.env.REMOVE,
    });
    writeFileSync(CURATION, JSON.stringify(next, null, 2) + '\n');
    console.log(summary);
    if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, `summary=${summary}\n`, { flag: 'a' });
  } else if (command === 'build') {
    const previous = existsSync(STORE) ? JSON.parse(readFileSync(STORE, 'utf8')) : null;
    const { store, problems } = await buildStore(curation, previous);
    for (const p of problems) console.log(`::warning::${p}`);
    if (!previous || !sameStore(previous, store)) {
      writeFileSync(STORE, JSON.stringify(store, null, 2) + '\n');
      console.log(`store.json updated: ${Object.keys(store.games).length} games.`);
    } else {
      console.log('store.json is already up to date.');
    }
  } else {
    console.error('Usage: node scripts/store.mjs add|build');
    process.exit(2);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(`::error::${error.message}`);
    process.exit(1);
  });
}
