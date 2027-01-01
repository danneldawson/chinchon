'use strict';

// Tiebreak clocks render in the viewer's zone, with the Pacific day as a reference.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('a Madrid viewer sees local Tiebreak time plus the Pacific reference', () => {
  const script = `
    const fs = require('fs');
    const vm = require('vm');
    const APP = fs.readFileSync(${JSON.stringify(path.join(__dirname, '..', 'public', 'app.js'))}, 'utf8');
    const start = APP.indexOf('function potmLocalTime(ms)');
    const end = APP.indexOf('function potmCountdown(ms)');
    const ctx = { lang: 'en', escapeHtml: (s) => String(s) };
    vm.runInNewContext(APP.slice(start, end), ctx);
    const slot = Date.UTC(2027, 2, 2, 0, 0, 0);
    process.stdout.write(JSON.stringify({
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      local: ctx.potmLocalTime(slot),
      pacific: ctx.potmPtTime(slot),
      label: ctx.potmTimeLabel(slot),
      html: ctx.potmTimeHtml(slot),
    }));
  `;
  const child = spawnSync(process.execPath, ['-e', script], {
    env: { ...process.env, TZ: 'Europe/Madrid' },
    encoding: 'utf8',
  });
  assert.equal(child.status, 0, child.stderr);
  const rendered = JSON.parse(child.stdout);
  // 4:00 PM PT on Monday Mar 1, 2027 is 1:00 AM Tuesday Mar 2 in Madrid.
  assert.equal(rendered.zone, 'Europe/Madrid');
  assert.match(rendered.local, /Tue/);
  assert.match(rendered.local, /Mar 2/);
  assert.match(rendered.local, /1:00/);
  assert.doesNotMatch(rendered.local, /PT/);
  assert.match(rendered.pacific, /Mon/);
  assert.match(rendered.pacific, /4:00/);
  assert.match(rendered.pacific, /PT$/);
  assert.equal(rendered.label, `${rendered.local} · ${rendered.pacific}`);
  assert.match(rendered.html, /potm-time-local/);
  assert.match(rendered.html, /potm-time-pt/);
  assert.match(rendered.html, /Mar 2/);
  assert.match(rendered.html, /4:00/);
  assert.match(rendered.html, /PT/);
});
