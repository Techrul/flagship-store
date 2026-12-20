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
// Same rule as Flagship's STORE_TAG: letters, numbers, dashes and dots (like 2.5d); no dot at the ends or doubled.
const TAG = /^(?!.*\.\.)[a-z0-9][a-z0-9.-]{0,23}(?<!\.)$/;
export const MAX_TAGS = 8;
export const MAX_NOTE = 200;

/** "Platformer, 2.5D" → ['platformer', '2.5d']. Lowercase words, dashes and dots. */
export function validTags(value) {
  if (value === undefined || value === null || value === '') return [];
  const list = Array.isArray(value) ? value : String(value).split(',');
  const tags = [...new Set(list.map((t) => String(t).trim().toLowerCase().replace(/\s+/g, '-')).filter(Boolean))];
  for (const tag of tags) if (!TAG.test(tag)) throw new Error(`"${tag.slice(0, 30)}" isn't a valid tag (letters, numbers, dashes and dots like 2.5d, up to 24).`);
  if (tags.length > MAX_TAGS) throw new Error(`At most ${MAX_TAGS} tags.`);
  return tags;
}

/** A short plain-text note. Line breaks and control characters become spaces. */
export function validNote(value) {
  if (value === undefined || value === null) return '';
  const note = String(value).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (note.length > MAX_NOTE) throw new Error(`The note is ${note.length} characters; keep it under ${MAX_NOTE}.`);
  return note;
}

export function validId(value) {
  const id = String(value ?? '').trim();
  if (!ID.test(id)) throw new Error(`"${String(value).slice(0, 40)}" isn't a Scratch project ID (digits only).`);
  return id;
}

/**
 * What the forms accept for a game: its ID, or a link to it copied from the browser
 * (scratch.mit.edu/projects/123…, turbowarp.org/123…). Hand-edited files still need plain IDs.
 */
