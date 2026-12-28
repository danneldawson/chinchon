'use strict';

// Crawlable bilingual /rules pages (Dec 28, 2026). Facts follow the live
// engine in src/melds.js, src/scoring.js, src/match.js, src/layoff.js,
// src/layoff-interactive.js and src/game-modes.js.

const CANONICAL_HOST = 'https://playchinchon.com';
const LAST_UPDATED = '2026-12-28';
const OG_IMAGE = `${CANONICAL_HOST}/og-image.jpg`;

const SUIT_SVG = {
  Oros: '<path fill-rule="evenodd" d="M4 50a46 46 0 1 0 92 0a46 46 0 1 0-92 0ZM16 50a34 34 0 1 0 68 0a34 34 0 1 0-68 0Z"/><path d="M50 22 57.78 42.22 78 50 57.78 57.78 50 78 42.22 57.78 22 50 42.22 42.22Z"/>',
  Copas: '<path d="M14 6H86V28L70 44H30L14 28Z"/><path d="M50 38 64.32 57 50 76 35.68 57Z"/><path d="M45 72H55L86 94H14Z"/>',
  Espadas: '<path d="M50 4 64 22V64H36V22Z"/><path d="M18 64h64v11H18Z"/><path d="M45 73h10v14H45Z"/><path d="M43 91a7 7 0 1 0 14 0a7 7 0 1 0-14 0Z"/>',
  Bastos: '<g transform="translate(50 50) rotate(38) scale(1.06) translate(-50 -50)"><path d="M32.38 9 50-4 67.62 9 69 21 61 85 59.76 91 50 104 40.24 91 39 85 31 21Z"/><path d="M17 40a11 11 0 1 0 22 0a11 11 0 1 0-22 0Z"/><path d="M61 64a11 11 0 1 0 22 0a11 11 0 1 0-22 0Z"/></g>',
};
const MARCA_RING = '<path fill-rule="evenodd" d="M106.8 274.2a269.4 269.4 0 1 0 538.8 0a269.4 269.4 0 1 0-538.8 0ZM193.6 251.6a216 216 0 1 0 432 0a216 216 0 1 0-432 0Z"/>';
const MARCA = `<svg class="marca-mark" viewBox="106.8 4.8 538.8 538.8" fill="currentColor" aria-hidden="true">${MARCA_RING}<circle cx="409.6" cy="251.4" r="164" fill="none" stroke="currentColor" stroke-width="19.8"/><rect x="443.1" y="163.7" width="46.6" height="46.6"/></svg>`;

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function isWild(rank, suit) {
  return Number(rank) === 1 && suit === 'Oros';
}

function cardLabel(rank, suit, lang) {
  if (lang === 'es') return `${rank} de ${suit}${isWild(rank, suit) ? ' (comodín)' : ''}`;
  return `${rank} of ${suit}${isWild(rank, suit) ? ' (wild)' : ''}`;
}

function cardHtml(rank, suit, lang) {
  const wild = isWild(rank, suit);
  const label = cardLabel(rank, suit, lang);
  const suitClass = String(suit).toLowerCase();
  if (wild) {
    return `<span class="rules-card oros wild" role="img" aria-label="${esc(label)}"><span class="marca">${MARCA}</span><span class="horizon" aria-hidden="true"></span></span>`;
  }
  const emblem = SUIT_SVG[suit]
    ? `<svg viewBox="0 0 100 100" class="emblem" fill="currentColor" aria-hidden="true">${SUIT_SVG[suit]}</svg>`
    : '';
  return `<span class="rules-card ${suitClass}" role="img" aria-label="${esc(label)}"><span class="rank">${esc(rank)}</span><span class="emblem-wrap">${emblem}</span></span>`;
}

function handHtml(cards, lang) {
  return `<div class="rules-hand">${cards.map(([rank, suit]) => cardHtml(rank, suit, lang)).join('')}</div>`;
}

function figureHtml({ id, caption, cards, extra, lang }) {
  return `<figure class="rules-figure" id="${esc(id)}">
      ${handHtml(cards, lang)}
      ${extra || ''}
      <figcaption>${caption}</figcaption>
    </figure>`;
}

