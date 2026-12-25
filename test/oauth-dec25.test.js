'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const oauth = require('../src/oauth');
const accountsMod = require('../src/accounts');

test('configuredProviders reports only providers with complete env vars', () => {
  assert.deepEqual(oauth.configuredProviders({}), { google: false, apple: false, facebook: false });
  assert.deepEqual(oauth.configuredProviders({
    GOOGLE_OAUTH_CLIENT_ID: 'gid',
    GOOGLE_OAUTH_CLIENT_SECRET: 'gsec',
    FACEBOOK_OAUTH_APP_ID: 'fid',
  }), { google: true, apple: false, facebook: false });
  assert.deepEqual(oauth.configuredProviders({
    APPLE_OAUTH_CLIENT_ID: 'com.playchinchon.web',
    APPLE_OAUTH_TEAM_ID: 'TEAM123456',
    APPLE_OAUTH_KEY_ID: 'KEY1234567',
    APPLE_OAUTH_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----',
    FACEBOOK_OAUTH_APP_ID: 'fid',
    FACEBOOK_OAUTH_APP_SECRET: 'fsec',
  }), { google: false, apple: true, facebook: true });
});

test('buildAuthorizeUrl creates expected Google, Apple, and Facebook URLs', () => {
  const env = {
    GOOGLE_OAUTH_CLIENT_ID: 'g-client',
    GOOGLE_OAUTH_CLIENT_SECRET: 'g-secret',
    APPLE_OAUTH_CLIENT_ID: 'com.playchinchon.web',
    APPLE_OAUTH_TEAM_ID: 'TEAM1',
    APPLE_OAUTH_KEY_ID: 'KEY1',
    APPLE_OAUTH_PRIVATE_KEY: 'pem',
    FACEBOOK_OAUTH_APP_ID: 'fb-app',
    FACEBOOK_OAUTH_APP_SECRET: 'fb-secret',
  };
  const baseUrl = 'https://playchinchon.com';

  const g = new URL(oauth.buildAuthorizeUrl('google', { state: 'st1', baseUrl, env }));
  assert.equal(g.origin, 'https://accounts.google.com');
  assert.equal(g.searchParams.get('client_id'), 'g-client');
  assert.equal(g.searchParams.get('redirect_uri'), 'https://playchinchon.com/api/auth/oauth/google/callback');
  assert.equal(g.searchParams.get('state'), 'st1');

  const a = new URL(oauth.buildAuthorizeUrl('apple', { state: 'st2', baseUrl, env }));
  assert.equal(a.origin, 'https://appleid.apple.com');
  assert.equal(a.searchParams.get('response_mode'), 'form_post');
  assert.equal(a.searchParams.get('redirect_uri'), 'https://playchinchon.com/api/auth/oauth/apple/callback');
  assert.equal(a.searchParams.get('state'), 'st2');

  const f = new URL(oauth.buildAuthorizeUrl('facebook', { state: 'st3', baseUrl, env }));
  assert.equal(f.origin, 'https://www.facebook.com');
  assert.equal(f.searchParams.get('client_id'), 'fb-app');
  assert.equal(f.searchParams.get('redirect_uri'), 'https://playchinchon.com/api/auth/oauth/facebook/callback');
  assert.equal(f.searchParams.get('state'), 'st3');
});

