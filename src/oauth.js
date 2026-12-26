'use strict';

// Fast sign-up / sign-in via Google, Apple, and Facebook (Dec 25, 2026, Dannel).
// Zero external dependencies: uses Node's built-in fetch + crypto.
// Each provider only activates when its env vars are configured.

const crypto = require('crypto');

const PROVIDERS = ['google', 'apple', 'facebook'];
const STATE_COOKIE = 'chinchon_oauth_state';
const STATE_TTL_SEC = 600;
const JWKS_CACHE_MS = 6 * 60 * 60 * 1000;

let appleJwksCache = { keys: null, fetchedAt: 0 };

function envTrim(env, key) {
  return String((env && env[key]) || '').trim();
}

function normalizePem(raw) {
  return String(raw || '').trim().replace(/\\n/g, '\n');
}

function providerConfig(provider, env = process.env) {
  if (provider === 'google') {
    const clientId = envTrim(env, 'GOOGLE_OAUTH_CLIENT_ID');
    const clientSecret = envTrim(env, 'GOOGLE_OAUTH_CLIENT_SECRET');
    return clientId && clientSecret ? { clientId, clientSecret } : null;
  }
  if (provider === 'apple') {
    const clientId = envTrim(env, 'APPLE_OAUTH_CLIENT_ID');
    const teamId = envTrim(env, 'APPLE_OAUTH_TEAM_ID');
    const keyId = envTrim(env, 'APPLE_OAUTH_KEY_ID');
    const privateKey = normalizePem(env && env.APPLE_OAUTH_PRIVATE_KEY);
    return clientId && teamId && keyId && privateKey ? { clientId, teamId, keyId, privateKey } : null;
  }
  if (provider === 'facebook') {
    const clientId = envTrim(env, 'FACEBOOK_OAUTH_APP_ID');
    const clientSecret = envTrim(env, 'FACEBOOK_OAUTH_APP_SECRET');
    return clientId && clientSecret ? { clientId, clientSecret } : null;
  }
  return null;
}

function configuredProviders(env = process.env) {
  return {
    google: !!providerConfig('google', env),
    apple: !!providerConfig('apple', env),
    facebook: !!providerConfig('facebook', env),
  };
}

