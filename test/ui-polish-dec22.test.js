'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const HTML = read('public/index.html');
const CSS = read('public/style.css');
const APP = read('public/app.js');
const PAGES = read('src/public-pages.js');
const LEGAL_CSS = read('public/legal.css');

test('Dec 22 UI polish: Home & Rules (#4, #8, #9, #10, #15, #17)', () => {
  // #4: signed-in Join lobby enters directly on first click
  assert.match(APP, /function landingGo\(\) \{\s*if \(state\.account\) \{ signedInNameConfirmed = true; return enterLobby\(\); \}/);
  // #8: centred lobby-enter and full-width input
  assert.match(CSS, /\.lobby-enter #lobby-name \{ max-width: none; width: 100%; \}/);
  // #9: single Shop button on Home, no duplicate Get more coins link
  assert.match(HTML, /id="btn-shop" class="outline small home-shop-btn"/);
  assert.doesNotMatch(HTML, /id="btn-more-coins"/);
  // #10: clean two-row legal footer with support email on its own line
  assert.match(HTML, /<p class="site-footer-support"><a href="mailto:support@playchinchon\.com"/);
  assert.match(PAGES, /<p class="site-footer-support"><a href="mailto:/);
  // #15: single top bar on Rules/legal pages with non-underlined active language
  assert.match(PAGES, /<header class="legal-topbar">/);
  assert.match(LEGAL_CSS, /\.legal-lang-active \{[^}]*text-decoration: none;/);
  // #17: hide You will appear as when signed in; brighter XP bar
  assert.match(APP, /if \(state\.account\) \{\s*box\.textContent = '';\s*box\.classList\.add\('hidden'\);/);
  assert.match(CSS, /\.xp-bar \{[^}]*background: rgba\(255, 255, 255, 0\.22\)/);
});

test('Dec 22 UI polish: Shop modal (#2, #11, #12, #18, #20, #24, #25)', () => {
  // #2: billing note moved below #shop-body, rules note below tablist
  assert.ok(HTML.indexOf('id="shop-body"') < HTML.indexOf('id="shop-billing"'));
  // #11: Coins label instead of yellow tab pill
  assert.match(HTML, /class="shop-coins-label"/);
  assert.doesNotMatch(HTML, /shop-tab active shop-coins-pill/);
  // #12: brighter shop labels and padded Use buttons
  assert.match(CSS, /\.shop-act button \{ padding: 7px 14px;/);
  // #18: no duplicate footer inside shop modal, no repeated Pass title inside pass-card
  assert.doesNotMatch(HTML, /id="shop-footer-nav"/);
  // #20: background scroll locked on both html and body
  assert.match(CSS, /html\.shop-open, body\.shop-open \{ overflow: hidden;/);
  assert.match(APP, /document\.documentElement\.classList\.toggle\('shop-open', !!open\)/);
  // #24: single-row mobile shop tabs
  assert.match(CSS, /\.shop-tabs \{\s*flex-wrap: nowrap; overflow-x: auto;/);
  // #25: muted Owned badge on Extras
  assert.match(APP, /shopEl\('span', 'shop-owned-badge'/);
  assert.match(CSS, /\.shop-owned-badge \{/);
});

test('Dec 22 UI polish: Lobby (#3, #13, #14, #19, #26)', () => {
  // #3: Join, Play solo, Quick Play, and Multiplayer are outline at rest
  assert.match(HTML, /id="btn-gameplay" class="outline"/);
  assert.match(HTML, /id="btn-go-join" class="outline"/);
  assert.match(HTML, /id="btn-quick-play" class="outline"/);
  assert.match(HTML, /id="btn-go-create" class="outline"/);
  // #13: circular i button on Shuffled Play, with the accessible name kept
  assert.match(HTML, /id="btn-shuffled-info"[^>]*aria-label="About The Red Table"/);
  assert.match(HTML, /class="shuffled-info-icon" aria-hidden="true">i</);
  assert.doesNotMatch(HTML, /shuffled-info-label/);
  assert.match(APP, /shuffledPlayInfo: 'About The Red Table'/);
  assert.match(APP, /shuffledPlayInfo: 'Sobre La Mesa Roja'/);
  assert.match(CSS, /#lobby-table #btn-shuffled-info \{[^}]*border-radius:\s*50%/);
  assert.match(CSS, /#lobby-table #btn-shuffled-info \{[^}]*#d4483c/);
  assert.match(CSS, /#lobby-table #btn-shuffled-info \{[^}]*#ff8a78/);
  assert.doesNotMatch(CSS, /#lobby-table #btn-shuffled-info \{[^}]*#e0b14a/);
  // #14: matching 32px circles for Rules and Exit
  assert.match(CSS, /#btn-rules-top\.lobby-rules-btn \{[^}]*height: 32px; width: 32px;/);
  assert.match(CSS, /#btn-leave-lobby\.lobby-exit-btn \{[^}]*height: 32px; width: 32px;/);
  // #19: No messages yet placeholder in EN and accent-free ES
  assert.match(APP, /noMessagesYet: 'No messages yet'/);
  assert.match(APP, /noMessagesYet: 'Sin mensajes todavia'/);
  // #26: Coming Soon wraps onto 2 lines
  assert.match(CSS, /#lobby-soon \.lobby-soon-list li \{[^}]*-webkit-line-clamp: 2;/);
});

test('Dec 22 UI polish: Game Table (#1, #5, #6, #7, #16, #21, #22, #23)', () => {
  // #1: stock stack clears Stock label below
  assert.match(CSS, /\.pile-stock \.stock-stack,[\s\S]*margin-bottom: 12px;/);
  // #5 & #6: raised hand tray & larger desktop/iPad cards
  assert.match(CSS, /#game > #south \{[^}]*top: max\(9\.75rem, calc\(50% - 16rem\)\);[^}]*transform: none;/);
  assert.match(CSS, /clamp\(62px, calc\(\(100cqw - 3 \* var\(--hgap\) - 10px\) \/ 4\), 100px\)/);
  // #7: bigger brighter top-bar controls
  assert.match(CSS, /#game \.sound-toggle \{\s*min-width: 34px;/);
  // #16: deadwood -> leftover in EN UI
  assert.match(APP, /deadwood: 'leftover',/);
  // #21: hide empty dashed drawn-card box on mobile portrait
  assert.match(CSS, /#hand:not\(:has\(> \.drawn-locked\)\)::after \{ display: none; \}/);
  // #22: wider mobile seat names
  assert.match(CSS, /\.seat-name \{ max-width: 102px; \}/);
  // #23: tighter mobile tray padding & Pause/Leave spacing
  assert.match(CSS, /#game #btn-pause-match \{ margin-right: 4px; \}/);
});
