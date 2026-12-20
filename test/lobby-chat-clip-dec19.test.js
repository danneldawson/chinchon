'use strict';

// Dec 19, 2026: on the lobby, General chat's "Say something..." field and
// Send button were clipped by the bottom of the chat panel. The panel is a
// column flex box in an auto grid row; height:auto let the row collapse to
// the 150px / 120px min-height and overflow:hidden cut the input in half.
// These guards keep the winning rules that size the panel to its content.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

const MARK = 'Dec 19, 2026: lobby General chat input row clipped by the panel.';

test('lobby chat markup still has the log, the input and Send', () => {
  const chat = html.slice(html.indexOf('id="lobby-chat"'), html.indexOf('id="gameplay"'));
  assert.match(chat, /id="lobby-chat-log"/);
  assert.match(chat, /id="lobby-chat-input"/);
  assert.match(chat, /id="btn-lobby-chat-send"/);
});

test('winning lobby chat rules size the panel to its content so the input is not clipped', () => {
  const i = css.indexOf(MARK);
  assert.ok(i !== -1, 'Dec 19 chat clip block missing');
  const block = css.slice(i);
  assert.match(block, /#lobby-chat \{[^}]*height:\s*max-content;/);
  assert.match(block, /#lobby-chat \{[^}]*overflow:\s*hidden;/);
  assert.match(block, /#lobby-chat > \.chat-send-row \{[^}]*flex:\s*0 0 auto;/);
  assert.match(block, /#lobby-main #lobby-chat-log \{[^}]*overflow-y:\s*auto;/);
  assert.match(block, /#lobby-main #lobby-chat-log \{[^}]*max-height:\s*220px;/);
  assert.ok(css.lastIndexOf('#lobby-chat {\n  height: max-content;') > css.lastIndexOf('#lobby-chat { min-height: 150px; overflow: hidden; }'),
    'content-sized chat comes after the old 150px overflow:hidden phone rule');
});

test('Quick Play panel stays compact so lobby chat is not clipped', () => {
  assert.match(css, /#lobby-table\.quick-play-panel \{/);
  assert.match(html, /id="btn-quick-play"/);
  assert.match(html, /id="shuffled-play-explain"/);
  assert.match(html, /id="btn-shuffled-info"/);
  assert.match(html, /id="lobby-chat"/);
  assert.match(css, /#lobby-table #shuffled-play-explain \{[^}]*display:\s*none/);
});