function baseUrlFromReq(req, env = process.env) {
  const override = envTrim(env, 'OAUTH_BASE_URL').replace(/\/+$/, '');
  if (override) return override;
  const proto = String((req && req.headers && req.headers['x-forwarded-proto']) || 'http').split(',')[0].trim() || 'http';
  const host = String((req && req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || 'localhost').split(',')[0].trim();
  return `${proto}://${host}`;
}

function callbackUrl(provider, baseUrl) {
  return `${String(baseUrl || '').replace(/\/+$/, '')}/api/auth/oauth/${provider}/callback`;
}

function makeState() {
  return crypto.randomBytes(24).toString('base64url');
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  if (!ba.length || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function stateCookieHeader(req, provider, value, maxAgeSec) {
  const https = String((req && req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim() === 'https';
  // Apple sends its callback via cross-site POST (response_mode=form_post), which needs SameSite=None; Secure on HTTPS.
  const sameSite = provider === 'apple' && https ? 'None' : 'Lax';
  const sec = https || sameSite === 'None' ? '; Secure' : '';
  return `${STATE_COOKIE}=${value ? encodeURIComponent(value) : ''}; Path=/api/auth/oauth; HttpOnly; SameSite=${sameSite}; Max-Age=${maxAgeSec}${sec}`;
}

function buildAuthorizeUrl(provider, { state, baseUrl, env = process.env }) {
  const cfg = providerConfig(provider, env);
  if (!cfg) return null;
  const redirectUri = callbackUrl(provider, baseUrl);
  if (provider === 'google') {
    const q = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${q.toString()}`;
  }
  if (provider === 'apple') {
    const q = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      response_mode: 'form_post',
      scope: 'name email',
      state,
    });
    return `https://appleid.apple.com/auth/authorize?${q.toString()}`;
  }
  if (provider === 'facebook') {
    const q = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'email',
      state,
    });
    return `https://www.facebook.com/v20.0/dialog/oauth?${q.toString()}`;
  }
  return null;
}

function b64urlJson(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

function makeAppleClientSecret(cfg, nowSec = Math.floor(Date.now() / 1000)) {
  const header = b64urlJson({ alg: 'ES256', kid: cfg.keyId, typ: 'JWT' });
  const payload = b64urlJson({
    iss: cfg.teamId,
    iat: nowSec,
    exp: nowSec + 300,
    aud: 'https://appleid.apple.com',
    sub: cfg.clientId,
  });
  const input = `${header}.${payload}`;
  const sig = crypto.sign('sha256', Buffer.from(input), {
    key: cfg.privateKey,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
  return `${input}.${sig}`;
}

function decodeJwtParts(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return { header, payload, signingInput: `${parts[0]}.${parts[1]}`, signature: Buffer.from(parts[2], 'base64url') };
  } catch {
    return null;
  }
}

async function fetchAppleJwks(fetchImpl = fetch, force = false) {
  const now = Date.now();
  if (!force && appleJwksCache.keys && now - appleJwksCache.fetchedAt < JWKS_CACHE_MS) {
    return appleJwksCache.keys;
  }
  const r = await fetchImpl('https://appleid.apple.com/auth/keys');
  if (!r.ok) throw new Error('apple-jwks-failed');
  const json = await r.json();
  const keys = Array.isArray(json && json.keys) ? json.keys : [];
  appleJwksCache = { keys, fetchedAt: now };
  return keys;
}

async function verifyAppleIdToken(idToken, expectedAud, { fetchImpl = fetch, nowSec = Math.floor(Date.now() / 1000) } = {}) {
  const jwt = decodeJwtParts(idToken);
  if (!jwt || !jwt.header || !jwt.payload) return { error: 'bad-id-token' };
  const { header, payload, signingInput, signature } = jwt;
  if (header.alg !== 'RS256' || !header.kid) return { error: 'bad-id-token' };
  if (payload.iss !== 'https://appleid.apple.com') return { error: 'bad-issuer' };
  if (payload.aud !== expectedAud) return { error: 'bad-audience' };
  if (!payload.exp || Number(payload.exp) < nowSec - 30) return { error: 'token-expired' };

  let keys = await fetchAppleJwks(fetchImpl, false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await fetchAppleJwks(fetchImpl, true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) return { error: 'unknown-key' };
  const pubKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const valid = crypto.verify('RSA-SHA256', Buffer.from(signingInput), pubKey, signature);
  if (!valid) return { error: 'bad-signature' };

  const email = String(payload.email || '').trim().toLowerCase();
  const verified = payload.email_verified === true || payload.email_verified === 'true';
  if (!email || !verified) return { error: 'no-verified-email' };
  return { ok: true, email };
}

async function exchangeCodeForEmail(provider, { code, baseUrl, env = process.env, fetchImpl = fetch }) {
  const cfg = providerConfig(provider, env);
  if (!cfg) return { error: 'not-configured' };
  const redirectUri = callbackUrl(provider, baseUrl);

  if (provider === 'google') {
    const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });
    if (!tokenRes.ok) return { error: 'token-exchange-failed' };
    const tokenJson = await tokenRes.json();
    if (!tokenJson || !tokenJson.access_token) return { error: 'token-exchange-failed' };
    const userRes = await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (!userRes.ok) return { error: 'userinfo-failed' };
    const user = await userRes.json();
    if (!user || !user.email || user.email_verified !== true) return { error: 'no-verified-email' };
    return { ok: true, email: String(user.email).trim().toLowerCase() };
  }

  if (provider === 'facebook') {
    const tokenQ = new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: redirectUri,
      code,
    });
    const tokenRes = await fetchImpl(`https://graph.facebook.com/v20.0/oauth/access_token?${tokenQ.toString()}`);
    if (!tokenRes.ok) return { error: 'token-exchange-failed' };
    const tokenJson = await tokenRes.json();
    if (!tokenJson || !tokenJson.access_token) return { error: 'token-exchange-failed' };
    const userQ = new URLSearchParams({ fields: 'id,email', access_token: tokenJson.access_token });
    const userRes = await fetchImpl(`https://graph.facebook.com/v20.0/me?${userQ.toString()}`);
    if (!userRes.ok) return { error: 'userinfo-failed' };
    const user = await userRes.json();
    if (!user || !user.email) return { error: 'no-verified-email' };
    return { ok: true, email: String(user.email).trim().toLowerCase() };
  }

  if (provider === 'apple') {
    const clientSecret = makeAppleClientSecret(cfg);
    const tokenRes = await fetchImpl('https://appleid.apple.com/auth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
      }).toString(),
    });
    if (!tokenRes.ok) return { error: 'token-exchange-failed' };
    const tokenJson = await tokenRes.json();
    if (!tokenJson || !tokenJson.id_token) return { error: 'token-exchange-failed' };
    return verifyAppleIdToken(tokenJson.id_token, cfg.clientId, { fetchImpl });
  }

  return { error: 'unknown-provider' };
}

module.exports = {
  PROVIDERS,
  STATE_COOKIE,
  STATE_TTL_SEC,
  providerConfig,
  configuredProviders,
  baseUrlFromReq,
  callbackUrl,
  makeState,
  safeEqual,
  stateCookieHeader,
  buildAuthorizeUrl,
  makeAppleClientSecret,
  verifyAppleIdToken,
  exchangeCodeForEmail,
  _resetAppleJwksCache: () => { appleJwksCache = { keys: null, fetchedAt: 0 }; },
};
