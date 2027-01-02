'use strict';

// Accounts: email sign-in by one-time code, a permanent display name, and XP.
// (Dannel, Nov 29, 2026.)
//   - Email 6-digit code sign-in is the default for everyone. You type your
//     email, we send a 6-digit code, you type it.
//   - Optional 4-digit recovery PIN (Dec 24, 2026): salted scrypt hash only,
//     never required. 5 wrong tries start a 1-hour cooldown; 10 wrong tries
//     hard-lock PIN sign-in until email-code sign-in or an admin reset.
//   - Codes expire after 10 minutes and allow 5 wrong tries. Only a hash of the
//     code is kept.
//   - First sign-in: pick a username. It is the same identity as the @handle
//     used for mentions: 3-20 letters, numbers or underscores, unique ignoring
//     case. Display keeps the typed casing. The client shows a confirm step,
//     and the server needs confirm: true. Account can change it later.
//   - One email = one username = one XP total. No transfers, no merges.
// Everything lives in one JSON file (next to rooms.json on the Railway
// volume) so it survives redeploys. Session tokens are stored hashed.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const xpMod = require('./xp');
const { checkPlayerName, NAME_MIN, NAME_MAX } = require('./player-names');
const handlesMod = require('./handles');
const countriesMod = require('./countries');

const CODE_TTL_MS = 10 * 60 * 1000;
const CODE_MAX_TRIES = 5;
const SESSION_TTL_MS = 180 * 24 * 60 * 60 * 1000; // ~6 months, renewed on use
const SESSION_RENEW_AFTER_MS = 24 * 60 * 60 * 1000;
const PENDING_TTL_MS = 30 * 60 * 1000; // verified email waiting for a name
// Rate limits (in memory; a restart resets them, which is fine).
const LIMITS = {
  perEmailGapMs: 30 * 1000,       // one code per email every 30s
  perEmailPerHour: 5,             // and at most 5 an hour
  perIpPerHour: 20,               // at most 20 code requests an hour from one IP
  verifyPerIpPerHour: 30,         // wrong-code guesses from one IP
};
const HOUR = 60 * 60 * 1000;
const FILE_VERSION = 1;
const PIN_RE = /^\d{4}$/;
const PIN_COOLDOWN_TRIES = 5;
const PIN_HARD_LOCK_TRIES = 10;
const PIN_COOLDOWN_MS = HOUR;
const PIN_SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const DUMMY_PIN_SALT = crypto.randomBytes(16);
const DUMMY_PIN_HASH = crypto.scryptSync('0000', DUMMY_PIN_SALT, 32, PIN_SCRYPT);

function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

function normEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  if (e.length < 3 || e.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return null;
  return e;
}

// Display names follow src/player-names.js (A-Z a-z 0-9 only, 3-14, never a
// bot's name). The unique key folds case (and accents, for older data).
function nameKey(name) {
  return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
}
// Dec 10, 2026 (Dannel): the owner's account always has every deck and back
// open, because he tests the game.
// Dec 29, 2026: owner admin, full access, Level 20, and rename exemption follow
// the permanent account id. Display name and handle can change (Dan / @dan).
const ADMIN_ACCOUNT_ID = 'acc_qwGdennNIah0';
const ADMIN_TEST_LEVEL = 20;
function isAdminAccountId(accountId) {
  return String(accountId || '') === ADMIN_ACCOUNT_ID;
}
// Dec 10, 2026 (Dannel): Lorena helps test the game, so she has full access too.
// Lorena stays matched by name/handle; the owner is matched only by account id.
const FULL_ACCESS_NAMES = new Set(['lorena']);
// Dec 18, 2026 (Dannel): one-time family access codes grant permanent fullAccess.
const ACCESS_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const REDEEM_WINDOW_MS = 15 * 60 * 1000;
const REDEEM_MAX_TRIES = 10;
function normAccessCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
function makeAccessCode() {
  let s = '';
  for (let i = 0; i < 8; i++) s += ACCESS_CODE_CHARS[crypto.randomInt(0, ACCESS_CODE_CHARS.length)];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}
// Optional custom family codes: ASCII letters, digits, spaces, hyphens.
// Lookup always uses normAccessCode(); the stored display form is uppercase,
// spaces stripped, and clean single hyphens kept when the admin typed them.
function parseCustomAccessCode(raw) {
  const trimmed = String(raw == null ? '' : raw).trim();
  if (!trimmed) return null;
  if (!/^[A-Za-z0-9 -]+$/.test(trimmed)) return { error: 'invalid-code' };
  const key = normAccessCode(trimmed);
  if (key.length < 4 || key.length > 24) return { error: 'invalid-code' };
  let code = trimmed.toUpperCase().replace(/\s+/g, '');
  code = code.replace(/-+/g, '-').replace(/^-+/, '').replace(/-+$/, '');
  if (!code || normAccessCode(code) !== key) code = key;
  return { code, key };
}
function checkName(raw, reserved = () => false) {
  const c = checkPlayerName(raw);
  if (c.error) return c;
  if (reserved(c.name)) return { error: 'name-reserved' };
  return c;
}

// Signed-in username === @handle (Dec 24, 2026). Guest names stay on the
// older letters/numbers/spaces rules.
function checkAccountUsername(raw, reserved = () => false) {
  const stripped = handlesMod.stripAt(raw);
  const bot = checkPlayerName(stripped);
  if (bot.error === 'name-bot') return { error: 'name-bot' };
  const checked = handlesMod.checkHandle(raw);
  if (checked.error === 'handle-short' || checked.error === 'handle-invalid') return { error: checked.error === 'handle-invalid' ? 'name-chars' : 'name-short' };
  if (checked.error === 'handle-long') return { error: 'name-long' };
  if (checked.error === 'handle-chars') return { error: 'name-chars' };
  if (checked.error === 'handle-reserved') return { error: 'name-reserved' };
  if (checked.error) return { error: 'name-chars' };
  if (reserved(checked.handle)) return { error: 'name-reserved' };
  const name = handlesMod.displayUsername(raw) || checked.handle;
  return { ok: true, name, handle: checked.handle };
}

function maskEmail(email) {
  const [user, domain] = String(email).split('@');
  if (!domain) return '';
  return `${user.slice(0, 1)}${'*'.repeat(Math.max(1, Math.min(6, user.length - 1)))}@${domain}`;
}

function normPin(raw) {
  const pin = String(raw == null ? '' : raw).trim();
  return PIN_RE.test(pin) ? pin : null;
}

function hashPin(pin, salt) {
  return crypto.scryptSync(String(pin), salt, 32, PIN_SCRYPT);
}