const FAQ = {
  en: [
    {
      q: 'What is a Chinchón in Play Chinchón?',
      a: 'A Chinchón is all 7 kept cards in one meld: a 7-card same-suit run or 7 of a kind. In Classic Mode it wins the match at once. It is not a 4+3 clean close for −10.',
    },
    {
      q: 'How many cards and players does Play Chinchón use?',
      a: 'Play Chinchón uses an 80-card double Spanish deck and 2 to 7 players. Each player is dealt 7 cards, and the deck includes two wild 1 of Oros cards.',
    },
    {
      q: 'Can a set contain identical cards?',
      a: 'Yes. A set is three or more cards of the same rank, and it may contain duplicate suits and identical cards, such as two 3s of Oros and a 3 of Copas.',
    },
    {
      q: 'What happens when the stock runs out?',
      a: 'The discard pile is reshuffled into a new stock in about 2 seconds. The last discarded card stays face up, and play continues.',
    },
    {
      q: 'How do lay-offs work after a close?',
      a: 'After a leftover close, opponents may peg cards onto open melds. A clean −10 close locks the closer’s melds. There is 1 pass with 2 active players and 2 passes with 3 or more.',
    },
    {
      q: 'Can I play Chinchón without an account?',
      a: 'Yes. Guests can play without signing in. See the Play Chinchón FAQ for account questions.',
    },
  ],
  es: [
    {
      q: '¿Qué es un Chinchón en Play Chinchón?',
      a: 'Un Chinchón son las 7 cartas guardadas en una sola combinación: una escalera de 7 del mismo palo o 7 del mismo número. En Modo Clásico gana la partida al momento. No es un cierre limpio 4+3 de −10.',
    },
    {
      q: '¿Cuántas cartas y jugadores usa Play Chinchón?',
      a: 'Play Chinchón usa una doble baraja española de 80 cartas y de 2 a 7 jugadores. Cada jugador recibe 7 cartas, y hay dos 1 de Oros comodín.',
    },
    {
      q: '¿Puede un grupo tener cartas idénticas?',
      a: 'Sí. Un grupo son tres o más cartas del mismo número, y puede tener palos repetidos y cartas idénticas, como dos 3 de Oros y un 3 de Copas.',
    },
    {
      q: '¿Qué pasa cuando se acaba el mazo?',
      a: 'El descarte se rebaraja en un mazo nuevo en unos 2 segundos. La última carta descartada se queda boca arriba y el juego sigue.',
    },
    {
      q: '¿Cómo se pegan cartas después de un cierre?',
      a: 'Tras un cierre con carta sobrante, los rivales pueden pegar cartas en combinaciones abiertas. Un cierre limpio de −10 bloquea las combinaciones de quien cierra. Hay 1 pase con 2 jugadores activos y 2 pases con 3 o más.',
    },
    {
      q: '¿Puedo jugar al Chinchón sin cuenta?',
      a: 'Sí. Los invitados pueden jugar sin entrar. Mira las preguntas frecuentes de Play Chinchón para las cuentas.',
    },
  ],
};

function faqHtml(lang) {
  const items = FAQ[lang].map((item) => `<h3>${esc(item.q)}</h3><p>${esc(item.a)}</p>`).join('\n      ');
  return items;
}

function tableHtml(headers, rows) {
  const head = headers.map((h) => `<th scope="col">${h}</th>`).join('');
  const body = rows.map((row) => `<tr>${row.map((cell, i) => (i === 0 ? `<th scope="row">${cell}</th>` : `<td>${cell}</td>`)).join('')}</tr>`).join('\n        ');
  return `<div class="rules-table-wrap"><table class="rules-table"><thead><tr>${head}</tr></thead><tbody>
        ${body}
      </tbody></table></div>`;
}

function ctaHtml(lang) {
  const es = lang === 'es';
  const playHref = es ? '/es/?tutorial=0' : '/?tutorial=0';
  const tutHref = es ? '/es/?tutorial=1' : '/?tutorial=1';
  const play = es ? 'Juega al Chinchón ahora' : 'Play Chinchón now';
  const tut = es ? 'Empieza el tutorial de Chinchón' : 'Start the Chinchón tutorial';
  const home = es ? '/es/' : '/';
  return `<p class="rules-cta"><a class="rules-cta-play" href="${home}">${play}</a> · <a class="rules-cta-tutorial" href="${tutHref}">${tut}</a></p>`;
}

function copy(lang) {
  const es = lang === 'es';
  return es ? COPY_ES : COPY_EN;
}

const COPY_EN = {
  title: 'Chinchón Rules: How to Play, Close and Score',
  description: 'Learn how to play Chinchón with an 80-card Spanish deck: runs, sets, closing, scoring and every game mode. Then play in your browser.',
  h1: 'How to Play Chinchón',
  locale: 'en_GB',
  home: '/',
  otherHref: '/rules?lang=es',
  otherLabel: 'Español',
  selfLabel: 'English',
  updatedLabel: 'Last updated',
  tocLabel: 'Contents',
  play: 'Play Chinchón now',
  tutorial: 'Start the Chinchón tutorial',
  faqHeading: 'Chinchón rules FAQ',
  playHeading: 'Play Chinchón online',
};

const COPY_ES = {
  title: 'Reglas del Chinchón: cómo jugar, cerrar y puntuar',
  description: 'Aprende a jugar al Chinchón con 80 cartas de la baraja española: escaleras, grupos, cierre y puntuación. Después, juega en tu navegador.',
  h1: 'Cómo Jugar al Chinchón',
  locale: 'es_ES',
  home: '/es/',
  otherHref: '/rules',
  otherLabel: 'English',
  selfLabel: 'Español',
  updatedLabel: 'Última actualización',
  tocLabel: 'Contenido',
  play: 'Juega al Chinchón ahora',
  tutorial: 'Empieza el tutorial de Chinchón',
  faqHeading: 'Preguntas frecuentes sobre las reglas del Chinchón',
  playHeading: 'Juega al Chinchón online',
};