export function formId(value) {
  const raw = String(value ?? '').trim();
  const link = /^(?:https?:\/\/)?(?:www\.)?(?:scratch\.mit\.edu\/projects\/|turbowarp\.org\/)(\d{1,12})(?:[/?#].*)?$/i.exec(raw);
  return validId(link ? link[1] : raw);
}

export const MAX_SIGNED = 40;

/** The name a staff pick is signed with (e.g. "Techrul"). Short, one line. */
export function validSigned(value) {
  const signed = String(value ?? '').trim();
  if (/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(signed)) throw new Error('The signature has characters that aren\'t allowed.');
  if (signed.length > MAX_SIGNED) throw new Error(`Keep the signature under ${MAX_SIGNED} characters.`);
  return signed;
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

export const MAX_STAFF_PICKS = 20; // the current pick plus a history of past ones

export function emptyCuration() {
  // touch: games that play well on a touchscreen (their own on-screen buttons, or tap/click controls).
  return { verified: [], recommended: [], touch: [], presets: {}, info: {}, staffPicks: [] };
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
  for (const [id, info] of Object.entries(raw.info ?? {})) {
    const tags = validTags(info?.tags);
    const note = validNote(info?.note);
    if (tags.length || note) out.info[validId(id)] = { ...(tags.length ? { tags } : {}), ...(note ? { note } : {}) };
  }
  // Every game in the Store is in `verified` (the all-games list); add any that were only listed as recommended.
  for (const id of out.recommended) if (!out.verified.includes(id)) out.verified.push(id);
  const listed = new Set([...out.verified, ...out.recommended]);
  if (raw.touch !== undefined && !Array.isArray(raw.touch)) throw new Error('"touch" must be a list of IDs.');
  out.touch = [...new Set((raw.touch ?? []).map(validId))].filter((id) => listed.has(id));
  const seen = new Set();
  for (const pick of Array.isArray(raw.staffPicks) ? raw.staffPicks : []) {
    const id = validId(pick?.id);
    if (!listed.has(id) || seen.has(id)) continue; // only games in the Store, once each
    seen.add(id);
    const message = validNote(pick?.message);
    const signed = validSigned(pick?.signed);
    out.staffPicks.push({ id, ...(message ? { message } : {}), ...(signed ? { signed } : {}) });
  }
  out.staffPicks = out.staffPicks.slice(0, MAX_STAFF_PICKS);
  return out;
}

/** Form choices "keep" / "yes" / "no" (or the older true/false) → true, false, or undefined to leave it as it is. */
function yesNo(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (v === '' || v === 'keep') return undefined;
  if (v === 'yes' || v === 'true') return true;
  if (v === 'no' || v === 'false') return false;
  throw new Error(`Unexpected choice "${v.slice(0, 20)}".`);
}

/**
 * Puts `id` in `list` or takes it out. A game that's already in the list keeps its place (so editing it doesn't
 * make it look new); a game joining the list goes to the front.
 */
function placeIn(list, id, include) {
  const has = list.includes(id);
  if (include && !has) return [id, ...list];
  if (!include && has) return list.filter((x) => x !== id);
  return [...list];
}

/** Form choices "keep" / "on" / "off" (or a number) → change to a preset setting, or undefined to leave it alone. */
function choice(value, kind) {
  if (value === undefined || value === null || value === '' || value === 'keep') return undefined;
  if (kind === 'boolean') {
    if (value === 'on') return true;
    if (value === 'off') return false;
  } else if (/^\d{1,4}$/.test(String(value))) {
    return Number(value);
  }
  throw new Error(`Unexpected choice "${String(value).slice(0, 20)}".`);
}

/**
 * One change from the Add to Store form, either a pasted line from Flagship (`entry`, JSON, which replaces the
 * game's tags, note and preset) or the separate fields (where "keep" / empty leaves that part as it was).
 * Returns [new curation, a short description for the commit message].
 */
export function applyChange(curation, input) {
  const next = {
    verified: [...curation.verified], recommended: [...curation.recommended], touch: [...(curation.touch ?? [])],
    presets: { ...curation.presets }, info: { ...curation.info }, staffPicks: [...(curation.staffPicks ?? [])],
  };
  let id, verified, recommended, touch, tags, note, preset;

  if (input.entry && input.entry.trim()) {
    let parsed;
    try {
      parsed = JSON.parse(input.entry);
    } catch {
      throw new Error("The pasted line isn't valid. Copy it again from Flagship's Add to Store.");
    }
    if (!parsed || typeof parsed !== 'object') throw new Error("The pasted line isn't valid.");
    id = validId(parsed.id);
    verified = true; // every game in the Store is in this list (older Flagship lines may say false; ignored)
    recommended = parsed.recommended === true;
    // Older Flagship lines don't have it: then it stays as it is.
    touch = typeof parsed.touch === 'boolean' ? parsed.touch : (curation.touch ?? []).includes(id);
    tags = validTags(parsed.tags);
    note = validNote(parsed.note);
    preset = validPreset(parsed.preset);
  } else {
    id = formId(input.id);
    // `verified` is the list of every game in the Store (the name stays so store.json keeps its format).
    // "keep" for Recommended means: as it is now, or no for a game that's new to the Store.
    const isNew = !curation.verified.includes(id) && !curation.recommended.includes(id);
    verified = true;
    recommended = yesNo(input.recommended) ?? (isNew ? false : curation.recommended.includes(id));
    touch = yesNo(input.touch) ?? (curation.touch ?? []).includes(id);
    const oldInfo = curation.info[id] ?? {};
    // Empty keeps what's there; a single "-" clears it.
    const field = (value) => (value === undefined ? '' : String(value).trim());
    tags = field(input.tags) === '-' ? [] : field(input.tags) ? validTags(input.tags) : oldInfo.tags ?? [];
    note = field(input.note) === '-' ? '' : field(input.note) ? validNote(input.note) : oldInfo.note ?? '';
    // Start from the game's current preset and change only what the form says.
    const base = curation.presets[id] ?? {};
    const settings = { ...(base.settings ?? {}) };
    const changes = { framerate: choice(input.framerate, 'number'), interpolation: choice(input.interpolation, 'boolean'), gamepad: choice(input.controller, 'boolean') };
    for (const [key, value] of Object.entries(changes)) if (value !== undefined) settings[key] = value;
    const profile = input.profile && input.profile !== 'keep' ? input.profile : base.profile;
    preset = validPreset({ ...(profile ? { profile } : {}), ...(Object.keys(settings).length ? { settings } : {}) });
  }

  const wasListed = curation.verified.includes(id) || curation.recommended.includes(id);
  next.verified = placeIn(next.verified, id, verified);
  next.recommended = placeIn(next.recommended, id, recommended);
  next.touch = placeIn(next.touch, id, touch);
  if (preset) next.presets[id] = preset;
  else delete next.presets[id];
  if (tags.length || note) next.info[id] = { ...(tags.length ? { tags } : {}), ...(note ? { note } : {}) };
  else delete next.info[id];

  const parts = [recommended && 'recommended', touch && 'touch', preset && 'preset', tags.length && `tags: ${tags.join(' ')}`].filter(Boolean);
  return [next, `${wasListed ? 'edit' : 'add'} ${id}${parts.length ? ` (${parts.join(', ')})` : ''}`];
}

/** The Remove from Store form: takes a game out of every list, with its preset, tags and note. */
export function removeGame(curation, rawId) {
  const id = formId(rawId);
  const known = curation.verified.includes(id) || curation.recommended.includes(id);
  if (!known) throw new Error(`${id} isn't in the Store.`);
  const next = {
    verified: curation.verified.filter((x) => x !== id),
    recommended: curation.recommended.filter((x) => x !== id),
    touch: (curation.touch ?? []).filter((x) => x !== id),
    presets: { ...curation.presets }, info: { ...curation.info },
    staffPicks: (curation.staffPicks ?? []).filter((p) => p.id !== id),
  };
  delete next.presets[id];
  delete next.info[id];
  return [next, `remove ${id}`];
}

/**
 * The Staff pick form. "pick" makes the game the current staff pick (the old one moves into the history);
 * "unpick" takes it out of the staff picks (the game stays in the Store).
 */
export function staffPick(curation, rawId, action, rawMessage, rawSigned) {
  const id = formId(rawId);
  if (!curation.verified.includes(id) && !curation.recommended.includes(id)) {
    throw new Error(`${id} isn't in the Store yet. Add it with the Add to Store form first.`);
  }
  const picks = (curation.staffPicks ?? []).filter((p) => p.id !== id);
  if (action === 'unpick') {
    if (picks.length === (curation.staffPicks ?? []).length) throw new Error(`${id} isn't a staff pick.`);
    return [{ ...curation, staffPicks: picks }, `staff pick: removed ${id}`];
  }
  if (action !== 'pick') throw new Error(`Unexpected choice "${String(action).slice(0, 20)}".`);
  const message = validNote(rawMessage);
  const signed = validSigned(rawSigned);
  return [
    { ...curation, staffPicks: [{ id, ...(message ? { message } : {}), ...(signed ? { signed } : {}) }, ...picks].slice(0, MAX_STAFF_PICKS) },
    `staff pick: ${id}`,
  ];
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
    const extra = curation.info[id] ?? {};
    games[id] = {
      ...info,
      verified: curation.verified.includes(id),
      recommended: curation.recommended.includes(id),
      ...((curation.touch ?? []).includes(id) ? { touch: true } : {}),
      ...(extra.tags ? { tags: extra.tags } : {}),
      ...(extra.note ? { note: extra.note } : {}), // plain text: Flagship must show it as text, never as HTML
      ...(preset ? { preset } : {}),
    };
  }
  return {
    store: {
      version: 1, verified: curation.verified, recommended: curation.recommended, touch: curation.touch ?? [],
      staffPicks: (curation.staffPicks ?? []).filter((p) => games[p.id]), // newest first: [0] is the current pick
      games,
    },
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
  if (command === 'add' || command === 'remove' || command === 'staff') {
    const [next, summary] = command === 'remove'
      ? removeGame(curation, process.env.ID)
      : command === 'staff'
        ? staffPick(curation, process.env.ID, process.env.ACTION, process.env.MESSAGE, process.env.SIGNED)
        : applyChange(curation, {
        entry: process.env.ENTRY, id: process.env.ID, recommended: process.env.RECOMMENDED, touch: process.env.TOUCH,
        tags: process.env.TAGS, note: process.env.NOTE, profile: process.env.PROFILE,
        framerate: process.env.FRAMERATE, interpolation: process.env.INTERPOLATION, controller: process.env.CONTROLLER,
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
    console.error('Usage: node scripts/store.mjs add|remove|staff|build');
    process.exit(2);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(`::error::${error.message}`);
    process.exit(1);
  });
}
