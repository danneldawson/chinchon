'use strict';

// Nov 29, 2026 (Dannel): the Active matches section is removed from the
// lobby/home screen entirely: no panel, no client renderer, no feed in the
// lobby state. /api/activity (scripts/safe-to-deploy.js) stays.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const PUB = path.join(__dirname, '..', 'public');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('no Active matches panel in the lobby markup', () => {
  for (const id of ['lobby-matches-label', 'matches-count', 'matches-board', 'match-card', 'btn-match-next', 'no-matches']) {
    assert.ok(!HTML.includes(`id="${id}"`), id);
  }
  assert.doesNotMatch(HTML, /data-i18n="activeMatches"/);
});

test('no client renderer or strings for it', () => {
  assert.doesNotMatch(APP, /renderLobbyMatches|matchIdx|btn-match-next|joinPublicOrRematch|activeMatches:/);
  assert.doesNotMatch(CSS, /\.match-card|\.matches-board|#btn-match-next/);
});

test('the server no longer builds the feed, but /api/activity stays', () => {
  assert.doesNotMatch(SERVER, /function lobbyMatches|matches: lobbyMatches/);
  assert.match(SERVER, /function activitySummary/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'safe-to-deploy.js'), 'utf8'), /activeRooms/);
});
