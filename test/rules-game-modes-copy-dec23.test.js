'use strict';

// Dec 23, 2026: Rules screens and the crawlable /rules pages group Classic,
// Minus 10, and Chinchon into three separate mode cards. Out and match says
// more than one player can be eliminated in the same round.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { createServer } = require('../server');
const modes = require('../src/game-modes');

const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
const INDEX = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public', 'style.css'), 'utf8');
const LEGAL_CSS = fs.readFileSync(path.join(ROOT, 'public', 'legal.css'), 'utf8');

function ruleBody(block, title) {
  const re = new RegExp("\\{ title: '" + title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ":?', body: '((?:\\\\'|[^'])*)'");
  const m = block.match(re);
  assert.ok(m, `missing rules body for ${title}`);
  return m[1].replace(/\\'/g, "'");
}

function modeBlock(block, mode) {
  const start = block.indexOf("mode: '" + mode + "'");
  assert.ok(start >= 0, `missing mode ${mode}`);
  const next = block.indexOf("mode: '", start + 1);
  const slice = next >= 0 ? block.slice(start, next) : block.slice(start);
  return slice.replace(/\\'/g, "'");
}

function modesOf(block) {
  return [...block.matchAll(/mode: '((?:\\'|[^'])*)'/g)].map((m) => m[1]);
}

function appRules() {
  return {
    en: APP.slice(APP.indexOf('const RULES_EN'), APP.indexOf('const RULES_ES')),
    es: APP.slice(APP.indexOf('const RULES_ES'), APP.indexOf('function rulesForLang')),
  };
}

function get(port, pathname) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: pathname }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    }).on('error', reject);
  });
}

function visibleHtml(html) {
  return html.replace(/<div hidden[\s\S]*?<\/div>/, '');
}

function headingIndex(html, tag, heading) {
  const i = html.indexOf(`<${tag}>${heading}</${tag}>`);
  assert.ok(i >= 0, `missing ${tag} ${heading}`);
  return i;
}

