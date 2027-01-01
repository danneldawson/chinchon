'use strict';

// Dec 27, 2026 (Dannel):
// - OAuth fast sign-up (Google/Apple/Facebook) lives on the first landing page only.
// - Sign up is a dedicated 2-step flow:
//   Step 1: Email, Year of birth, Country (+ Username only if not already entered or if taken) + Complete sign up
//   Step 2: Check your inbox and enter code in the box to confirm your email + Enter + Didn't receive code
//   Once confirmed -> straight to the Lobby.
// - 4-digit PIN stays inside Account, not on Sign up.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

test('OAuth fast sign-up lives on the first landing page only, not inside auth-email', () => {
  const oauthPos = html.indexOf('id="auth-oauth"');
  const authBoxPos = html.indexOf('id="auth-box"');
  assert.ok(oauthPos !== -1 && authBoxPos !== -1);
  assert.ok(oauthPos < authBoxPos, 'auth-oauth is placed inside the first landing page before auth-box');
  assert.match(css, /#lobby-enter\.is-signed-in #auth-oauth \{ display: none; \}/);
});

test('Sign up has dedicated 2-step form (email, year of birth, country -> code confirmation -> straight to Lobby)', () => {
  assert.match(html, /id="auth-signup"/);
  assert.match(html, /id="auth-signup-name-wrap"/);
  assert.match(html, /id="auth-signup-email"/);
  assert.match(html, /id="auth-signup-year"/);
  assert.match(html, /id="auth-signup-country"/);
  assert.match(html, /id="btn-auth-signup-submit"[^>]*>Complete sign up</);
  assert.match(html, /id="auth-signup-code"/);
  assert.match(html, /Check your inbox and enter code in the box to confirm your email/);
  assert.match(html, /id="btn-auth-signup-enter"[^>]*>Enter</);
  assert.match(html, /id="btn-auth-signup-resend"[^>]*>Didn't receive code</);
  // No PIN or Lost access to email inside #auth-signup
  const signupBlock = html.slice(html.indexOf('id="auth-signup"'), html.indexOf('id="auth-signup-code"'));
  assert.doesNotMatch(signupBlock, /btn-auth-pin|btn-auth-lost-email/);
  // Username field hidden when already entered on first page
  assert.match(app, /auth-signup-name-wrap'\)\.classList\.toggle\('hidden', hasName\)/);
  // Once confirmed -> straight to Lobby
  assert.match(app, /async function authSignupVerify\(\)[\s\S]*?await goStraightToLobbyAfterAuth\(\);/);
});

test('4-digit PIN remains available inside Account', () => {
  assert.match(html, /id="account-pin-row"/);
});

test('Sign-in skips the signed-in landing page straight to Lobby and formats signed-in users as @user', () => {
  assert.match(app, /async function goStraightToLobbyAfterAuth\(\)\s*\{[\s\S]*?await enterLobby\(\);/);
  assert.match(app, /async function finishSignedInAuth\(\)\s*\{[\s\S]*?goStraightToLobbyAfterAuth\(\)/);
  assert.match(app, /const atName = \('@' \+ String\(a\.handle \|\| a\.name \|\| ''\)\.replace\(\/\^@\/, ''\)\);/);
  assert.match(app, /nameInput\.value = atName;/);
  assert.match(app, /\$\('account-name'\)\.textContent = atName;/);
  assert.match(app, /refreshAccount\(\)\.then\(\(me\) => \{[\s\S]*?enterLobby\(\);/);
});