function bodyEn() {
  return `
    <h1>${esc(COPY_EN.h1)}</h1>
    <p class="rules-lead">How do you play Chinchón? Play Chinchón is a Spanish rummy-style card game for 2–7 players with an 80-card double Spanish deck. Each player holds seven cards, draws and discards to build runs and sets, then closes. In Classic Mode you win as the last player remaining under 101, or at once with Chinchón.</p>
    ${ctaHtml('en')}
    <nav class="rules-toc" aria-label="${esc(COPY_EN.tocLabel)}">
      <p class="rules-toc-title">${esc(COPY_EN.tocLabel)}</p>
      <ol>
        <li><a href="#deck">The 80-card double Spanish deck and setup</a></li>
        <li><a href="#turn">How a turn works and stock reshuffling</a></li>
        <li><a href="#melds">Runs, sets and wild cards</a></li>
        <li><a href="#closing">Closing and lay-offs</a></li>
        <li><a href="#scoring">Scoring and winning Classic Mode</a></li>
        <li><a href="#modes">Game modes comparison</a></li>
        <li><a href="#faq">Chinchón rules FAQ</a></li>
        <li><a href="#play">Play Chinchón online</a></li>
      </ol>
    </nav>

    <section id="deck">
      <h2>The 80-card double Spanish deck and setup</h2>
      <p>Classic Mode is the main game. Play Chinchón shuffles two 40-card Spanish decks into one 80-card stock. The suits are Oros (coins), Copas (cups), Espadas (swords) and Bastos (clubs). Each suit has ranks 1–7 and 10–12, with no 8s or 9s. Every card exists twice.</p>
      <p>The two 1 of Oros cards are wild. A wild may stand in for any card, or be played as a natural 1 of Oros. Each meld may use at most one substitute wild. Both wilds may sit in one hand if they are in separate melds. A 1 of Oros used as the natural 1 in an Oros run does not count as that substitute.</p>
      <p>A match is for 2 to 7 players. Each active player is dealt 7 cards, and one card starts the face-up discard pile. Melds stay hidden until someone closes. The player to the dealer’s left starts.</p>
      <p>How does Play Chinchón’s 80-card version differ from traditional 40-card Chinchón? Play Chinchón combines two 40-card Spanish decks into one 80-card deck, with duplicate cards, identical-card sets, two wild 1 of Oros cards, 2–7 players and several modes. Traditional tables vary, so those house rules are local.</p>
    </section>

    <section id="turn">
      <h2>How a turn works and stock reshuffling</h2>
      <ol>
        <li>Draw one card from the stock or the face-up discard pile. You now hold eight cards.</li>
        <li>Build runs and sets in your hand. Melds stay hidden during ordinary turns.</li>
        <li>Discard one card, or close if the 7 cards you keep form a legal close.</li>
        <li>When the stock runs out, the discard pile reshuffles into a new stock in about 2 seconds. The last discarded card stays face up. An empty stock never scores the round.</li>
      </ol>
      <p>You may throw back a card you just took from the discard pile. Closing is judged on the 7 cards you keep.</p>
    </section>

    <section id="melds">
      <h2>Runs, sets and wild cards</h2>
      <p>A meld is a run or a set of three or more cards. A run is three or more cards of the same suit in order. Because 8 and 9 are missing, 6–7–10 is a valid run. A run may wrap from 12 to 1, so 11–12–1 is valid, but 12–1–2 is not. A run cannot repeat a rank.</p>
      <p>A set is three or more cards of the same rank. Suits may repeat, and identical cards are allowed, such as two 3s of Oros plus a 3 of Copas. The wild 1 of Oros can complete a run or a set. Only one substitute wild is allowed in each meld.</p>
      ${figureHtml({
        id: 'hand-1',
        lang: 'en',
        cards: [[6, 'Copas'], [7, 'Copas'], [10, 'Copas']],
        extra: `<p class="rules-note">Wrap example: 11–12–1 of the same suit is also a run, and the 1 ends it.</p>${handHtml([[11, 'Espadas'], [12, 'Espadas'], [1, 'Espadas']], 'en')}`,
        caption: 'Illustrated hand 1. 6–7–10 of Copas across the missing 8 and 9, plus a small 11–12–1 wrap.',
      })}
      ${figureHtml({
        id: 'hand-2',
        lang: 'en',
        cards: [[3, 'Oros'], [3, 'Oros'], [3, 'Copas']],
        caption: 'Illustrated hand 2. A valid set: two 3s of Oros and a 3 of Copas.',
      })}
      ${figureHtml({
        id: 'hand-3',
        lang: 'en',
        cards: [[4, 'Copas'], [1, 'Oros'], [6, 'Copas']],
        caption: 'Illustrated hand 3. The wild 1 of Oros stands in for the 5 of Copas. One wild per meld.',
      })}
    </section>

    <section id="closing">
      <h2>Closing and lay-offs</h2>
      <p>You close on your discard turn. In Classic Mode a clean close uses all 7 kept cards in melds, usually 4+3, and scores −10. A leftover close uses two 3-card melds, or one 6-card meld, plus one leftover worth 5 or less. A Chinchón puts all 7 cards in one meld and wins the Classic match at once. A leftover of 6 or more, or two leftovers, cannot close. A false close exposes that hand and play continues.</p>
      <p>A player on 100 points is still in and may use any legal close, including a leftover close. If that leftover takes the total to 101 or more, the player is eliminated. Exactly 100 survives.</p>
      ${figureHtml({
        id: 'hand-4',
        lang: 'en',
        cards: [[3, 'Espadas'], [4, 'Espadas'], [5, 'Espadas'], [7, 'Copas'], [7, 'Espadas'], [7, 'Bastos'], [2, 'Copas']],
        extra: `<p class="rules-note">After the close, an opponent can lay off the 6 of Espadas onto the 3–4–5 run.</p>${handHtml([[6, 'Espadas']], 'en')}`,
        caption: 'Illustrated hand 4. Normal close: 3–4–5 of Espadas, three 7s, leftover 2 of Copas for +2. The 6 of Espadas can be laid off.',
      })}
      ${figureHtml({
        id: 'hand-5',
        lang: 'en',
        cards: [[2, 'Oros'], [3, 'Oros'], [4, 'Oros'], [5, 'Oros'], [3, 'Copas'], [3, 'Espadas'], [3, 'Bastos']],
        caption: 'Illustrated hand 5. Clean close: 2–3–4–5 of Oros plus three 3s, scoring −10, with the closer’s melds locked.',
      })}
      ${figureHtml({
        id: 'hand-6',
        lang: 'en',
        cards: [[2, 'Espadas'], [3, 'Espadas'], [4, 'Espadas'], [5, 'Espadas'], [6, 'Espadas'], [7, 'Espadas'], [10, 'Espadas']],
        caption: 'Illustrated hand 6. Natural Chinchón run: 2–3–4–5–6–7–10 of Espadas, an instant Classic match win.',
      })}
      ${figureHtml({
        id: 'hand-7',
        lang: 'en',
        cards: [[7, 'Oros'], [7, 'Oros'], [7, 'Copas'], [7, 'Copas'], [7, 'Espadas'], [7, 'Espadas'], [7, 'Bastos']],
        extra: `<p class="rules-note">Seven 1s can also be a Chinchón, using one wild 1 of Oros because only six natural 1s exist.</p>${handHtml([[1, 'Copas'], [1, 'Copas'], [1, 'Espadas'], [1, 'Espadas'], [1, 'Bastos'], [1, 'Bastos'], [1, 'Oros']], 'en')}`,
        caption: 'Illustrated hand 7. Natural Chinchón set of seven 7s, an instant Classic match win.',
      })}
      <h3>Classic lay-offs</h3>
      <p>Lay-offs happen only after a valid close. The closer’s melds go face up first. Then each opponent lays their own melds and may peg leftovers onto any open meld. A leftover close leaves those melds open; a clean −10 close locks them. With 2 active players there is 1 lay-off pass; with 3 or more there are 2 passes. Minus 10 locks every close. Chinchón Mode has no lay-offs onto other melds. One Killer Round ends on the Chinchón. Smoking Break follows Classic. The Red Table follows its chosen mode.</p>
    </section>

    <section id="scoring">
      <h2>Scoring and winning Classic Mode</h2>
      <p>What is a Chinchón and how do you win? In Play Chinchón a Chinchón is a 7-card same-suit run or 7 of a kind in one meld. In Classic Mode it wins the match immediately. Otherwise the last player under 101 wins. A Chinchón is not a 4+3 clean close for −10. One substitute wild may sit inside a Chinchón.</p>
      <p>Leftover cards are added after each round. Melds and a leftover 1 of Oros score 0. Totals never fall below −50. More than one player can be eliminated in the same round. If everyone goes out together, the lowest total wins.</p>
      ${tableHtml(
        ['Classic scoring', 'Value'],
        [
          ['Leftover 1–7, except the 1 of Oros', 'Face value'],
          ['Leftover 10, 11 and 12', '10 each'],
          ['Leftover 1 of Oros', '0'],
          ['Cards in melds', '0'],
          ['Close with leftover ≤ 5', 'Leftover value, e.g. a 2 scores +2'],
          ['Clean close', '−10'],
          ['Chinchón', 'Wins the match immediately'],
          ['Score of 100', 'Still in; any legal close; 101+ is out'],
          ['Score of 101 or more', 'Eliminated'],
        ]
      )}
      <p>Illustrated hand 4 scores +2 unless the leftover 2 is laid off. Hand 5 scores −10. Hands 6 and 7 win the Classic match at once.</p>
      ${ctaHtml('en')}
    </section>

    <section id="modes">
      <h2>Game modes comparison</h2>
      <p>Classic Mode is free. Minus 10 Mode and Chinchón Mode need Extra Game Modes for the host. One Killer Round and Smoking Break need the Premier Pass to host. Anyone can join by invite or Quick Play.</p>
      ${tableHtml(
        ['', 'Classic Mode', 'Minus 10 Mode', 'Chinchón Mode', 'One Killer Round', 'Smoking Break'],
        [
          ['Deck', '80 cards', '80 cards', '80 cards', '80 cards', '80 cards'],
          ['Players', '2–7', '2–7', '2–7', '2–7', '2–7'],
          ['Legal closes', 'Clean, leftover ≤ 5, or Chinchón', 'Clean only, including a 7-card meld', 'Chinchón only', 'Chinchón only', 'Same as Classic'],
          ['Chinchón result', 'Wins the match', 'Scores −10', 'Scores 0; play continues', 'Wins; 250 XP', 'Wins the match'],
          ['Lay-offs', '1 pass with 2 players; 2 with 3+', 'Same as Classic; −10 melds locked', 'None onto other melds', 'None', 'Same as Classic'],
          ['Elimination score', '101+', '51+', '76+', 'One round', '51+'],
          ['Match win', 'Last standing or Chinchón', '−50 or last standing', 'Last standing; sudden death on a tie', 'First Chinchón', 'Last standing or Chinchón'],
          ['Timer', 'None', 'None', 'None', 'None', '30 seconds per turn'],
          ['Access', 'Free', 'Extra Game Modes to host', 'Extra Game Modes to host', 'Premier Pass to host', 'Premier Pass to host'],
        ]
      )}
      <h3 id="minus-10">Minus 10 Mode</h3>
      <p>Minus 10 Mode uses the Classic deck and melds. Only a clean close is legal: all 7 kept cards melded. A 4+3 close and a 7-card meld both score −10. A 7-card meld does not win the match. Players are out at 51 points or more; −50 points or lower wins at once.</p>
      <h3 id="chinchon-mode">Chinchón Mode</h3>
      <p>Only a 7-card Chinchón closes. It scores 0 and play continues. There are no lay-offs onto other melds. Players are out at 76 points or more. If the last two players go out together on the same total, they play one sudden-death round.</p>
      <h3 id="one-killer-round">One Killer Round</h3>
      <p>One round, 2–7 players, the same 80-card deck. Only a 7-card Chinchón closes and wins. Stock reshuffles continue until someone closes. The winner takes 250 XP; everyone else takes 0.</p>
      <h3 id="smoking-break">Smoking Break</h3>
      <p>Classic rules, out at 51, with a 30-second clock that starts when it becomes your turn. Timeout auto-plays. “3 minutes” is a pace estimate, not a hard match cap.</p>
      <h3 id="red-table">The Red Table</h3>
      <p>The Red Table is a Premier Pass table. It randomly chooses Classic Mode, Minus 10 Mode or Chinchón Mode, plus deck, card back and seats. Elimination is rolled from 45 to 126. Winning pays 500–1,500 XP.</p>
    </section>

    <section id="faq">
      <h2>${esc(COPY_EN.faqHeading)}</h2>
      ${faqHtml('en')}
    </section>

    <section id="play">
      <h2>${esc(COPY_EN.playHeading)}</h2>
      <p>Play in the browser, or start the guided tutorial. Guests can play without an account.</p>
      ${ctaHtml('en')}
      <p class="rules-updated">${esc(COPY_EN.updatedLabel)}: <time datetime="${LAST_UPDATED}">${LAST_UPDATED}</time></p>
      <p class="rules-more"><a href="/rules?lang=es">Español</a> · <a href="/faq">Play Chinchón FAQ</a> · <a href="/terms">Terms</a></p>
    </section>`;
}

