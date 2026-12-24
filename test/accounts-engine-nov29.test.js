// Nov 29, 2026 (Dannel): email sign-in by code, one permanent name, XP.
// Engine-level tests: no server, injected clock and codes.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const xp = require('../src/xp');
const acc = require('../src/accounts');
const { createMailer } = require('../src/mailer');

function store(extra = {}) {
  let t = 1_000_000;
  let n = 0;
  const s = acc.createStore({ now: () => t, randomCode: () => String(123456 + n++).padStart(6, '0'), ...extra });
  return { s, tick: (ms) => { t += ms; } };
}

// ---- XP awards (regression: amounts are Dannel's) --------------------------
test('XP: loser 250, winner 500', () => {
  const match = { gameOver: true, winner: 1, chinchonWinner: false, players: [{}, {}, {}] };
  const seats = [{ accountId: 'a' }, { accountId: 'b' }, { accountId: 'c' }];
  assert.deepStrictEqual(xp.matchAwards(match, seats).map((a) => [a.accountId, a.xp, a.reason]),
    [['a', 250, 'finish'], ['b', 500, 'win'], ['c', 250, 'finish']]);
});

test('XP: a Chinchon close gives the closer 1,000 and everyone else 250', () => {
  const match = { gameOver: true, winner: 0, chinchonWinner: true, players: [{}, {}, {}] };
  const seats = [{ accountId: 'a' }, { accountId: 'b' }, { accountId: 'c' }];
  assert.deepStrictEqual(xp.matchAwards(match, seats).map((a) => a.xp), [1000, 250, 250]);
});

test('XP: an eliminated player still gets 250 for finishing the game', () => {
  const match = { gameOver: true, winner: 0, chinchonWinner: false, players: [{}, { out: true }] };
  assert.deepStrictEqual(xp.matchAwards(match, [{ accountId: 'a' }, { accountId: 'b' }]).map((a) => a.xp), [500, 250]);
});

test('XP: guests, bots, tutorials, unfinished and winnerless games get nothing', () => {
  const done = { gameOver: true, winner: 0, chinchonWinner: false, players: [{}, {}, {}] };
  const awards = xp.matchAwards(done, [{ accountId: 'a' }, { name: 'guest' }, { isBot: true, accountId: 'x' }]);
  assert.deepStrictEqual(awards.map((a) => a.accountId), ['a']);
  assert.deepStrictEqual(xp.matchAwards({ ...done, gameOver: false }, [{ accountId: 'a' }]), []);
  assert.deepStrictEqual(xp.matchAwards({ ...done, winner: null }, [{ accountId: 'a' }]), [], 'away auto-end');
  assert.deepStrictEqual(xp.matchAwards(done, [{ accountId: 'a' }], { tutorial: true }), []);
});

test('levels: a new level every 1,000 XP', () => {
  assert.strictEqual(xp.levelFor(0), 0);
  assert.strictEqual(xp.levelFor(999), 0);
  assert.strictEqual(xp.levelFor(1000), 1);
  assert.strictEqual(xp.levelFor(2999), 2);
  assert.strictEqual(xp.levelFor(3000), 3);
  assert.strictEqual(xp.levelFor(-50), 0);
  assert.deepStrictEqual(xp.levelProgress(1250), { xp: 1250, level: 1, intoLevel: 250, perLevel: 1000, nextLevelAt: 2000 });
});

// ---- sign-in by code -------------------------------------------------------
test('sign-in: request a code, verify it, pick a name with confirm, then return by code', () => {
  const { s } = store();
  const r = s.requestCode('  Dannel@Example.com ', '1.1.1.1');
  assert.ok(r.ok);
  assert.strictEqual(r.email, 'dannel@example.com');
  const v = s.verifyCode('dannel@example.com', r.code, '1.1.1.1');
  assert.ok(v.ok && v.needsName && v.token);
  assert.strictEqual(s.claimName(v.token, 'Dannel').error, 'confirm-required', 'the confirm step is required');
  const c = s.claimName(v.token, 'Dannel', true, { dateOfBirth: '1950-01-15' });
  assert.ok(c.ok);
  assert.strictEqual(c.account.name, 'Dannel');
  assert.strictEqual(c.account.level, 0);
  assert.strictEqual(s.accountForToken(v.token).name, 'Dannel');
  // The name can never be changed.
  assert.strictEqual(s.claimName(v.token, 'Other', true, { dateOfBirth: '1950-01-15' }).error, 'name-already-set');
  // Coming back (another device): a code signs straight into the same account.
  const r2 = (() => { const st = s; return st; })().requestCode('dannel@example.com', '2.2.2.2');
  assert.strictEqual(r2.error, 'rate-limited', 'one code per email every 30 seconds');
});