function pinHashEqual(pin, saltHex, hashHex) {
  let salt;
  let want;
  try {
    salt = Buffer.from(String(saltHex || ''), 'hex');
    want = Buffer.from(String(hashHex || ''), 'hex');
  } catch {
    salt = DUMMY_PIN_SALT;
    want = DUMMY_PIN_HASH;
  }
  if (salt.length !== 16 || want.length !== 32) {
    salt = DUMMY_PIN_SALT;
    want = DUMMY_PIN_HASH;
  }
  const got = hashPin(pin || '0000', salt);
  return crypto.timingSafeEqual(got, want);
}

const USERNAME_CHANGE_MS = 365 * 24 * 60 * 60 * 1000;
const MIN_ACCOUNT_AGE = 18;
const DOB_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// YYYY-MM-DD only. Rejects impossible calendar days such as 2010-02-31.
function parseDateOfBirth(raw) {
  const s = String(raw || '').trim();
  const m = DOB_RE.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  if (y < 1900) return null;
  return s;
}

// Exact calendar age: turning 18 today is allowed; turning 18 tomorrow is not.
function ageOnDate(dob, atMs = Date.now()) {
  const parsed = parseDateOfBirth(dob);
  if (!parsed) return null;
  const [y, mo, d] = parsed.split('-').map(Number);
  const at = new Date(atMs);
  let age = at.getFullYear() - y;
  const month = at.getMonth() + 1;
  const day = at.getDate();
  if (month < mo || (month === mo && day < d)) age -= 1;
  return age;
}

function checkDateOfBirth(raw, atMs = Date.now()) {
  if (raw == null || String(raw).trim() === '') return { error: 'dob-required' };
  const dob = parseDateOfBirth(raw);
  if (!dob) return { error: 'dob-invalid' };
  const age = ageOnDate(dob, atMs);
  if (age == null || age < 0) return { error: 'dob-invalid' };
  if (age < MIN_ACCOUNT_AGE) return { error: 'dob-underage' };
  return { ok: true, dateOfBirth: dob };
}

function cleanCountry(raw) {
  const c = countriesMod.checkCountry(raw);
  return c.ok ? c.country : null;
}