function bodyEs() {
  return `
    <h1>${esc(COPY_ES.h1)}</h1>
    <p class="rules-lead">¿Cómo se juega al Chinchón? Play Chinchón es un juego de cartas español, primo del rummy, para 2 a 7 jugadores con una doble baraja española de 80 cartas. Cada jugador tiene siete cartas, roba y descarta para armar escaleras y grupos, y luego cierra. En Modo Clásico ganas si eres el último por debajo de 101, o al momento con un Chinchón.</p>
    ${ctaHtml('es')}
    <nav class="rules-toc" aria-label="${esc(COPY_ES.tocLabel)}">
      <p class="rules-toc-title">${esc(COPY_ES.tocLabel)}</p>
      <ol>
        <li><a href="#deck">La doble baraja española de 80 cartas y la preparación</a></li>
        <li><a href="#turn">Cómo funciona un turno y el rebaraje del mazo</a></li>
        <li><a href="#melds">Escaleras, grupos y comodines</a></li>
        <li><a href="#closing">Cerrar y pegar cartas</a></li>
        <li><a href="#scoring">Puntuación y cómo ganar en Modo Clásico</a></li>
        <li><a href="#modes">Comparación de modos de juego</a></li>
        <li><a href="#faq">Preguntas frecuentes sobre las reglas del Chinchón</a></li>
        <li><a href="#play">Juega al Chinchón online</a></li>
      </ol>
    </nav>

    <section id="deck">
      <h2>La doble baraja española de 80 cartas y la preparación</h2>
      <p>El Modo Clásico es el juego principal. Play Chinchón mezcla dos barajas españolas de 40 cartas en un mazo de 80. Los palos son Oros, Copas, Espadas y Bastos. Cada palo tiene los números 1–7 y 10–12, sin 8 ni 9. Cada carta existe dos veces.</p>
      <p>Los dos 1 de Oros son comodín. Un comodín puede ocupar el lugar de cualquier carta, o jugarse como un 1 de Oros natural. En cada combinación cabe como máximo un comodín de sustitución. Los dos comodines pueden ir en la misma mano si están en combinaciones distintas. Un 1 de Oros usado como el 1 natural de una escalera de Oros no cuenta como esa sustitución.</p>
      <p>La partida es de 2 a 7 jugadores. Cada jugador activo recibe 7 cartas y una carta abre el descarte. Las combinaciones siguen ocultas hasta que alguien cierra. Empieza el jugador a la izquierda del repartidor.</p>
      <p>¿En qué se diferencia la versión de 80 cartas de Play Chinchón del Chinchón tradicional de 40 cartas? Play Chinchón junta dos barajas españolas de 40 en una de 80, con cartas duplicadas, grupos de cartas idénticas, dos 1 de Oros comodín, 2 a 7 jugadores y varios modos. Las mesas tradicionales cambian, así que esas reglas de casa son locales.</p>
    </section>

    <section id="turn">
      <h2>Cómo funciona un turno y el rebaraje del mazo</h2>
      <ol>
        <li>Roba una carta del mazo o del descarte boca arriba. Ahora tienes ocho cartas.</li>
        <li>Arma escaleras y grupos en la mano. Las combinaciones siguen ocultas en los turnos normales.</li>
        <li>Descarta una carta, o cierra si las 7 cartas que guardas forman un cierre legal.</li>
        <li>Cuando se acaba el mazo, el descarte se rebaraja en un mazo nuevo en unos 2 segundos. La última carta descartada se queda boca arriba. Un mazo vacío nunca puntúa la ronda.</li>
      </ol>
      <p>Puedes volver a tirar una carta que acabas de tomar del descarte. El cierre se juzga con las 7 cartas que guardas.</p>
    </section>

    <section id="melds">
      <h2>Escaleras, grupos y comodines</h2>
      <p>Una combinación es una escalera o un grupo de tres o más cartas. Una escalera son tres o más cartas del mismo palo en orden. Como faltan el 8 y el 9, 6–7–10 es una escalera válida. Una escalera puede pasar del 12 al 1, así que 11–12–1 vale, pero 12–1–2 no. Una escalera no puede repetir un número.</p>
      <p>Un grupo son tres o más cartas del mismo número. Los palos pueden repetirse y se permiten cartas idénticas, como dos 3 de Oros más un 3 de Copas. El 1 de Oros comodín puede completar una escalera o un grupo. Solo cabe un comodín de sustitución en cada combinación.</p>
      ${figureHtml({
        id: 'hand-1',
        lang: 'es',
        cards: [[6, 'Copas'], [7, 'Copas'], [10, 'Copas']],
        extra: `<p class="rules-note">Ejemplo de vuelta: 11–12–1 del mismo palo también es escalera, y el 1 la cierra.</p>${handHtml([[11, 'Espadas'], [12, 'Espadas'], [1, 'Espadas']], 'es')}`,
        caption: 'Mano ilustrada 1. Escalera 6–7–10 de Copas sin el 8 ni el 9, y una vuelta pequeña 11–12–1.',
      })}
      ${figureHtml({
        id: 'hand-2',
        lang: 'es',
        cards: [[3, 'Oros'], [3, 'Oros'], [3, 'Copas']],
        caption: 'Mano ilustrada 2. Grupo válido: dos 3 de Oros y un 3 de Copas.',
      })}
      ${figureHtml({
        id: 'hand-3',
        lang: 'es',
        cards: [[4, 'Copas'], [1, 'Oros'], [6, 'Copas']],
        caption: 'Mano ilustrada 3. El 1 de Oros comodín ocupa el lugar del 5 de Copas. Un comodín por combinación.',
      })}
    </section>

    <section id="closing">
      <h2>Cerrar y pegar cartas</h2>
      <p>Cierras en tu turno de descarte. En Modo Clásico un cierre limpio usa las 7 cartas guardadas en combinaciones, normalmente 4+3, y suma −10. Un cierre con carta sobrante usa dos combinaciones de 3, o una de 6, más una carta sobrante de 5 o menos. Un Chinchón pone las 7 cartas en una sola combinación y gana la partida clásica al momento. Una carta sobrante de 6 o más, o dos cartas sobrantes, no puede cerrar. Un cierre falso muestra esa mano y el juego sigue.</p>
      <p>Un jugador con 100 puntos sigue dentro y puede usar cualquier cierre legal, incluido uno con carta sobrante. Si esa carta lleva el total a 101 o más, queda eliminado. Con 100 justos se sigue.</p>
      ${figureHtml({
        id: 'hand-4',
        lang: 'es',
        cards: [[3, 'Espadas'], [4, 'Espadas'], [5, 'Espadas'], [7, 'Copas'], [7, 'Espadas'], [7, 'Bastos'], [2, 'Copas']],
        extra: `<p class="rules-note">Después del cierre, un rival puede pegar el 6 de Espadas en la escalera 3–4–5.</p>${handHtml([[6, 'Espadas']], 'es')}`,
        caption: 'Mano ilustrada 4. Cierre normal: 3–4–5 de Espadas, tres 7 y un 2 de Copas sobrante de +2. Se puede pegar el 6 de Espadas.',
      })}
      ${figureHtml({
        id: 'hand-5',
        lang: 'es',
        cards: [[2, 'Oros'], [3, 'Oros'], [4, 'Oros'], [5, 'Oros'], [3, 'Copas'], [3, 'Espadas'], [3, 'Bastos']],
        caption: 'Mano ilustrada 5. Cierre limpio: 2–3–4–5 de Oros más tres 3, que suma −10, con las combinaciones bloqueadas.',
      })}
      ${figureHtml({
        id: 'hand-6',
        lang: 'es',
        cards: [[2, 'Espadas'], [3, 'Espadas'], [4, 'Espadas'], [5, 'Espadas'], [6, 'Espadas'], [7, 'Espadas'], [10, 'Espadas']],
        caption: 'Mano ilustrada 6. Chinchón natural: 2–3–4–5–6–7–10 de Espadas, victoria clásica al momento.',
      })}
      ${figureHtml({
        id: 'hand-7',
        lang: 'es',
        cards: [[7, 'Oros'], [7, 'Oros'], [7, 'Copas'], [7, 'Copas'], [7, 'Espadas'], [7, 'Espadas'], [7, 'Bastos']],
        extra: `<p class="rules-note">Siete 1 también pueden ser Chinchón, con un 1 de Oros comodín porque solo hay seis 1 naturales.</p>${handHtml([[1, 'Copas'], [1, 'Copas'], [1, 'Espadas'], [1, 'Espadas'], [1, 'Bastos'], [1, 'Bastos'], [1, 'Oros']], 'es')}`,
        caption: 'Mano ilustrada 7. Chinchón natural de siete 7, victoria clásica al momento.',
      })}
      <h3>Cómo pegar cartas en Modo Clásico</h3>
      <p>Pegar cartas solo ocurre después de un cierre válido. Primero quedan boca arriba las combinaciones de quien cierra. Luego cada rival baja las suyas y puede pegar cartas sobrantes en cualquier combinación abierta. Un cierre con carta sobrante deja esas combinaciones abiertas; un cierre limpio de −10 las bloquea. Con 2 jugadores activos hay 1 pase; con 3 o más hay 2 pases. El Modo Menos 10 bloquea cada cierre. En Modo Chinchón no se pegan cartas en otras combinaciones. El Modo Ronda Mortal termina con el Chinchón. El Modo Pausa de Cigarro sigue al Clásico. La Mesa Roja sigue el modo elegido.</p>
    </section>

    <section id="scoring">
      <h2>Puntuación y cómo ganar en Modo Clásico</h2>
      <p>¿Qué es un Chinchón y cómo se gana? En Play Chinchón un Chinchón es una escalera de 7 cartas del mismo palo o 7 cartas del mismo número en una sola combinación. En Modo Clásico gana la partida al momento. Si no, gana el último por debajo de 101. Un Chinchón no es un cierre limpio 4+3 de −10. Un comodín de sustitución puede ir dentro de un Chinchón.</p>
      <p>Las cartas sobrantes se suman después de cada ronda. Las combinaciones y un 1 de Oros sobrante valen 0. El total nunca baja de −50. Más de un jugador puede quedar fuera en la misma ronda. Si todos caen a la vez, gana el total más bajo.</p>
      ${tableHtml(
        ['Puntuación clásica', 'Valor'],
        [
          ['Sobrante 1–7, salvo el 1 de Oros', 'Su número'],
          ['10, 11 y 12 sobrantes', '10 cada una'],
          ['1 de Oros sobrante', '0'],
          ['Cartas en combinaciones', '0'],
          ['Cierre con sobrante ≤ 5', 'Valor del sobrante; un 2 suma +2'],
          ['Cierre limpio', '−10'],
          ['Chinchón', 'Gana la partida al momento'],
          ['Puntuación de 100', 'Sigues dentro; cualquier cierre legal; 101+ fuera'],
          ['Puntuación de 101 o más', 'Eliminado'],
        ]
      )}
      <p>La mano ilustrada 4 suma +2 salvo que se pegue el 2 sobrante. La mano 5 suma −10. Las manos 6 y 7 ganan la partida clásica al momento.</p>
      ${ctaHtml('es')}
    </section>

    <section id="modes">
      <h2>Comparación de modos de juego</h2>
      <p>El Modo Clásico es gratis. El Modo Menos 10 y el Modo Chinchón piden Modos de Juego para quien organiza. El Modo Ronda Mortal y el Modo Pausa de Cigarro piden el Pase Premier para organizar. Cualquiera puede unirse por invitación o Partida rápida.</p>
      ${tableHtml(
        ['', 'Modo Clásico', 'Modo Menos 10', 'Modo Chinchón', 'Modo Ronda Mortal', 'Modo Pausa de Cigarro'],
        [
          ['Baraja', '80 cartas', '80 cartas', '80 cartas', '80 cartas', '80 cartas'],
          ['Jugadores', '2–7', '2–7', '2–7', '2–7', '2–7'],
          ['Cierres legales', 'Limpio, sobrante ≤ 5, o Chinchón', 'Solo limpio, incluida una combinación de 7', 'Solo Chinchón', 'Solo Chinchón', 'Igual que Clásico'],
          ['Resultado de un Chinchón', 'Gana la partida', 'Suma −10', 'Suma 0; el juego sigue', 'Gana; 250 XP', 'Gana la partida'],
          ['Pegar cartas', '1 pase con 2 jugadores; 2 con 3+', 'Igual que Clásico; el −10 queda bloqueado', 'No en otras combinaciones', 'No hay', 'Igual que Clásico'],
          ['Eliminación', '101+', '51+', '76+', 'Una ronda', '51+'],
          ['Victoria', 'Último en pie o Chinchón', '−50 o último en pie', 'Último en pie; muerte súbita si empatan', 'El primer Chinchón', 'Último en pie o Chinchón'],
          ['Reloj', 'Ninguno', 'Ninguno', 'Ninguno', 'Ninguno', '30 segundos por turno'],
          ['Acceso', 'Gratis', 'Modos de Juego para organizar', 'Modos de Juego para organizar', 'Pase Premier para organizar', 'Pase Premier para organizar'],
        ]
      )}
      <h3 id="minus-10">Modo Menos 10</h3>
      <p>El Modo Menos 10 usa la baraja y las combinaciones del Clásico. Solo vale un cierre limpio: las 7 cartas combinadas. Un cierre 4+3 y una combinación de 7 suman −10. Una combinación de 7 no gana la partida. Quedas fuera con 51 puntos o más; −50 puntos o menos gana al momento.</p>
      <h3 id="chinchon-mode">Modo Chinchón</h3>
      <p>Solo cierra un Chinchón de 7 cartas. Suma 0 y el juego sigue. No se pegan cartas en otras combinaciones. Quedas fuera con 76 puntos o más. Si los dos últimos caen juntos con el mismo total, juegan una ronda de muerte súbita.</p>
      <h3 id="one-killer-round">Modo Ronda Mortal</h3>
      <p>Una ronda, de 2 a 7 jugadores, la misma baraja de 80 cartas. Solo cierra y gana un Chinchón de 7 cartas. Los rebarajes siguen hasta que alguien cierra. Quien gana se lleva 250 XP; el resto, 0.</p>
      <h3 id="smoking-break">Modo Pausa de Cigarro</h3>
      <p>Reglas clásicas, fuera a 51, con un reloj de 30 segundos que empieza cuando te toca. Si se acaba el tiempo, el juego actúa solo. “3 minutos” es un cálculo de ritmo, no un límite duro.</p>
      <h3 id="red-table">La Mesa Roja</h3>
      <p>La Mesa Roja es una mesa de Pase Premier. Elige al azar Modo Clásico, Modo Menos 10 o Modo Chinchón, además de baraja, reverso y asientos. La eliminación se sortea entre 45 y 126. Ganar da 500–1.500 XP.</p>
    </section>

    <section id="faq">
      <h2>${esc(COPY_ES.faqHeading)}</h2>
      ${faqHtml('es')}
    </section>

    <section id="play">
      <h2>${esc(COPY_ES.playHeading)}</h2>
      <p>Juega en el navegador, o empieza el tutorial guiado. Los invitados pueden jugar sin cuenta.</p>
      ${ctaHtml('es')}
      <p class="rules-updated">${esc(COPY_ES.updatedLabel)}: <time datetime="${LAST_UPDATED}">${LAST_UPDATED}</time></p>
      <p class="rules-more"><a href="/rules">English</a> · <a href="/faq?lang=es">Preguntas frecuentes de Play Chinchón</a> · <a href="/terms?lang=es">Términos</a></p>
    </section>`;
}