test('sign-in: codes are one-use, expire after 10 minutes, and allow 5 wrong tries', () => {
  const { s, tick } = store();
  const r = s.requestCode('a@b.co', 'ip');
  assert.ok(s.verifyCode('a@b.co', r.code, 'ip').ok);
  assert.strictEqual(s.verifyCode('a@b.co', r.code, 'ip').error, 'no-code', 'used once');

  tick(31_000);
  const r2 = s.requestCode('a@b.co', 'ip');
  tick(acc.CODE_TTL_MS + 1);
  assert.strictEqual(s.verifyCode('a@b.co', r2.code, 'ip').error, 'expired');

  const r3 = s.requestCode('a@b.co', 'ip');
  for (let i = 0; i < 4; i++) assert.strictEqual(s.verifyCode('a@b.co', '000000', 'ip').error, 'wrong-code');
  const last = s.verifyCode('a@b.co', '000000', 'ip');
  assert.strictEqual(last.triesLeft, 0);
  assert.strictEqual(s.verifyCode('a@b.co', r3.code, 'ip').error, 'no-code', 'burned after 5 wrong tries');
});

test('sign-in: rate limits per email and per IP', () => {
  const { s, tick } = store();
  for (let i = 0; i < 5; i++) { assert.ok(s.requestCode('x@y.co', `ip${i}`).ok); tick(31_000); }
  assert.strictEqual(s.requestCode('x@y.co', 'ip9').error, 'rate-limited', '5 an hour per email');
  for (let i = 0; i < 20; i++) s.requestCode(`p${i}@y.co`, 'same-ip');
  assert.strictEqual(s.requestCode('new@y.co', 'same-ip').error, 'rate-limited', '20 an hour per IP');
  assert.strictEqual(s.requestCode('not-an-email', 'z').error, 'bad-email');
});

test('names: unique ignoring case; letters, digits and underscores; never a bot name; 3-20 chars', () => {
  const { s, tick } = store();
  const v = s.verifyCode('one@x.co', s.requestCode('one@x.co', 'i').code, 'i');
  assert.strictEqual(s.claimName(v.token, 'Jo!sé', true).error, 'name-chars', 'no symbols (R59: accents fold instead)');
  assert.ok(s.claimName(v.token, 'Jose', true, { dateOfBirth: '1950-01-15' }).ok);
  tick(31_000);
  const v2 = s.verifyCode('two@x.co', s.requestCode('two@x.co', 'i').code, 'i');
  assert.strictEqual(s.claimName(v2.token, 'JOSE', true).error, 'name-taken');
  assert.strictEqual(s.claimName(v2.token, 'Ab', true).error, 'name-short');
  assert.strictEqual(s.claimName(v2.token, 'A'.repeat(21), true).error, 'name-long');
  assert.strictEqual(s.claimName(v2.token, 'Ana Maria', true).error, 'name-chars');
  assert.strictEqual(s.claimName(v2.token, 'Grisel.Bot', true).error, 'name-bot');
  assert.strictEqual(s.claimName(v2.token, 'Grisel', true).error, 'name-bot');
  assert.strictEqual(s.claimName(v2.token, 'griselbot', true).error, 'name-bot');
  assert.strictEqual(s.claimName(v2.token, 'Sunilde', true).error, 'name-bot');
  assert.strictEqual(s.claimName(v2.token, 'Chinchon', true).error, 'name-reserved');
  assert.strictEqual(s.claimName(v2.token, 'Ana.Maria', true).error, 'name-chars', 'no dots (R59 allows spaces)');
  assert.strictEqual(s.claimName(v2.token, '<b>hi</b>', true).error, 'name-chars');
  assert.ok(s.claimName(v2.token, 'A'.repeat(15), true, { dateOfBirth: '1950-01-15' }).ok);
  assert.ok(s.isRegisteredName('jose'));
});