function createStore(opts = {}) {
  const file = opts.file || null;
  const now = opts.now || (() => Date.now());
  const randomCode = opts.randomCode || (() => String(crypto.randomInt(0, 1000000)).padStart(6, '0'));
  const randomToken = opts.randomToken || (() => crypto.randomBytes(32).toString('base64url'));
  const reserved = opts.reservedName || (() => false);
  // Suspensions (Dec 13, 2026): an optional store (src/suspensions.js) with
  // active(email). A suspended email cannot get a code, sign in or keep a
  // session; the account, its name, XP and coins are all kept.
  const suspensions = opts.suspensions || null;
  const suspensionOf = (email) => (suspensions && email ? suspensions.active(email) : null);
  // Test levels (Dec 9, 2026, Dannel): a bonus on chosen accounts' level, by
  // display name, from CHINCHON_TEST_LEVELS ("Dannel:20"). Real XP is never
  // changed, so removing the variable puts the account back where it was.
  // Dec 26, 2026: the bonus is additive, so earned XP still advances the bar.
  // Dec 29, 2026: keys may be a display name, handle, or account id. The admin
  // account keeps the +20 level bonus even when the env still says "Dannel:20".
  // The bonus stays additive, so 2,950 earned XP shows Level 22 and later XP
  // still advances the bar.
  const testLevels = opts.testLevels || {};
  function testLevelBonus(a) {
    if (!a) return 0;
    const keys = [
      a.id,
      String(a.id || '').toLowerCase(),
      nameKey(a.name),
      String(a.handle || '').toLowerCase(),
    ];
    let bonus = 0;
    for (const key of keys) {
      if (!key) continue;
      const n = Math.max(0, Math.floor(Number(testLevels[key]) || 0));
      if (n > bonus) bonus = n;
    }
    if (isAdminAccountId(a.id) && bonus < ADMIN_TEST_LEVEL) bonus = ADMIN_TEST_LEVEL;
    return bonus;
  }
  function effXp(a) {
    return (a.xp || 0) + testLevelBonus(a) * xpMod.XP_PER_LEVEL;
  }
  function isAdminAccount(accountId) {
    const a = data.accounts[accountId];
    return !!(a && isAdminAccountId(a.id));
  }

  let data = { version: FILE_VERSION, accounts: {}, sessions: {}, accessCodes: {} };
  const codes = new Map();     // email -> { hash, expiresAt, tries, sentAt }
  const recoveries = new Map(); // newEmail -> { accountId, oldEmail, hash, expiresAt, tries }
  const sent = new Map();      // email -> [timestamps]
  const ipHits = new Map();    // 'req:'+ip / 'ver:'+ip -> [timestamps]

  function index() {
    const byEmail = new Map();
    const byName = new Map();
    const byHandle = new Map();
    for (const a of Object.values(data.accounts)) {
      byEmail.set(a.email, a);
      byName.set(nameKey(a.name), a);
      if (a.handle) byHandle.set(String(a.handle).toLowerCase(), a);
    }
    return { byEmail, byName, byHandle };
  }
  let idx = index();

  // Safe additive migration (Dec 24, 2026): every existing account gets a
  // unique handle derived from its locked username. Birth year is stored only
  // when a 4-digit year is already present; month and day are never kept.
  // Older accounts without a year stay null. Existing fields are untouched.
  function migrateAccounts() {
    let changed = false;
    const taken = new Set();
    for (const a of Object.values(data.accounts)) {
      if (a && a.dateOfBirth) {
        const y = Number(String(a.dateOfBirth).slice(0, 4));
        if (Number.isInteger(y) && y >= 1900 && y <= 2100 && a.birthYear == null) a.birthYear = y;
        delete a.dateOfBirth;
        delete a.dob;
        changed = true;
      }
      if (a) {
        const checked = countriesMod.checkCountry(a.country);
        const next = checked.ok ? checked.country : null;
        if ((a.country || null) !== next) { a.country = next; changed = true; }
      }
      if (a && a.birthYear != null) {
        const y = Math.floor(Number(a.birthYear));
        if (!Number.isInteger(y) || y < 1900 || y > 2100) { a.birthYear = null; changed = true; }
        else if (a.birthYear !== y) { a.birthYear = y; changed = true; }
      }
      const current = a && a.handle ? String(a.handle).toLowerCase() : '';
      if (current && handlesMod.HANDLE_RE.test(current) && !taken.has(current)) {
        if (a.handle !== current) { a.handle = current; changed = true; }
        taken.add(current);
      } else if (a) {
        a.handle = null;
      }
    }
    for (const a of Object.values(data.accounts)) {
      if (!a || a.handle) continue;
      a.handle = handlesMod.uniqueHandle(a.name, taken);
      taken.add(a.handle);
      changed = true;
    }
    // One identity: the displayed username and the mention handle stay aligned.
    // A name that already fits the username rules keeps its casing; otherwise
    // the backfilled handle becomes the username.
    const claimed = new Set();
    for (const a of Object.values(data.accounts)) {
      if (!a) continue;
      const display = handlesMod.displayUsername(a.name);
      let handle = display ? display.toLowerCase() : String(a.handle || '').toLowerCase();
      if (!handlesMod.HANDLE_RE.test(handle) || claimed.has(handle) || handlesMod.isReservedHandle(handle)) {
        handle = handlesMod.uniqueHandle(display || a.handle || a.name, claimed);
      }
      const nextName = display && display.toLowerCase() === handle ? display : handle;
      if (a.handle !== handle) { a.handle = handle; changed = true; }
      if (a.name !== nextName) { a.name = nextName; changed = true; }
      claimed.add(handle);
    }
    idx = index();
    return changed;
  }

  // Dec 11, 2026: a corrupt accounts file is never overwritten. It is copied
  // aside (accounts.json.corrupt-<time>), left in place, and save() refuses
  // to write until someone fixes or restores it, so a bad read can no longer
  // wipe every account. A missing file is a normal fresh start.
  let refuseSave = false;
  let corruptCopy = null;
  function load() {
    if (!file) return false;
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (e) {
      if (e && e.code === 'ENOENT') return false;
      refuseSave = true;
      console.error('accounts load failed, saving is off until fixed:', e.message);
      return false;
    }
    try {
      const raw = JSON.parse(text);
      if (raw && typeof raw.accounts === 'object' && raw.accounts && typeof raw.sessions === 'object' && raw.sessions) {
        data = { version: FILE_VERSION, accounts: raw.accounts, sessions: raw.sessions, accessCodes: (raw.accessCodes && typeof raw.accessCodes === 'object') ? raw.accessCodes : {} };
        idx = index();
        refuseSave = false;
        if (migrateAccounts()) save();
        return true;
      }
    } catch { /* corrupt: handled below */ }
    refuseSave = true;
    try {
      corruptCopy = `${file}.corrupt-${new Date(now()).toISOString().replace(/[:.]/g, '-')}`;
      fs.copyFileSync(file, corruptCopy);
    } catch (e) {
      corruptCopy = null;
      console.error('accounts: could not copy the corrupt file aside:', e.message);
    }
    console.error(`accounts file ${file} is corrupt; copy kept at ${corruptCopy || '(copy failed)'}; saving is off until it is fixed`);
    return false;
  }
  function save() {
    if (!file) return false;
    if (refuseSave) {
      console.error('accounts save refused: the accounts file was corrupt at load');
      return false;
    }
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      const fd = fs.openSync(tmp, 'w');
      try {
        fs.writeSync(fd, JSON.stringify(data));
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(tmp, file);
      return true;
    } catch (e) {
      console.error('accounts save failed:', e.message);
      return false;
    }
  }
  function saveRefused() { return refuseSave; }
  function corruptCopyPath() { return corruptCopy; }

  function hit(map, key, windowMs) {
    const t = now();
    const list = (map.get(key) || []).filter((x) => t - x < windowMs);
    map.set(key, list);
    return list;
  }

  // Step 1: ask for a code. Returns { ok, email, code } (the caller mails the
  // code; it is never sent back to the browser) or { error, retryAfterMs? }.
  // Accept either an email address or an existing account's @handle / username (Dec 27, 2026).
  function resolveLoginEmail(raw) {
    const email = normEmail(raw);
    if (email) return { email, viaHandle: false, maskedEmail: maskEmail(email) };
    const trimmed = String(raw == null ? '' : raw).trim();
    if (!trimmed.startsWith('@')) return { error: 'bad-email' };
    const stripped = trimmed.slice(1);
    const key = stripped.toLowerCase();
    if (handlesMod.HANDLE_RE.test(key)) {
      const acct = idx.byHandle.get(key) || idx.byName.get(nameKey(stripped)) || null;
      if (acct && acct.email) return { email: acct.email, viaHandle: true, maskedEmail: maskEmail(acct.email) };
      return { error: 'unknown-handle' };
    }
    return { error: 'bad-email' };
  }

  function signupPrecheck(raw) {
    const trimmed = String(raw == null ? '' : raw).trim();
    if (!trimmed) return { ok: true, kind: 'empty' };
    if (trimmed.startsWith('@')) {
      const stripped = trimmed.slice(1).trim();
      if (!stripped) return { ok: false, error: 'name-short' };
      const av = nameAvailable(stripped);
      if (!av.ok) return { ok: false, error: av.error === 'name-taken' ? 'user-exists' : av.error };
      return { ok: true, kind: 'handle', name: av.name, handle: av.handle };
    }
    if (trimmed.includes('@')) {
      const email = normEmail(trimmed);
      if (!email) return { ok: false, error: 'bad-email' };
      if (idx.byEmail.has(email)) return { ok: false, error: 'email-exists' };
      return { ok: true, kind: 'email', email };
    }
    const av = nameAvailable(trimmed);
    if (!av.ok) return { ok: false, error: av.error === 'name-taken' ? 'user-exists' : av.error };
    return { ok: true, kind: 'handle', name: av.name, handle: av.handle };
  }

  function signinMethod(raw) {
    const resolved = resolveLoginEmail(raw);
    if (resolved.error) return { error: resolved.error };
    const susp = suspensionOf(resolved.email);
    if (susp) return { error: 'suspended', suspension: susp };
    const acct = idx.byEmail.get(resolved.email) || null;
    return {
      ok: true,
      hasPin: !!(acct && acct.pinHash && acct.pinSalt),
      viaHandle: resolved.viaHandle,
      maskedEmail: resolved.maskedEmail,
    };
  }

  function requestCode(rawEmail, ip = '') {
    const resolved = resolveLoginEmail(rawEmail);
    if (resolved.error) return { error: resolved.error };
    const email = resolved.email;
    const susp = suspensionOf(email);
    if (susp) return { error: 'suspended', suspension: susp };
    const t = now();
    const ipList = hit(ipHits, `req:${ip}`, HOUR);
    if (ipList.length >= LIMITS.perIpPerHour) return { error: 'rate-limited', retryAfterMs: HOUR - (t - ipList[0]) };
    const list = hit(sent, email, HOUR);
    const last = list[list.length - 1];
    if (last && t - last < LIMITS.perEmailGapMs) return { error: 'rate-limited', retryAfterMs: LIMITS.perEmailGapMs - (t - last) };
    if (list.length >= LIMITS.perEmailPerHour) return { error: 'rate-limited', retryAfterMs: HOUR - (t - list[0]) };
    const code = randomCode();
    codes.set(email, { hash: sha256(`${email}:${code}`), expiresAt: t + CODE_TTL_MS, tries: 0 });
    list.push(t); ipList.push(t);
    return { ok: true, email, maskedEmail: resolved.maskedEmail, viaHandle: resolved.viaHandle, code, expiresInMs: CODE_TTL_MS };
  }

  function newSession(fields) {
    const token = randomToken();
    const t = now();
    data.sessions[sha256(token)] = { ...fields, createdAt: t, seenAt: t, expiresAt: t + (fields.accountId ? SESSION_TTL_MS : PENDING_TTL_MS) };
    return token;
  }

  // Step 2: check the code. On success returns a session token, and either the
  // account (returning player) or needsName: true (first time).
  function verifyCode(rawEmail, rawCode, ip = '') {
    const resolved = resolveLoginEmail(rawEmail);
    const code = String(rawCode || '').replace(/\D/g, '');
    if (resolved.error) return { error: resolved.error };
    const email = resolved.email;
    const susp = suspensionOf(email);
    if (susp) { codes.delete(email); return { error: 'suspended', suspension: susp }; }
    const ipList = hit(ipHits, `ver:${ip}`, HOUR);
    if (ipList.length >= LIMITS.verifyPerIpPerHour) return { error: 'rate-limited' };
    const entry = codes.get(email);
    if (!entry) return { error: 'no-code' };
    if (now() > entry.expiresAt) { codes.delete(email); return { error: 'expired' }; }
    if (entry.tries >= CODE_MAX_TRIES) { codes.delete(email); return { error: 'too-many-tries' }; }
    const a = Buffer.from(sha256(`${email}:${code}`));
    const b = Buffer.from(entry.hash);
    if (code.length !== 6 || !crypto.timingSafeEqual(a, b)) {
      entry.tries += 1;
      ipList.push(now());
      if (entry.tries >= CODE_MAX_TRIES) codes.delete(email);
      return { error: 'wrong-code', triesLeft: Math.max(0, CODE_MAX_TRIES - entry.tries) };
    }
    codes.delete(email); // one use only
    const account = idx.byEmail.get(email) || null;
    // Email-code sign-in is the unlock path after a PIN hard lock or cooldown.
    if (account) clearPinFailures(account);
    const token = newSession(account ? { accountId: account.id } : { email });
    save();
    return account ? { ok: true, token, account: publicAccount(account) } : { ok: true, token, needsName: true };
  }

  // Fast OAuth sign-in/sign-up (Google, Apple, Facebook — Dec 25, 2026):
  // Provider has already verified the email. Returning players sign right in;
  // new emails get a pending session so they go straight to picking a username.
  function signInWithVerifiedEmail(rawEmail) {
    const email = normEmail(rawEmail);
    if (!email) return { error: "bad-email" };
    const susp = suspensionOf(email);
    if (susp) return { error: "suspended", suspension: susp };
    const account = idx.byEmail.get(email) || null;
    if (account) clearPinFailures(account);
    const token = newSession(account ? { accountId: account.id } : { email });
    save();
    return account ? { ok: true, token, account: publicAccount(account) } : { ok: true, token, needsName: true };
  }

  function sessionOf(token) {
    if (!token) return null;
    const key = sha256(token);
    const s = data.sessions[key];
    if (!s) return null;
    const t = now();
    if (t > s.expiresAt) { delete data.sessions[key]; save(); return null; }
    if (s.accountId && !data.accounts[s.accountId]) { delete data.sessions[key]; save(); return null; }
    // A suspended email has no session, even one made before the suspension.
    if (suspensionOf(s.accountId ? data.accounts[s.accountId].email : s.email)) { delete data.sessions[key]; save(); return null; }
    if (s.accountId && t - s.seenAt > SESSION_RENEW_AFTER_MS) { s.seenAt = t; s.expiresAt = t + SESSION_TTL_MS; save(); }
    return s;
  }
  function accountForToken(token) {
    const s = sessionOf(token);
    return s && s.accountId ? data.accounts[s.accountId] : null;
  }

  function nameAvailable(raw, exceptAccountId) {
    const c = checkAccountUsername(raw, reserved);
    if (c.error) return { ok: false, error: c.error };
    const byHandle = idx.byHandle.get(c.handle);
    const byName = idx.byName.get(nameKey(c.name));
    if ((byHandle && byHandle.id !== exceptAccountId) || (byName && byName.id !== exceptAccountId)) {
      return { ok: false, error: 'name-taken' };
    }
    return { ok: true, name: c.name, handle: c.handle };
  }
  function isRegisteredName(raw) {
    return idx.byName.has(nameKey(raw));
  }
  function handleAvailable(raw, exceptAccountId) {
    const c = handlesMod.checkHandle(raw);
    if (c.error) return { ok: false, error: c.error };
    const owner = idx.byHandle.get(c.handle);
    if (owner && owner.id !== exceptAccountId) return { ok: false, error: 'handle-taken' };
    return { ok: true, handle: c.handle };
  }
  function takenHandles() {
    return new Set(idx.byHandle.keys());
  }
  function assignHandle(account, requested) {
    const raw = requested == null ? '' : String(requested).trim();
    if (!raw) {
      return { ok: true, handle: handlesMod.uniqueHandle(account.name, takenHandles()) };
    }
    return handleAvailable(raw, account.id);
  }
  function usernameChangeState(accountId, passActive, at = now()) {
    const a = data.accounts[accountId];
    const admin = isAdminAccountId(accountId);
    const changedAt = a && Number.isFinite(Number(a.usernameChangedAt)) ? Number(a.usernameChangedAt) : null;
    const next = changedAt ? changedAt + USERNAME_CHANGE_MS : null;
    const cooling = !admin && !!(next && at < next);
    return {
      usernameChangedAt: changedAt,
      canChangeUsername: !!a && (admin || (!!passActive && !cooling)),
      nextUsernameChangeAt: cooling ? next : null,
    };
  }
  function setHandle(accountId, raw, opts = {}) {
    const a = data.accounts[accountId];
    if (!a) return { error: 'not-signed-in' };
    const admin = isAdminAccountId(accountId);
    if (!admin && !opts.passActive) return { error: 'username-pass-required', status: 403 };
    const gate = usernameChangeState(accountId, admin || !!opts.passActive);
    const avail = nameAvailable(raw, accountId);
    if (!avail.ok) {
      const mapped = avail.error === 'name-taken' ? 'handle-taken'
        : avail.error === 'name-short' ? 'handle-short'
        : avail.error === 'name-long' ? 'handle-long'
        : avail.error === 'name-reserved' || avail.error === 'name-bot' ? 'handle-reserved'
        : avail.error === 'name-chars' ? 'handle-chars'
        : avail.error;
      return { error: mapped };
    }
    const same = a.name === avail.name && a.handle === avail.handle;
    if (!same && !gate.canChangeUsername) {
      return { error: 'username-change-wait', status: 429, nextUsernameChangeAt: gate.nextUsernameChangeAt };
    }
    if (!same) {
      a.name = avail.name;
      a.handle = avail.handle;
      a.usernameChangedAt = now();
      idx = index();
      save();
    }
    return { ok: true, name: a.name, handle: a.handle, account: publicAccount(a), ...usernameChangeState(accountId, admin || !!opts.passActive) };
  }
  function ensureHandle(accountId) {
    const a = data.accounts[accountId];
    if (!a) return null;
    if (a.handle && handlesMod.HANDLE_RE.test(a.handle)) return a.handle;
    a.handle = handlesMod.uniqueHandle(a.name, takenHandles());
    idx = index();
    save();
    return a.handle;
  }
  function setCountry(accountId, raw) {
    const a = data.accounts[accountId];
    if (!a) return { error: 'not-signed-in' };
    const c = countriesMod.checkCountry(raw);
    if (c.error) return { error: c.error };
    a.country = c.country;
    save();
    return { ok: true, country: a.country, account: publicAccount(a) };
  }

  // Step 3 (first time only): pick the permanent name. confirm must be true
  // (the client's "this can never be changed" step).
  function claimName(token, raw, confirm, extra) {
    const s = sessionOf(token);
    if (!s) return { error: 'not-signed-in' };
    if (s.accountId) return { error: 'name-already-set' };
    if (confirm !== true) return { error: 'confirm-required' };
    const avail = nameAvailable(raw);
    if (!avail.ok) return { error: avail.error };
    // One account per email, trimmed and case-insensitive (normEmail).
    if (idx.byEmail.has(s.email)) return { error: 'email-exists' };
    const opts = extra && typeof extra === 'object' ? extra : { dateOfBirth: extra };
    // 18+ is checked here. Only the 4-digit birth year is stored; month and
    // day are discarded and never written to the account.
    const dob = checkDateOfBirth(opts.dateOfBirth, now());
    if (dob.error) return { error: dob.error };
    const birthYear = Number(String(dob.dateOfBirth).slice(0, 4));
    const id = `acc_${crypto.randomBytes(9).toString('base64url')}`;
    const account = { id, email: s.email, name: avail.name, handle: avail.handle, xp: 0, createdAt: now(), awarded: [], ageVerified: true, birthYear };
    const country = countriesMod.checkCountry(opts.country);
    if (country.error) return { error: country.error };
    account.country = country.country;
    data.accounts[id] = account;
    idx = index();
    // The pending session becomes a full one.
    const key = sha256(token);
    data.sessions[key] = { accountId: id, createdAt: now(), seenAt: now(), expiresAt: now() + SESSION_TTL_MS };
    save();
    return { ok: true, account: publicAccount(account) };
  }

  // The live suspension on this account's email, or null.
  function suspensionForAccount(accountId) {
    const a = data.accounts[accountId];
    return a ? suspensionOf(a.email) : null;
  }
  // End every session of this account (used the moment it is suspended).
  function endSessionsFor(accountId) {
    let n = 0;
    for (const [k, s] of Object.entries(data.sessions)) if (s.accountId === accountId) { delete data.sessions[k]; n++; }
    if (n) save();
    return n;
  }
  // The account for an email (any case), or null. Admin use only.
  function accountByEmail(rawEmail) {
    const e = normEmail(rawEmail);
    return (e && idx.byEmail.get(e)) || null;
  }

  function signOut(token) {
    if (!token) return false;
    const had = delete data.sessions[sha256(token)];
    save();
    return had;
  }

  // Add XP once per (account, award key). The key stops a double award if the
  // same game end is processed twice (e.g. a restart mid-save).
  function addXp(accountId, amount, awardKey) {
    const a = data.accounts[accountId];
    if (!a) return null;
    if (!Array.isArray(a.awarded)) a.awarded = [];
    if (awardKey && a.awarded.includes(awardKey)) return { duplicate: true, ...publicAccount(a) };
    const before = xpMod.levelFor(effXp(a));
    a.xp = Math.max(0, (a.xp || 0) + Math.floor(Number(amount) || 0));
    if (a.xp < 0) a.xp = 0;
    if (awardKey) { a.awarded.push(awardKey); if (a.awarded.length > 50) a.awarded.splice(0, a.awarded.length - 50); }
    save();
    const after = xpMod.levelFor(effXp(a));
    return { ...publicAccount(a), gained: amount, levelUp: after > before };
  }

  function levelOf(accountId) {
    const a = data.accounts[accountId];
    return a ? xpMod.levelFor(effXp(a)) : 0;
  }
  function get(accountId) {
    return data.accounts[accountId] || null;
  }
  function hasFullAccess(accountId) {
    const a = data.accounts[accountId];
    return !!a && (isAdminAccountId(a.id) || !!a.fullAccess || FULL_ACCESS_NAMES.has(nameKey(a.name)) || FULL_ACCESS_NAMES.has(String(a.handle || '').toLowerCase()));
  }
  function promoCodesOf(accountId) {
    const a = data.accounts[accountId];
    return a && Array.isArray(a.promoCodes) ? a.promoCodes.map((c) => String(c)) : [];
  }
  function hasRedeemedPromo(accountId, rawCode) {
    const code = String(rawCode || '').trim().toUpperCase();
    return !!code && promoCodesOf(accountId).includes(code);
  }
  // Record a redeemed promo on the account so the same code cannot be claimed twice.
  function recordPromoRedemption(accountId, rawCode) {
    const a = data.accounts[accountId];
    const code = String(rawCode || '').trim().toUpperCase();
    if (!a) return { error: 'not-signed-in' };
    if (!code) return { error: 'invalid' };
    if (!Array.isArray(a.promoCodes)) a.promoCodes = [];
    if (a.promoCodes.includes(code)) return { ok: true, duplicate: true, promoCodes: a.promoCodes.slice() };
    a.promoCodes.push(code);
    save();
    return { ok: true, duplicate: false, promoCodes: a.promoCodes.slice() };
  }
  function birthYearOf(a) {
    if (!a) return null;
    const year = Math.floor(Number(a.birthYear));
    return Number.isInteger(year) && year >= 1900 && year <= 2100 ? year : null;
  }
  function publicAccount(a) {
    if (!a) return null;
    return {
      id: a.id, name: a.name, email: maskEmail(a.email),
      handle: a.handle || null,
      country: countriesMod.isCountry(a.country) ? countriesMod.normalizeCountry(a.country) : null,
      ...xpMod.levelProgress(effXp(a)),
      fullAccess: hasFullAccess(a.id),
      admin: isAdminAccountId(a.id),
    };
  }
  // Chin-Poquer daily tickets (Phase 1): 3 free tickets per UTC day, stored
  // on the account and never mixed with Coins.
  const POKER_DAILY_TICKETS = 3;
  function utcDayStamp(ms = now()) {
    return new Date(ms).toISOString().slice(0, 10);
  }
  function refreshPokerTickets(a) {
    if (!a) return 0;
    const day = utcDayStamp();
    if (a.pokerTicketsDay !== day) {
      a.pokerTicketsDay = day;
      a.pokerTickets = POKER_DAILY_TICKETS;
    }
    const n = Math.max(0, Math.floor(Number(a.pokerTickets) || 0));
    a.pokerTickets = Math.min(POKER_DAILY_TICKETS, n);
    return a.pokerTickets;
  }
  function pokerStatus(accountId) {
    const a = data.accounts[accountId];
    if (!a) return null;
    const tickets = refreshPokerTickets(a);
    save();
    return {
      tickets,
      ticketsMax: POKER_DAILY_TICKETS,
      ticketsDay: a.pokerTicketsDay,
      knockouts: Math.max(0, Math.floor(Number(a.pokerKnockouts) || 0)),
      bestStack: Math.max(0, Math.floor(Number(a.pokerBestStack) || 0)),
      weekBest: a.pokerWeekBest && a.pokerWeekBest.week === require('./poker').weekId(now())
        ? Math.max(0, Math.floor(Number(a.pokerWeekBest.stack) || 0))
        : 0,
    };
  }
  function consumePokerTicket(accountId) {
    const a = data.accounts[accountId];
    if (!a) return { error: 'not-signed-in' };
    const left = refreshPokerTickets(a);
    if (left < 1) {
      save();
      return { error: 'no-tickets', tickets: 0, ticketsMax: POKER_DAILY_TICKETS };
    }
    a.pokerTickets = left - 1;
    save();
    return { ok: true, tickets: a.pokerTickets, ticketsMax: POKER_DAILY_TICKETS };
  }
  function addPokerKnockouts(accountId, n) {
    const a = data.accounts[accountId];
    if (!a) return null;
    const add = Math.max(0, Math.floor(Number(n) || 0));
    a.pokerKnockouts = Math.max(0, Math.floor(Number(a.pokerKnockouts) || 0)) + add;
    save();
    return a.pokerKnockouts;
  }
  function recordPokerFinish(accountId, stack) {
    const a = data.accounts[accountId];
    if (!a) return null;
    const n = Math.max(0, Math.floor(Number(stack) || 0));
    const best = Math.max(0, Math.floor(Number(a.pokerBestStack) || 0));
    const week = require('./poker').weekId(now());
    const weekBest = a.pokerWeekBest && a.pokerWeekBest.week === week
      ? Math.max(0, Math.floor(Number(a.pokerWeekBest.stack) || 0))
      : 0;
    const newPersonal = n > best;
    const newWeekly = n > weekBest;
    if (newPersonal) a.pokerBestStack = n;
    if (newWeekly) a.pokerWeekBest = { week, stack: n };
    save();
    return {
      stack: n,
      bestStack: Math.max(best, n),
      weekBest: Math.max(weekBest, n),
      newPersonal,
      newWeekly,
      knockouts: Math.max(0, Math.floor(Number(a.pokerKnockouts) || 0)),
    };
  }

  // Last Pacific calendar day this free account took a Red Table via Quick Play.
  function lastRedTableQuickPlayDay(accountId) {
    const a = data.accounts[accountId];
    return (a && typeof a.redTableQuickPlayDay === 'string' && a.redTableQuickPlayDay) || null;
  }
  function markRedTableQuickPlayDay(accountId, day) {
    const a = data.accounts[accountId];
    if (!a || typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
    a.redTableQuickPlayDay = day;
    save();
    return true;
  }
  function createAccessCode(note = '', customCode = '') {
    if (!data.accessCodes || typeof data.accessCodes !== 'object') data.accessCodes = {};
    const custom = parseCustomAccessCode(customCode);
    let code;
    let key;
    if (custom) {
      if (custom.error) return custom;
      code = custom.code;
      key = custom.key;
      if (data.accessCodes[key]) return { error: 'code-exists' };
    } else {
      code = makeAccessCode();
      key = normAccessCode(code);
      while (data.accessCodes[key]) { code = makeAccessCode(); key = normAccessCode(code); }
    }
    const entry = {
      code,
      note: String(note || '').trim().slice(0, 80),
      createdAt: now(),
      usedAt: null,
      usedBy: null,
      usedByName: null,
      revokedAt: null,
    };
    data.accessCodes[key] = entry;
    save();
    return { ...entry };
  }
  function listAccessCodes() {
    const map = (data.accessCodes && typeof data.accessCodes === 'object') ? data.accessCodes : {};
    return Object.values(map).map((x) => ({ ...x })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }
  function revokeAccessCode(rawCode) {
    const key = normAccessCode(rawCode);
    const entry = key && data.accessCodes && data.accessCodes[key];
    if (!entry) return { error: 'not-found' };
    if (entry.usedAt) return { error: 'already-used' };
    if (!entry.revokedAt) { entry.revokedAt = now(); save(); }
    return { ok: true, code: entry.code, revokedAt: entry.revokedAt };
  }
  function redeemAccessCode(accountId, rawCode, ip = '') {
    const a = data.accounts[accountId];
    if (!a) return { error: 'not-signed-in' };
    const t = now();
    const tries = hit(ipHits, `redeem:${ip || accountId}`, REDEEM_WINDOW_MS);
    if (tries.length >= REDEEM_MAX_TRIES) return { error: 'too-many-tries' };
    if (hasFullAccess(accountId)) return { error: 'already-full-access' };
    const key = normAccessCode(rawCode);
    const entry = key && data.accessCodes && data.accessCodes[key];
    if (!entry || entry.revokedAt) { tries.push(t); return { error: 'invalid-code' }; }
    if (entry.usedAt) { tries.push(t); return { error: 'code-used' }; }
    entry.usedAt = t;
    entry.usedBy = a.id;
    entry.usedByName = a.name || a.email;
    a.fullAccess = true;
    a.fullAccessAt = t;
    a.fullAccessCode = entry.code;
    save();
    return { ok: true, account: publicAccount(a) };
  }
  function pinIsSet(a) {
    return !!(a && a.pinHash && a.pinSalt);
  }
  function clearPinFailures(a) {
    if (!a) return;
    a.pinFailedAttempts = 0;
    a.pinLockedUntil = null;
    a.pinHardLocked = false;
  }
  function pinBlockError(a) {
    if (!a) return null;
    if (a.pinHardLocked) return { error: 'pin-locked' };
    if (a.pinLockedUntil && now() < Number(a.pinLockedUntil)) {
      return { error: 'pin-cooldown', retryAfterMs: Number(a.pinLockedUntil) - now() };
    }
    return null;
  }
  function recordPinFailure(a) {
    if (!a) return { error: 'invalid-credentials' };
    a.pinFailedAttempts = Math.max(0, Math.floor(Number(a.pinFailedAttempts) || 0)) + 1;
    if (a.pinFailedAttempts >= PIN_HARD_LOCK_TRIES) {
      a.pinHardLocked = true;
      a.pinLockedUntil = null;
      save();
      return { error: 'pin-locked' };
    }
    // Cooldown starts on the 5th consecutive miss. Later misses (6-9) keep
    // counting toward the hard lock without starting another hour.
    if (a.pinFailedAttempts === PIN_COOLDOWN_TRIES) {
      a.pinLockedUntil = now() + PIN_COOLDOWN_MS;
      save();
      return { error: 'pin-cooldown', retryAfterMs: PIN_COOLDOWN_MS };
    }
    save();
    return { error: 'invalid-credentials' };
  }
  function dummyPinCheck(pin) {
    pinHashEqual(pin || '0000', DUMMY_PIN_SALT.toString('hex'), DUMMY_PIN_HASH.toString('hex'));
  }
  // Shared PIN check for sign-in and lost-email recovery. Unauthenticated
  // failures never say whether the email exists or has a PIN.
  function verifyAccountPin(rawEmail, rawPin, ip = '') {
    const resolved = resolveLoginEmail(rawEmail);
    const pin = normPin(rawPin);
    if (resolved.error === 'bad-email') return { error: 'bad-email' };
    if (resolved.error === 'unknown-handle') {
      const ipList = hit(ipHits, `pin:${ip}`, HOUR);
      if (ipList.length >= LIMITS.verifyPerIpPerHour) return { error: 'rate-limited' };
      dummyPinCheck(pin);
      ipList.push(now());
      return { error: 'invalid-credentials' };
    }
    const email = resolved.email;
    const susp = suspensionOf(email);
    if (susp) return { error: 'suspended', suspension: susp };
    const ipList = hit(ipHits, `pin:${ip}`, HOUR);
    if (ipList.length >= LIMITS.verifyPerIpPerHour) return { error: 'rate-limited' };
    const account = idx.byEmail.get(email) || null;
    if (!account || !pinIsSet(account)) {
      dummyPinCheck(pin);
      ipList.push(now());
      return { error: 'invalid-credentials' };
    }
    const blocked = pinBlockError(account);
    if (blocked) return blocked;
    if (!pin || !pinHashEqual(pin, account.pinSalt, account.pinHash)) {
      ipList.push(now());
      return recordPinFailure(account);
    }
    clearPinFailures(account);
    save();
    return { ok: true, account };
  }
  function setPin(accountId, rawPin, rawConfirm, rawCurrent) {
    const a = data.accounts[accountId];
    if (!a) return { error: 'not-signed-in' };
    const pin = normPin(rawPin);
    const confirm = normPin(rawConfirm);
    if (!pin) return { error: 'pin-invalid' };
    if (!confirm || confirm !== pin) return { error: 'pin-mismatch' };
    if (pinIsSet(a)) {
      const current = normPin(rawCurrent);
      const blocked = pinBlockError(a);
      if (blocked) return blocked;
      if (!current || !pinHashEqual(current, a.pinSalt, a.pinHash)) return recordPinFailure(a);
    }
    const salt = crypto.randomBytes(16);
    a.pinSalt = salt.toString('hex');
    a.pinHash = hashPin(pin, salt).toString('hex');
    clearPinFailures(a);
    save();
    return { ok: true, pinSet: true };
  }
  function removePin(accountId, rawCurrent) {
    const a = data.accounts[accountId];
    if (!a) return { error: 'not-signed-in' };
    if (!pinIsSet(a)) return { ok: true, pinSet: false };
    const blocked = pinBlockError(a);
    if (blocked) return blocked;
    const current = normPin(rawCurrent);
    if (!current || !pinHashEqual(current, a.pinSalt, a.pinHash)) return recordPinFailure(a);
    delete a.pinSalt;
    delete a.pinHash;
    clearPinFailures(a);
    save();
    return { ok: true, pinSet: false };
  }
  function signInWithPin(rawEmail, rawPin, ip = '') {
    const checked = verifyAccountPin(rawEmail, rawPin, ip);
    if (checked.error) return checked;
    const token = newSession({ accountId: checked.account.id });
    save();
    return { ok: true, token, account: publicAccount(checked.account) };
  }
  function startEmailRecovery(rawOldEmail, rawPin, rawNewEmail, ip = '') {
    const oldEmail = normEmail(rawOldEmail);
    const newEmail = normEmail(rawNewEmail);
    if (!oldEmail || !newEmail) return { error: 'bad-email' };
    if (oldEmail === newEmail) return { error: 'same-email' };
    if (idx.byEmail.has(newEmail)) return { error: 'email-exists' };
    const checked = verifyAccountPin(oldEmail, rawPin, ip);
    if (checked.error) return checked;
    const t = now();
    const ipList = hit(ipHits, `req:${ip}`, HOUR);
    if (ipList.length >= LIMITS.perIpPerHour) return { error: 'rate-limited', retryAfterMs: HOUR - (t - ipList[0]) };
    const list = hit(sent, newEmail, HOUR);
    const last = list[list.length - 1];
    if (last && t - last < LIMITS.perEmailGapMs) return { error: 'rate-limited', retryAfterMs: LIMITS.perEmailGapMs - (t - last) };
    if (list.length >= LIMITS.perEmailPerHour) return { error: 'rate-limited', retryAfterMs: HOUR - (t - list[0]) };
    const code = randomCode();
    recoveries.set(newEmail, {
      accountId: checked.account.id,
      oldEmail,
      hash: sha256(`${newEmail}:${code}`),
      expiresAt: t + CODE_TTL_MS,
      tries: 0,
    });
    list.push(t); ipList.push(t);
    return { ok: true, email: newEmail, oldEmail, code, expiresInMs: CODE_TTL_MS, accountId: checked.account.id };
  }
  function verifyEmailRecovery(rawNewEmail, rawCode, ip = '') {
    const newEmail = normEmail(rawNewEmail);
    const code = String(rawCode || '').replace(/\D/g, '');
    if (!newEmail) return { error: 'bad-email' };
    const ipList = hit(ipHits, `ver:${ip}`, HOUR);
    if (ipList.length >= LIMITS.verifyPerIpPerHour) return { error: 'rate-limited' };
    const entry = recoveries.get(newEmail);
    if (!entry) return { error: 'no-code' };
    if (now() > entry.expiresAt) { recoveries.delete(newEmail); return { error: 'expired' }; }
    if (entry.tries >= CODE_MAX_TRIES) { recoveries.delete(newEmail); return { error: 'too-many-tries' }; }
    const a = Buffer.from(sha256(`${newEmail}:${code}`));
    const b = Buffer.from(entry.hash);
    if (code.length !== 6 || !crypto.timingSafeEqual(a, b)) {
      entry.tries += 1;
      ipList.push(now());
      if (entry.tries >= CODE_MAX_TRIES) recoveries.delete(newEmail);
      return { error: 'wrong-code', triesLeft: Math.max(0, CODE_MAX_TRIES - entry.tries) };
    }
    recoveries.delete(newEmail);
    const account = data.accounts[entry.accountId];
    if (!account) return { error: 'invalid-credentials' };
    if (idx.byEmail.has(newEmail) && idx.byEmail.get(newEmail).id !== account.id) return { error: 'email-exists' };
    const susp = suspensionOf(account.email) || suspensionOf(newEmail);
    if (susp) return { error: 'suspended', suspension: susp };
    const oldEmail = account.email;
    account.email = newEmail;
    clearPinFailures(account);
    idx = index();
    codes.delete(oldEmail);
    codes.delete(newEmail);
    const token = newSession({ accountId: account.id });
    save();
    return { ok: true, token, account: publicAccount(account), oldEmail, newEmail, accountId: account.id };
  }
  function adminResetPinLockout(rawEmail) {
    const a = accountByEmail(rawEmail);
    if (!a) return { error: 'not-found' };
    clearPinFailures(a);
    save();
    return { ok: true, email: a.email, pinSet: pinIsSet(a) };
  }

  function sweep() {
    const t = now();
    let n = 0;
    for (const [k, s] of Object.entries(data.sessions)) if (t > s.expiresAt) { delete data.sessions[k]; n++; }
    for (const [e, c] of codes) if (t > c.expiresAt) codes.delete(e);
    for (const [e, c] of recoveries) if (t > c.expiresAt) recoveries.delete(e);
    if (n) save();
    return n;
  }

  return {
    file, load, save, saveRefused, corruptCopyPath, requestCode, verifyCode, sessionOf, accountForToken, claimName, signOut,
    nameAvailable, isRegisteredName, handleAvailable, setHandle, usernameChangeState, setCountry, ensureHandle, migrateAccounts, addXp, levelOf, get, hasFullAccess, isAdminAccount, publicAccount, birthYearOf, sweep,
    lastRedTableQuickPlayDay, markRedTableQuickPlayDay,
    pokerStatus, consumePokerTicket, addPokerKnockouts, recordPokerFinish, POKER_DAILY_TICKETS,
    promoCodesOf, hasRedeemedPromo, recordPromoRedemption,
    suspensionForAccount, endSessionsFor, accountByEmail,
    createAccessCode, listAccessCodes, revokeAccessCode, redeemAccessCode,
    pinIsSet: (accountId) => pinIsSet(data.accounts[accountId]),
    signinMethod, signupPrecheck, setPin, removePin, signInWithPin, startEmailRecovery, verifyEmailRecovery, adminResetPinLockout,
    signInWithVerifiedEmail,
    _data: () => data,
  };
}

// accounts.json beside rooms.json on the Railway volume (or CHINCHON_ACCOUNTS_FILE).
function accountsFileFromEnv(env = process.env) {
  if (env.CHINCHON_ACCOUNTS_FILE) return env.CHINCHON_ACCOUNTS_FILE;
  if (env.CHINCHON_STATE_FILE) return path.join(path.dirname(env.CHINCHON_STATE_FILE), 'accounts.json');
  return null;
}

// "Dannel:20, Ana:3" -> { dannel: 20, ana: 3 } (name/handle keys folded like nameKey).
// Account-id keys ("acc_…:20") keep their original casing so they match a.id.
function testLevelsFromEnv(env = process.env) {
  const out = {};
  String(env.CHINCHON_TEST_LEVELS || '').split(',').forEach((part) => {
    const m = part.split(':');
    const raw = String(m[0] || '').trim();
    const lvl = Math.floor(Number(m[1]));
    if (m.length !== 2 || !raw || !(lvl > 0 && lvl <= 100)) return;
    if (/^acc_/i.test(raw)) {
      out[raw] = lvl;
      out[raw.toLowerCase()] = lvl;
      return;
    }
    if (nameKey(raw)) out[nameKey(raw)] = lvl;
  });
  return out;
}

module.exports = {
  createStore, accountsFileFromEnv, testLevelsFromEnv, normEmail, nameKey, checkName, maskEmail,
  ADMIN_ACCOUNT_ID, ADMIN_TEST_LEVEL, isAdminAccountId,
  parseDateOfBirth, ageOnDate, checkDateOfBirth, cleanCountry, checkCountry: countriesMod.checkCountry, MIN_ACCOUNT_AGE,
  checkHandle: handlesMod.checkHandle, suggestHandle: handlesMod.suggestHandle,
  CODE_TTL_MS, CODE_MAX_TRIES, SESSION_TTL_MS, LIMITS, NAME_MIN, NAME_MAX, USERNAME_CHANGE_MS,
  PIN_RE, PIN_COOLDOWN_TRIES, PIN_HARD_LOCK_TRIES, PIN_COOLDOWN_MS, normPin,
};