function jsonLd(lang) {
  const c = copy(lang);
  const url = lang === 'es' ? `${CANONICAL_HOST}/rules?lang=es` : `${CANONICAL_HOST}/rules`;
  const faq = FAQ[lang].map((item) => ({
    '@type': 'Question',
    name: item.q,
    acceptedAnswer: { '@type': 'Answer', text: item.a },
  }));
  const graph = [
    {
      '@type': 'Article',
      headline: c.h1,
      name: c.title,
      description: c.description,
      inLanguage: lang,
      dateModified: LAST_UPDATED,
      datePublished: LAST_UPDATED,
      mainEntityOfPage: url,
      url,
      image: OG_IMAGE,
      author: { '@type': 'Organization', name: 'Play Chinchón', url: CANONICAL_HOST + '/' },
      publisher: { '@type': 'Organization', name: 'Play Chinchón', url: CANONICAL_HOST + '/' },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Play Chinchón', item: CANONICAL_HOST + (lang === 'es' ? '/es/' : '/') },
        { '@type': 'ListItem', position: 2, name: lang === 'es' ? 'Reglas' : 'Rules', item: url },
      ],
    },
    {
      '@type': 'FAQPage',
      mainEntity: faq,
    },
  ];
  return `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })}</script>`;
}

function footerHtml(lang) {
  const es = lang === 'es';
  const home = es ? '/es/' : '/';
  const q = es ? '?lang=es' : '';
  const items = es
    ? [['/rules' + q, 'Reglas'], ['/faq' + q, 'Preguntas frecuentes'], ['/terms' + q, 'Términos'], ['/privacy' + q, 'Privacidad'], ['/refunds' + q, 'Reembolsos'], ['/cookies' + q, 'Cookies']]
    : [['/rules', 'Rules'], ['/faq', 'FAQ'], ['/terms', 'Terms'], ['/privacy', 'Privacy'], ['/refunds', 'Refunds'], ['/cookies', 'Cookies']];
  const email = es ? 'soporte@playchinchon.com' : 'support@playchinchon.com';
  const links = items.map(([href, label]) => `<a href="${href}">${esc(label)}</a>`).join(' · ');
  return `<footer class="site-footer"><nav class="site-footer-nav" aria-label="Legal"><a href="${home}">Play Chinchón</a> · ${links}</nav><p class="site-footer-support"><a href="mailto:${email}">${email}</a></p></footer>`;
}