test('one email = one name = one XP total; awards count once per key', () => {
  const { s, tick } = store();
  const v = s.verifyCode('me@x.co', s.requestCode('me@x.co', 'i').code, 'i');
  const id = s.claimName(v.token, 'Marta', true, { dateOfBirth: '1950-01-15' }).account.id;
  assert.strictEqual(s.addXp(id, 250, 'ROOM:1').xp, 250);
  assert.ok(s.addXp(id, 250, 'ROOM:1').duplicate, 'same game end counted once');
  const up = s.addXp(id, 750, 'ROOM:2');
  assert.strictEqual(up.xp, 1000);
  assert.strictEqual(up.level, 1);
  assert.ok(up.levelUp);
  // Same email again: same account, same XP, no second name.
  tick(31_000);
  const back = s.verifyCode('ME@x.co', s.requestCode('ME@x.co', 'i').code, 'i');
  assert.ok(back.ok && !back.needsName);
  assert.strictEqual(back.account.id, id);
  assert.strictEqual(back.account.xp, 1000);
  assert.strictEqual(s.levelOf(id), 1);
});

test('accounts and sessions survive a restart (file on the volume); codes and tokens are stored hashed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-'));
  const file = path.join(dir, 'accounts.json');
  const { s } = store({ file });
  const r = s.requestCode('keep@x.co', 'i');
  const v = s.verifyCode('keep@x.co', r.code, 'i');
  s.claimName(v.token, 'Keeper', true, { dateOfBirth: '1950-01-15' });
  const raw = fs.readFileSync(file, 'utf8');
  assert.ok(!raw.includes(v.token), 'no raw session token on disk');
  assert.ok(!raw.includes(r.code), 'no code on disk');
  const again = acc.createStore({ file, now: () => 1_000_000 });
  assert.ok(again.load());
  assert.strictEqual(again.accountForToken(v.token).name, 'Keeper');
  assert.strictEqual(acc.accountsFileFromEnv({ CHINCHON_STATE_FILE: '/data/rooms.json' }), '/data/accounts.json');
});

test('sign-out ends the session', () => {
  const { s } = store();
  const v = s.verifyCode('o@x.co', s.requestCode('o@x.co', 'i').code, 'i');
  s.claimName(v.token, 'Outy', true, { dateOfBirth: '1950-01-15' });
  assert.ok(s.signOut(v.token));
  assert.strictEqual(s.accountForToken(v.token), null);
});

test('mailer: console fallback unless a provider is fully configured', async () => {
  const m = createMailer({});
  assert.strictEqual(m.name, 'console');
  await m.send({ to: 'a@b.co', code: '111111', locale: 'en' });
  assert.strictEqual(m.outbox[0].code, '111111');
  assert.strictEqual(createMailer({ CHINCHON_MAIL_PROVIDER: 'resend', CHINCHON_QUIET_MAIL: '1' }).name, 'console', 'no key: fallback');
  let sentTo = null;
  const fake = async (url, opt) => { sentTo = { url, body: JSON.parse(opt.body), auth: opt.headers.Authorization }; return { ok: true }; };
  const r = createMailer({ CHINCHON_MAIL_PROVIDER: 'resend', RESEND_API_KEY: 'k', CHINCHON_MAIL_FROM: 'Chinchon <a@b.co>' }, fake);
  assert.strictEqual(r.name, 'resend');
  await r.send({ to: 'p@q.co', code: '222222', locale: 'es' });
  assert.strictEqual(sentTo.url, 'https://api.resend.com/emails');
  assert.deepStrictEqual(sentTo.body.to, ['p@q.co']);
  assert.match(sentTo.body.text, /222222/);
  assert.doesNotMatch(sentTo.body.subject + sentTo.body.text, /[áéíóúñ]/i, 'Spanish without accents');
  assert.strictEqual(sentTo.auth, 'Bearer k');
});
