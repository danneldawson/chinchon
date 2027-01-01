'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const PUB = path.join(__dirname, '..', 'public');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');

test('previous round discards are cleared on new shuffle and hidden while dealing', () => {
  assert.match(
    CSS,
    /#table\.dealing #discard-tray,\s*#table\.dealing #discard-top\s*\{\s*visibility:\s*hidden;\s*\}/,
    'discard tray and top discard stay hidden during the shuffle and deal animation',
  );
  assert.match(
    APP,
    /shouldShuffle\(prevView, res, \{ firstDeal \}\)\)\s*\{\s*state\.shownTable = null;\s*state\.shadow = null;\s*state\.watchQueue = \[\];\s*state\.watchPlaying = false;\s*clearDiscardTakeFx\(\);\s*playShuffle\(\);\s*\}/,
    'new round clears previous round shownTable and shadow before ingestSteps runs',
  );
});