test('in-game Rules render separate mode cards in Classic, Minus 10, Chinchon, One Killer Round, Smoking Break order', () => {
  const { en, es } = appRules();
  assert.deepEqual(modesOf(en), ['Classic Mode', 'Minus 10 Mode', 'Chinchon Mode', 'One Killer Round', 'Smoking Break Mode', 'Chin-Poquer']);
  assert.deepEqual(modesOf(es), ['Modo Clasico:', 'Modo Menos 10:', 'Modo Chinchon:', 'Modo Ronda Mortal:', 'Modo Pausa de Cigarro:', 'Chin-Poquer:']);
  assert.match(INDEX, /id="gameplay-rules"/);
  assert.match(APP, /className = 'rules-mode'/);
  assert.match(CSS, /\.rules-mode \{/);
  assert.match(CSS, /\.rules-mode-title \{/);
  assert.match(LEGAL_CSS, /\.legal-page \.rules-mode \{/);
});

test('Classic Out and match allows more than one elimination in the same round', () => {
  const { en, es } = appRules();
  const classicEn = modeBlock(en, 'Classic Mode');
  const classicEs = modeBlock(es, 'Modo Clasico:');
  const outEn = ruleBody(classicEn, 'Out and match');
  const outEs = ruleBody(classicEs, 'Salida y partida');
  assert.match(outEn, /101 or more/);
  assert.match(outEn, /More than one player can be eliminated in the same round/);
  assert.match(outEn, /only one player remains standing as the winner/);
  assert.doesNotMatch(outEn, /One player at a time/);
  assert.match(outEs, /101 puntos o mas/);
  assert.match(outEs, /Mas de un jugador puede quedar fuera en la misma ronda/);
  assert.match(outEs, /solo quede un jugador en pie como ganador/);
  assert.doesNotMatch(outEs, /un jugador a la vez/);
});

test('Minus 10 and Chinchon mode cards carry the engine thresholds and close rules', () => {
  const { en, es } = appRules();
  const minusEn = modeBlock(en, 'Minus 10 Mode');
  const minusEs = modeBlock(es, 'Modo Menos 10:');
  const chinEn = modeBlock(en, 'Chinchon Mode');
  const chinEs = modeBlock(es, 'Modo Chinchon:');

  assert.equal(modes.CHINCHON_ELIMINATION, 76);
  assert.equal(modes.MINUS10_ELIMINATION, 51);
  assert.equal(modes.MIN_SCORE, -50);

  assert.match(minusEn, /clean hand/);
  assert.match(minusEn, /0 leftover cards/);
  assert.match(minusEn, /Every legal close scores −10/);
  assert.match(minusEn, /including a 7-card Chinchon/);
  assert.match(minusEn, /51 points or more/);
  assert.match(minusEn, /−50 points or lower wins the match immediately/);
  assert.match(minusEn, /closer's melds stay locked/);
  assert.match(minusEn, /Close button is always available/);

  assert.match(minusEs, /mano limpia/);
  assert.match(minusEs, /0 cartas sobrantes/);
  assert.match(minusEs, /Cada cierre legal suma −10/);
  assert.match(minusEs, /incluido un Chinchon de 7 cartas/);
  assert.match(minusEs, /51 puntos o mas/);
  assert.match(minusEs, /−50 puntos o menos gana la partida al momento/);
  assert.match(minusEs, /quedan bloqueados/);

  assert.match(chinEn, /7-card continuous run of the same suit/);
  assert.match(chinEn, /7 cards of the same number/);
  assert.match(chinEn, /scores 0 points/);
  assert.match(chinEn, /does not win the match on the spot/);
  assert.match(chinEn, /no lay-offs onto other players/);
  assert.match(chinEn, /76 points or more/);
  assert.match(chinEn, /sudden-death round/);
  assert.match(chinEn, /Close button is always available/);
  assert.match(chinEn, /false close leaves your hand face up/);

  assert.match(chinEs, /escalera continua de 7 cartas del mismo palo/);
  assert.match(chinEs, /7 cartas del mismo numero/);
  assert.match(chinEs, /suma 0 puntos/);
  assert.match(chinEs, /76 puntos o mas/);
  assert.match(chinEs, /muerte subita/);
  assert.match(chinEs, /boton Cerrar esta siempre disponible/);
  assert.match(chinEs, /cierre falso deja tu mano boca arriba/);
});

test('HTTP: /rules and /rules?lang=es show separated mode cards', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const en = await get(port, '/rules');
    const es = await get(port, '/rules?lang=es');
    assert.equal(en.status, 200);
    assert.equal(es.status, 200);

    const enHtml = visibleHtml(en.body);
    const esHtml = visibleHtml(es.body);

    const classicEn = headingIndex(enHtml, 'h2', 'Classic Mode');
    const minusEn = headingIndex(enHtml, 'h2', 'Minus 10 Mode');
    const chinEn = headingIndex(enHtml, 'h2', 'Chinchón Mode');
    const killerEn = headingIndex(enHtml, 'h2', 'One Killer Round');
    const smokeEn = headingIndex(enHtml, 'h2', 'Smoking Break Mode');
    const pokerEn = headingIndex(enHtml, 'h2', 'Chin-Poquer');
    assert.ok(classicEn < minusEn && minusEn < chinEn && chinEn < killerEn && killerEn < smokeEn && smokeEn < pokerEn, 'EN /rules order: Classic, Minus 10, Chinchón, One Killer Round, Smoking Break, Chin-Poquer');
    assert.match(enHtml, /1 round\. Only a 7-card Chinchón closes/);
    assert.match(enHtml, /class="rules-mode"/);
    assert.match(enHtml, /30-second turn clock/);
    assert.match(enHtml, /starts when it is your turn/);
    assert.match(enHtml, /Premier Pass to host/);

    const classicEs = headingIndex(esHtml, 'h2', 'Modo Clásico');
    const minusEs = headingIndex(esHtml, 'h2', 'Modo Menos 10');
    const chinEs = headingIndex(esHtml, 'h2', 'Modo Chinchón');
    const killerEs = headingIndex(esHtml, 'h2', 'Modo Ronda Mortal');
    const smokeEs = headingIndex(esHtml, 'h2', 'Modo Pausa de Cigarro');
    const pokerEs = headingIndex(esHtml, 'h2', 'Chin-Poquer');
    assert.ok(classicEs < minusEs && minusEs < chinEs && chinEs < killerEs && killerEs < smokeEs && smokeEs < pokerEs, 'ES /rules order: Clásico, Menos 10, Chinchón, Ronda Mortal, Pausa de Cigarro, Chin-Poquer');
    assert.match(esHtml, /reloj de 30 segundos/);
    assert.match(esHtml, /empieza cuando es tu turno/);
    assert.match(esHtml, /1 ronda\. Solo cierra un Chinchón de 7 cartas/);

    assert.match(enHtml, /More than one player can be eliminated in the same round/);
    assert.doesNotMatch(enHtml, /One player at a time/);
    assert.match(enHtml, /7-card continuous run of the same suit/);
    assert.match(enHtml, /7 cards of the same number/);
    assert.match(enHtml, /76 points or more/);
    assert.match(enHtml, /51 points or more/);
    assert.match(enHtml, /−50 points or lower/);

    assert.match(esHtml, /Más de un jugador puede quedar fuera en la misma ronda/);
    assert.doesNotMatch(esHtml, /un jugador a la vez/);
    assert.match(esHtml, /escalera continua de 7 cartas del mismo palo/);
    assert.match(esHtml, /7 cartas del mismo número/);
    assert.match(esHtml, /76 puntos o más/);
    assert.match(esHtml, /51 puntos o más/);
    assert.match(esHtml, /−50 puntos o menos/);

    assert.match(en.body, /Modo Chinchón/);
    assert.match(en.body, /Modo Menos 10/);
    assert.match(es.body, /Chinchón Mode/);
    assert.match(es.body, /Minus 10 Mode/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
