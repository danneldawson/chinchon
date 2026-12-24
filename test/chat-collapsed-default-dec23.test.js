'use strict';

// Dec 23, 2026 (Dannel): contract the chat box by default when it is not being
// used. Lobby General chat starts as a compact bar; room chat stays a closed
// bubble until the player opens it. New messages while contracted only raise
// the unread badge and never steal focus.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const pub = path.join(__dirname, '..', 'public');
const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(pub, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(pub, 'style.css'), 'utf8');

test('lobby General chat markup starts collapsed with a compact toggle', () => {
  const chat = html.slice(html.indexOf('id="lobby-chat"'), html.indexOf('id="gameplay"'));
  assert.match(chat, /id="lobby-chat" class="lobby-panel collapsed"/);
  assert.match(chat, /id="btn-lobby-chat-toggle"/);
  assert.match(chat, /aria-expanded="false"/);
  assert.match(chat, /id="lobby-chat-badge"/);
  assert.match(chat, /id="lobby-chat-log"/);
  assert.match(chat, /id="lobby-chat-input"/);
  assert.match(chat, /id="btn-lobby-chat-send"/);
  assert.match(chat, /data-i18n="generalChat"/);
});

test('room chat panel starts closed; the bubble is the compact toggle', () => {
  assert.match(html, /<div id="chat" class="hidden"/);
  assert.doesNotMatch(html, /<div id="chat" class="[^"]*\bopen\b/);
  assert.match(html, /id="chat-bubble"[^>]*aria-expanded="false"/);
  assert.match(css, /#chat \{[^}]*display:\s*none/);
  assert.match(css, /#chat\.open:not\(\.hidden\)\s*\{\s*display:\s*flex/);
});

test('collapsed lobby chat hides the log and Send row and drops the tall min-height', () => {
  assert.match(css, /#lobby-chat\.collapsed #lobby-chat-log/);
  assert.match(css, /#lobby-chat\.collapsed > \.chat-send-row/);
  assert.match(css, /#lobby-chat\.collapsed \{[^}]*min-height:\s*0/);
  assert.match(css, /#btn-lobby-chat-toggle\.lobby-chat-toggle/);
});

test('entering the lobby or returning to it contracts General chat without focusing', () => {
  assert.match(js, /function setLobbyChatOpen\(open, opts\)/);
  assert.match(js, /setLobbyChatOpen\(false, \{ focus: false \}\)/);
  const enter = js.slice(js.indexOf('async function enterLobby()'), js.indexOf('async function enterLobby()') + 1800);
  assert.match(enter, /setLobbyChatOpen\(false, \{ focus: false \}\)/);
  const back = js.slice(js.indexOf('function goToLobby()'), js.indexOf('function goToLobby()') + 900);
  assert.match(back, /setLobbyChatOpen\(false, \{ focus: false \}\)/);
});

test('lobby toggle expands and collapses; unread badge while contracted; no auto-open', () => {
  assert.match(js, /btn-lobby-chat-toggle'\)\.addEventListener\('click', \(\) => setLobbyChatOpen\(!lobbyChatIsOpen\(\)\)\)/);
  assert.match(js, /if \(primed && !lobbyChatIsOpen\(\) && !mine\) lobbyChatUnread\+\+/);
  assert.match(js, /badge\.classList\.toggle\('hidden', \(lobbyChatUnread === 0 && !lobbyChatMentioned\) \|\| lobbyChatIsOpen\(\)\)/);
  const poll = js.slice(js.indexOf('// General chat (append only unseen)'), js.indexOf('lobbyChatSeen = msgs.length') + 200);
  assert.doesNotMatch(poll, /setLobbyChatOpen\(true/);
  assert.match(js, /if \(!opts \|\| opts\.focus !== false\)/);
});

test('starting or joining a game contracts room chat and keeps the unread badge', () => {
  const enter = js.slice(js.indexOf('async function enterGame()'), js.indexOf('async function enterGame()') + 700);
  assert.match(enter, /setChatOpen\(false\)/);
  assert.match(js, /if \(_chatRoom !== state\.code\) \{\s*setChatOpen\(false\);/);
  assert.match(js, /if \(fresh && !chatIsOpen\(\) && m\.name !== myName\) _chatUnread\+\+/);
  assert.match(js, /\$\('chat-bubble'\)\.addEventListener\('click', \(\) => setChatOpen\(!chatIsOpen\(\)\)\)/);
  const openFn = js.slice(js.indexOf('function setChatOpen(open)'), js.indexOf('function setChatOpen(open)') + 700);
  assert.match(openFn, /\$\('chat-input'\)\.focus\(\{ preventScroll: true \}\)/);
  assert.match(openFn, /if \(open\)/);
});

test('English and Spanish keep the General chat and Room chat labels', () => {
  assert.match(js, /generalChat: 'General chat'/);
  assert.match(js, /generalChat: 'Chat general'/);
  assert.match(js, /roomChat: 'Room chat'/);
  assert.match(js, /roomChat: 'Chat de sala'/);
});
