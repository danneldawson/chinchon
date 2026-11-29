'use strict';

// Nov 3, 2026 (Dannel): voice-call link for a room. Engine slice: the validator
// (https only, allow-listed call services, max 300 chars).
// Nov 28, 2026: more call services (Meet, Zoom, Teams, Discord) and Zoom subdomains.

const test = require('node:test');
const assert = require('node:assert');
const { validateVoiceLink, VOICE_LINK_MAX } = require('../src/voice-link');

const WA = 'https://call.whatsapp.com/voice/AbCdEf123';

test('validator: https links to the allowed call services only', () => {
  assert.deepStrictEqual(validateVoiceLink(WA), { url: WA, host: 'call.whatsapp.com' });
  assert.strictEqual(validateVoiceLink('  https://chat.whatsapp.com/Xyz ').host, 'chat.whatsapp.com');
  assert.strictEqual(validateVoiceLink('https://facetime.apple.com/join#v=1&p=abc').host, 'facetime.apple.com');
  assert.strictEqual(validateVoiceLink('https://meet.google.com/abc-defg-hij').host, 'meet.google.com');
  assert.strictEqual(validateVoiceLink('https://zoom.us/j/123456789').host, 'zoom.us');
  assert.strictEqual(validateVoiceLink('https://us05web.zoom.us/j/123456789').host, 'us05web.zoom.us');
  assert.strictEqual(validateVoiceLink('https://teams.microsoft.com/l/meetup-join/19%3ameeting').host, 'teams.microsoft.com');
  assert.strictEqual(validateVoiceLink('https://teams.live.com/meet/123').host, 'teams.live.com');
  assert.strictEqual(validateVoiceLink('https://discord.gg/abc123').host, 'discord.gg');
  assert.strictEqual(validateVoiceLink('https://discord.com/invite/abc123').host, 'discord.com');
  assert.deepStrictEqual(validateVoiceLink(''), { url: null, host: null }, 'empty clears');
  for (const bad of ['http://call.whatsapp.com/voice/x', 'http://meet.google.com/abc-defg-hij', 'javascript:alert(1)', 'https://evil.example/x',
    'https://call.whatsapp.com.evil.example/x', 'https://zoom.us.evil.example/j/1', 'https://notzoom.us/j/1',
    'https://meet.google.com.evil.example/x', 'https://user:pw@call.whatsapp.com/x', 'https://call.whatsapp.com:8443/x',
    'call.whatsapp.com/voice/x', 'https://call.whatsapp.com/a b', 42]) {
    assert.ok(validateVoiceLink(bad).error, `refused: ${bad}`);
  }
  assert.ok(validateVoiceLink('http://meet.google.com/abc-defg-hij').error.includes('https'), 'http is refused');
  assert.ok(validateVoiceLink(`https://call.whatsapp.com/${'a'.repeat(VOICE_LINK_MAX)}`).error, 'too long');
});