function renderRulesPage(lang) {
  const l = lang === 'es' ? 'es' : 'en';
  const c = copy(l);
  const canonical = l === 'es' ? `${CANONICAL_HOST}/rules?lang=es` : `${CANONICAL_HOST}/rules`;
  const body = l === 'es' ? bodyEs() : bodyEn();
  return `<!DOCTYPE html>
<html lang="${l}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(c.title)}</title>
  <meta name="description" content="${esc(c.description)}" />
  <link rel="canonical" href="${canonical}" />
  <link rel="alternate" hreflang="en" href="${CANONICAL_HOST}/rules" />
  <link rel="alternate" hreflang="es" href="${CANONICAL_HOST}/rules?lang=es" />
  <link rel="alternate" hreflang="x-default" href="${CANONICAL_HOST}/rules" />
  <meta property="og:title" content="${esc(c.title)}" />
  <meta property="og:description" content="${esc(c.description)}" />
  <meta property="og:url" content="${canonical}" />
  <meta property="og:type" content="article" />
  <meta property="og:locale" content="${c.locale}" />
  <meta property="og:image" content="${OG_IMAGE}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(c.title)}" />
  <meta name="twitter:description" content="${esc(c.description)}" />
  <meta name="twitter:image" content="${OG_IMAGE}" />
  ${jsonLd(l)}
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="preload" href="/fonts/baloo2-400-latin.woff2" as="font" type="font/woff2" crossorigin />
  <link rel="preload" href="/fonts/baloo2-800-latin.woff2" as="font" type="font/woff2" crossorigin />
  <link rel="stylesheet" href="/legal.css" />
  <!-- Google tag (gtag.js) -->
  <script async src="https://www.googletagmanager.com/gtag/js?id=AW-18651385490"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
    gtag('config', 'AW-18651385490');
  </script>
</head>
<body>
  <main class="legal-page rules-page">
    <header class="legal-topbar">
      <a class="legal-home-link" href="${c.home}">← Play Chinchón</a>
      <nav class="legal-lang-toggle" aria-label="Language"><span class="legal-lang-active" aria-current="page">${esc(c.selfLabel)}</span> · <a href="${c.otherHref}">${esc(c.otherLabel)}</a></nav>
    </header>
    ${body}
    ${footerHtml(l)}
  </main>
</body>
</html>
`;
}

module.exports = {
  LAST_UPDATED,
  FAQ,
  renderRulesPage,
  COPY_EN,
  COPY_ES,
};