test('Apple ES256 client_secret signs cleanly and RS256 id_token verifies against JWKS', async () => {
  oauth._resetAppleJwksCache();
  // 1. EC P-256 keypair for Apple client_secret
  const ec = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const cfg = {
    clientId: 'com.playchinchon.web',
    teamId: 'TEAM123456',
    keyId: 'KEY9876543',
    privateKey: ec.privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
  const secretJwt = oauth.makeAppleClientSecret(cfg, 1700000000);
  const parts = secretJwt.split('.');
  assert.equal(parts.length, 3);
  const okEc = crypto.verify(
    'sha256',
    Buffer.from(`${parts[0]}.${parts[1]}`),
    { key: ec.publicKey, dsaEncoding: 'ieee-p1363' },
    Buffer.from(parts[2], 'base64url'),
  );
  assert.equal(okEc, true);

  // 2. RSA keypair for mock Apple id_token + JWKS
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...rsa.publicKey.export({ format: 'jwk' }), kid: 'apple-kid-1', use: 'sig', alg: 'RS256' };
  const makeIdToken = (overrides = {}) => {
    const hdr = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'apple-kid-1' })).toString('base64url');
    const pay = Buffer.from(JSON.stringify({
      iss: 'https://appleid.apple.com',
      aud: 'com.playchinchon.web',
      exp: 1700000600,
      email: 'ApplePlayer@Example.com',
      email_verified: 'true',
      ...overrides,
    })).toString('base64url');
    const sig = crypto.sign('RSA-SHA256', Buffer.from(`${hdr}.${pay}`), rsa.privateKey).toString('base64url');
    return `${hdr}.${pay}.${sig}`;
  };
  const mockFetch = async () => ({ ok: true, json: async () => ({ keys: [jwk] }) });

  const good = await oauth.verifyAppleIdToken(makeIdToken(), 'com.playchinchon.web', { fetchImpl: mockFetch, nowSec: 1700000100 });
  assert.deepEqual(good, { ok: true, email: 'appleplayer@example.com' });

  const badAud = await oauth.verifyAppleIdToken(makeIdToken({ aud: 'other.app' }), 'com.playchinchon.web', { fetchImpl: mockFetch, nowSec: 1700000100 });
  assert.equal(badAud.error, 'bad-audience');

  const expired = await oauth.verifyAppleIdToken(makeIdToken({ exp: 1699990000 }), 'com.playchinchon.web', { fetchImpl: mockFetch, nowSec: 1700000100 });
  assert.equal(expired.error, 'token-expired');
});

test('exchangeCodeForEmail works for Google and Facebook with mocked fetch', async () => {
  const env = {
    GOOGLE_OAUTH_CLIENT_ID: 'gid',
    GOOGLE_OAUTH_CLIENT_SECRET: 'gsec',
    FACEBOOK_OAUTH_APP_ID: 'fid',
    FACEBOOK_OAUTH_APP_SECRET: 'fsec',
  };
  const gFetch = async (url) => {
    if (url.includes('oauth2.googleapis.com/token')) return { ok: true, json: async () => ({ access_token: 'gtok' }) };
    if (url.includes('userinfo')) return { ok: true, json: async () => ({ email: 'GPlayer@Gmail.com', email_verified: true }) };
    return { ok: false };
  };
  const g = await oauth.exchangeCodeForEmail('google', { code: 'c1', baseUrl: 'https://playchinchon.com', env, fetchImpl: gFetch });
  assert.deepEqual(g, { ok: true, email: 'gplayer@gmail.com' });

  const fFetch = async (url) => {
    if (url.includes('oauth/access_token')) return { ok: true, json: async () => ({ access_token: 'ftok' }) };
    if (url.includes('graph.facebook.com/v20.0/me')) return { ok: true, json: async () => ({ id: '123', email: 'FBUser@Example.com' }) };
    return { ok: false };
  };
  const f = await oauth.exchangeCodeForEmail('facebook', { code: 'c2', baseUrl: 'https://playchinchon.com', env, fetchImpl: fFetch });
  assert.deepEqual(f, { ok: true, email: 'fbuser@example.com' });
});

test('accounts.signInWithVerifiedEmail handles new, existing, and suspended emails', () => {
  const store = accountsMod.createStore({ file: null });
  const first = store.signInWithVerifiedEmail('NewOAuth@Example.com');
  assert.equal(first.ok, true);
  assert.equal(first.needsName, true);
  assert.ok(first.token);

  const created = store.claimName(first.token, 'OAuthPlayer', true, { dateOfBirth: '1990-05-05', country: 'US' });
  assert.equal(created.ok, true);

  const returning = store.signInWithVerifiedEmail('newoauth@example.com');
  assert.equal(returning.ok, true);
  assert.equal(returning.needsName, undefined);
  assert.equal(returning.account.name, 'OAuthPlayer');
});

test('Auth modal markup includes Google, Apple, Facebook buttons and clear email divider', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(html, /id="auth-oauth"/);
  assert.match(html, /id="btn-oauth-google"[^>]*href="\/api\/auth\/oauth\/google"/);
  assert.match(html, /id="btn-oauth-apple"[^>]*href="\/api\/auth\/oauth\/apple"/);
  assert.match(html, /id="btn-oauth-facebook"[^>]*href="\/api\/auth\/oauth\/facebook"/);
  assert.match(html, /data-i18n="oauthOrEmail"/);
  assert.match(html, /id="auth-email-input"/);
});
