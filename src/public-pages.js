'use strict';

// Crawlable public pages, robots.txt and sitemap.xml (Dec 20, 2026).
// Canonical host is https://playchinchon.com (non-www), matching og:url.

const CANONICAL_HOST = 'https://playchinchon.com';
const PAYMENT_PROCESSOR_NAME = 'Stripe';
const SUPPORT_EN = 'support@playchinchon.com';
const SUPPORT_ES = 'soporte@playchinchon.com';

const EN_TITLE = 'Play Chinchón Online — Spanish Card Game in Your Browser';
const ES_TITLE = 'Play Chinchón — Juego de Cartas Español Online';
const EN_DESC = 'Play Chinchón in your browser against bots or with friends. Start as a guest with no account, or learn the Spanish card game with a guided tutorial.';
const ES_DESC = 'Juega a Play Chinchón online: el juego de cartas español. Juega solo contra bots o con amigos en el lobby o en una sala privada.';

const gameModes = require('./game-modes');
const { renderRulesPage, LAST_UPDATED } = require('./rules-page');

const PUBLIC_PATHS = ['/', '/es/', '/rules', '/faq', '/privacy', '/terms', '/refunds', '/cookies'];

const RULES_EN = [
  {
    mode: 'Classic Mode',
    sections: [
      { title: 'How to win', body: 'You win a Classic match by closing with a Chinchón — all 7 cards in one single meld — which wins the entire match outright, or by being the last player remaining under 101 points. If every remaining player crosses 101 on the same hand, the lowest total score wins.' },
      { title: 'The deck', body: 'We play with 80 cards: two Spanish decks of 40. Each suit — Oros (coins), Copas (cups), Espadas (swords), Bastos (clubs) — has ranks 1 through 7, plus 10, 11, and 12. The 1 of Oros is wild: it can stand in for any card in a meld (only one wild per meld), but it can also be used as a natural 1.' },
      { title: 'Your hand', body: 'You will always hold seven cards. On your turn, draw one card from the stock or the discard pile, then discard one, so you always have seven cards in your hand.' },
      { title: 'Runs', body: 'A run is three or more cards of the same suit, in order. Because the deck skips 8 and 9, the sequence flows right from 7 to 10, so 6-7-10 is a valid run, and 11-12-1 is also a valid run. The wild 1 of Oros can fill in anywhere a card is needed.' },
      { title: 'Sets', body: 'A set is three or more cards of the same rank, any suits, like three 10s.' },
      { title: 'Closing', body: 'When your 7 cards are melds with a small leftover, you can close. A clean close is a 4-card meld plus a 3-card meld with nothing left. That scores −10. You can also close with two 3-card melds and one leftover card worth 5 or less. After a close that is not a Chinchón, the other active players lay down their melds and can lay off leftover cards onto table melds. A 2-player hand has 1 lay-off pass; 3 or more active players have 2 passes.' },
      { title: 'Scoring', body: 'The computer keeps the score. After everyone reveals their hands, leftover cards are counted. Face cards 10, 11, 12 count as 10 each; the 1 of Oros counts as 0; other cards count their number. A clean close scores −10.' },
      { title: 'Out and match', body: 'Players who reach 101 or more points are out. More than one player can be eliminated in the same round. The last player remaining under 101 wins, unless someone hits Chinchón first. If every remaining player crosses 101 on the same hand, the lowest total score wins. 2 to 7 players.' },
    ],
  },
  {
    mode: 'Minus 10 Mode',
    sections: [
      { title: 'Closing', body: 'Minus 10 uses the same deck, deal, runs, and sets as Classic. You can only close with a clean hand — all 7 cards melded and 0 leftover cards. You cannot close with a leftover card of 5 or less.' },
      { title: 'Scoring', body: 'Every legal close scores −10, including a 7-card Chinchón, so a Chinchón does not win the match on the spot. Leftover cards still count as in Classic. Standard two-round lay-offs stay on, and the closer\'s melds stay locked, just like a −10 close in Classic.' },
      { title: 'Out and match', body: 'Players are out at 51 points or more. Reaching −50 points or lower wins the match immediately. The Close button is always available on your discard turn; a false close leaves your hand face up until the round ends. 2 to 7 players.' },
    ],
  },
  {
    mode: 'Chinchón Mode',
    sections: [
      { title: 'Closing', body: 'Chinchón mode uses the same deck, deal, runs, and sets as Classic. You can only close with a 7-card Chinchón — either a 7-card continuous run of the same suit or 7 cards of the same number. You cannot close with 4+3, 3+3, or a leftover card.' },
      { title: 'Scoring', body: 'Closing with a Chinchón scores 0 points and play continues; it does not win the match on the spot. There are no lay-offs onto other players\' melds. After someone closes, each remaining player gets one turn to lay down their own melds and count their leftover cards.' },
      { title: 'Out and match', body: 'Players are out at 76 points or more. If the last two active players are both eliminated on the same round with the same total, they play one sudden-death round to decide the winner. The Close button is always available on your discard turn; a false close leaves your hand face up until the round ends. 2 to 7 players.' },
    ],
  },
  {
    id: 'oneKillerRound',
    mode: 'One Killer Round',
    sections: [
      { title: 'Rules', body: '1 round. Only a 7-card Chinchón closes. Winner takes 250 XP; everyone else gets 0. Premier Pass to host; anyone can join by invite or Quick Play.' },
    ],
  },
  {
    id: 'smokingBreak',
    mode: 'Smoking Break Mode',
    sections: [
      { title: 'Rules', body: 'Smoking Break uses Classic rules with a 17-second turn clock that starts when it is your turn (auto-plays on timeout), out at 51 — fast-paced turns. Premier Pass to host; anyone can join by invite or Quick Play.' },
    ],
  },
  {
    id: 'poker',
    mode: 'Chin-Poquer',
    sections: [
      { title: 'Rules', body: 'Chin-Poquer is a 5-hand ticket run. Every player starts with 1,000 play chips (never Coins). Each hand antes 50, then an opening bet, then normal Chinchón turns with one mid-hand raise. Each player holds 5 cards. A legal close is a showdown: lowest leftover wins the pot; a 5-card same-suit run beats any other close. Runs may wrap 12 to 1, and the wild 1 of Oros scores 0. Free for signed-up accounts: 3 tickets a day.' },
    ],
  },
];

const RULES_ES = [
  {
    mode: 'Modo Clásico',
    sections: [
      { title: 'Cómo ganar', body: 'Ganas una partida Clásica cerrando con un Chinchón — las 7 cartas en una sola combinación — que gana la partida entera, o siendo el último jugador que sigue por debajo de 101 puntos. Si todos los jugadores que quedan cruzan 101 en la misma mano, gana el puntaje total más bajo.' },
      { title: 'La baraja', body: 'Jugamos con 80 cartas: dos barajas españolas de 40. Cada palo — Oros, Copas, Espadas, Bastos — tiene los números del 1 al 7, más el 10, el 11 y el 12. El 1 de Oros es comodín: puede ocupar el lugar de cualquier carta en una combinación (solo un comodín por combinación), pero también puede usarse como un 1 natural.' },
      { title: 'Tu mano', body: 'Siempre tendrás siete cartas. En tu turno, robas una carta del mazo o de la pila de descarte, y luego debes descartar una, así siempre tienes siete cartas en la mano.' },
      { title: 'Escaleras', body: 'Una escalera es tres o más cartas del mismo palo, en orden. Como la baraja salta el 8 y el 9, la secuencia pasa del 7 al 10, así que 6-7-10 es una escalera válida, y también lo es 11-12-1. El comodín 1 de Oros puede llenar cualquier hueco.' },
      { title: 'Grupos', body: 'Un grupo es tres o más cartas del mismo número, de cualquier palo, como tres 10.' },
      { title: 'Cerrar', body: 'Cuando tus 7 cartas forman combinaciones con un pequeño sobrante, puedes cerrar. Un cierre limpio es una combinación de 4 más una de 3 sin nada de sobrante. Eso suma −10. También puedes cerrar con dos combinaciones de 3 y una carta sobrante que valga 5 o menos. Tras un cierre que no es Chinchón, los demás jugadores activos bajan sus combinaciones y pueden pegar cartas sobrantes. Con 2 jugadores activos hay 1 ronda para pegar; con 3 o más hay 2.' },
      { title: 'Puntaje', body: 'La computadora lleva el puntaje. Cuando todos muestran sus manos, se cuentan las cartas sobrantes. Las figuras 10, 11 y 12 valen 10 cada una; el 1 de Oros vale 0; las demás cartas valen su número. Un cierre limpio suma −10.' },
      { title: 'Salida y partida', body: 'Los jugadores que llegan a 101 puntos o más quedan fuera. Más de un jugador puede quedar fuera en la misma ronda. Gana el último jugador que sigue por debajo de 101, salvo que alguien haga Chinchón antes. Si todos los que quedan cruzan 101 en la misma mano, gana el puntaje total más bajo. De 2 a 7 jugadores.' },
    ],
  },
  {
    mode: 'Modo Menos 10',
    sections: [
      { title: 'Cerrar', body: 'Menos 10 usa la misma baraja, el mismo reparto, las mismas escaleras y los mismos grupos que el modo Clásico. Solo puedes cerrar con la mano limpia — las 7 cartas en combinaciones y 0 cartas sobrantes. No puedes cerrar con una carta sobrante de 5 o menos.' },
      { title: 'Puntaje', body: 'Cada cierre legal suma −10, incluido un Chinchón de 7 cartas, así que un Chinchón no gana la partida en el acto. Las cartas sobrantes siguen valiendo como en Clásico. Siguen las dos rondas normales para pegar cartas, y las combinaciones de quien cierra quedan bloqueadas, igual que en un cierre de −10 en Clásico.' },
      { title: 'Salida y partida', body: 'Quedas fuera con 51 puntos o más. Llegar a −50 puntos o menos gana la partida al momento. El botón Cerrar está siempre disponible en tu turno de descarte; un cierre falso deja tu mano boca arriba hasta que termina la ronda. De 2 a 7 jugadores.' },
    ],
  },
  {
    mode: 'Modo Chinchón',
    sections: [
      { title: 'Cerrar', body: 'El modo Chinchón usa la misma baraja, el mismo reparto, las mismas escaleras y los mismos grupos que el modo Clásico. Solo puedes cerrar con un Chinchón de 7 cartas — una escalera continua de 7 cartas del mismo palo, o 7 cartas del mismo número. No valen los cierres de 4+3, de 3+3 ni con carta sobrante.' },
      { title: 'Puntaje', body: 'Cerrar con un Chinchón suma 0 puntos y el juego sigue; no ganas la partida en el acto. No se pegan cartas en las combinaciones de otros jugadores. Cuando alguien cierra, cada jugador que queda tiene un turno para bajar sus propias combinaciones y contar sus cartas sobrantes.' },
      { title: 'Salida y partida', body: 'Quedas fuera con 76 puntos o más. Si los dos últimos jugadores activos quedan fuera en la misma ronda con el mismo total, juegan una ronda de muerte súbita para decidir al ganador. El botón Cerrar está siempre disponible en tu turno de descarte; un cierre falso deja tu mano boca arriba hasta que termina la ronda. De 2 a 7 jugadores.' },
    ],
  },
  {
    id: 'oneKillerRound',
    mode: 'Modo Ronda Mortal',
    sections: [
      { title: 'Reglas', body: '1 ronda. Solo cierra un Chinchón de 7 cartas. Quien gana se lleva 250 XP; el resto 0. Hace falta el Pase Premier para organizar; cualquiera puede unirse por invitación o Partida rápida.' },
    ],
  },
  {
    id: 'smokingBreak',
    mode: 'Modo Pausa de Cigarro',
    sections: [
      { title: 'Reglas', body: 'Pausa de Cigarro usa las reglas clásicas, con un reloj de 17 segundos por turno que empieza cuando es tu turno (juega solo al acabarse el tiempo), y quedas fuera a 51 — turnos de ritmo rápido. Hace falta el Pase Premier para organizar; cualquiera puede unirse por invitación o Partida rápida.' },
    ],
  },
  {
    id: 'poker',
    mode: 'Chin-Poquer',
    sections: [
      { title: 'Reglas', body: 'Chin-Poquer es una carrera de 5 manos con ticket. Cada jugador empieza con 1.000 fichas de juego (nunca monedas). Cada mano pone un ante de 50, luego una apuesta de apertura y turnos normales de Chinchón con una subida a mitad de mano. Cada jugador tiene 5 cartas. Un cierre legal es el showdown: el sobrante más bajo gana el bote; una escalera de 5 cartas del mismo palo gana a cualquier otro cierre. Las escaleras pueden pasar del 12 al 1, y el 1 de Oros comodín vale 0. Gratis para cuentas registradas: 3 tickets al día.' },
    ],
  },
];

function publicRules(lang) {
  const base = (lang === 'es' ? RULES_ES : RULES_EN).map((g) => ({ ...g, sections: g.sections.slice() }));
  const extra = gameModes.extraRulesCards(base.map((g) => g.mode), { publicPage: true, lang });
  return base.concat(extra);
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function hreflangTags() {
  return [
    `<link rel="alternate" hreflang="en" href="${CANONICAL_HOST}/" />`,
    `<link rel="alternate" hreflang="es" href="${CANONICAL_HOST}/es/" />`,
    `<link rel="alternate" hreflang="x-default" href="${CANONICAL_HOST}/" />`,
  ].join('\n  ');
}

function footerHtml(lang) {
  const es = lang === 'es';
  const home = es ? '/es/' : '/';
  const q = es ? '?lang=es' : '';
  const items = es
    ? [['/rules' + q, 'Reglas'], ['/faq' + q, 'Preguntas frecuentes'], ['/terms' + q, 'Términos'], ['/privacy' + q, 'Privacidad'], ['/refunds' + q, 'Reembolsos'], ['/cookies' + q, 'Cookies']]
    : [['/rules', 'Rules'], ['/faq', 'FAQ'], ['/terms', 'Terms'], ['/privacy', 'Privacy'], ['/refunds', 'Refunds'], ['/cookies', 'Cookies']];
  const email = es ? SUPPORT_ES : SUPPORT_EN;
  const links = items.map(([href, label]) => `<a href="${href}">${esc(label)}</a>`).join(' · ');
  return `<footer class="site-footer"><nav class="site-footer-nav" aria-label="Legal"><a href="${home}">Play Chinchón</a> · ${links}</nav><p class="site-footer-support"><a href="mailto:${email}">${email}</a></p></footer>`;
}

function pageShell({ lang, title, description, canonicalPath, body }) {
  const canonical = CANONICAL_HOST + canonicalPath;
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <link rel="canonical" href="${canonical}" />
  ${hreflangTags()}
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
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
  <main class="legal-page">
    <header class="legal-topbar">
      <a class="legal-home-link" href="${lang === 'es' ? '/es/' : '/'}">← Play Chinchón</a>
      <nav class="legal-lang-toggle" aria-label="Language">${lang === 'es'
        ? `<a href="${canonicalPath}">English</a> · <span class="legal-lang-active" aria-current="page">Español</span>`
        : `<span class="legal-lang-active" aria-current="page">English</span> · <a href="${canonicalPath}?lang=es">Español</a>`}</nav>
    </header>
    ${body}
    ${footerHtml(lang)}
  </main>
</body>
</html>
`;
}

function sectionsHtml(sections) {
  if (sections[0] && sections[0].mode) {
    return sections.map((group) => {
      const inner = group.sections.map((s) => `<h3>${esc(s.title)}</h3><p>${esc(s.body)}</p>`).join('\n      ');
      return `<section class="rules-mode"><h2>${esc(group.mode)}</h2>\n      ${inner}\n    </section>`;
    }).join('\n    ');
  }
  return sections.map((s) => `<h2>${esc(s.h || s.title)}</h2><p>${esc(s.p || s.body)}</p>`).join('\n    ');
}

const PAGES = {
  '/rules': {
    en: {
      title: 'Rules · Play Chinchón',
      description: 'How to play Chinchón on Play Chinchón: melds, closing, scoring, winning the match, Chinchón mode, and Minus 10 mode.',
      heading: 'Rules',
      sections: publicRules('en'),
    },
    es: {
      title: 'Reglas · Play Chinchón',
      description: 'Cómo jugar al Chinchón en Play Chinchón: combinaciones, cierre, puntaje, cómo ganar la partida, el modo Chinchón y el modo Menos 10.',
      heading: 'Reglas',
      sections: publicRules('es'),
    },
  },
  '/faq': {
    en: {
      title: 'FAQ · Play Chinchón',
      description: 'Answers about playing Play Chinchón, accounts, permanent player names, coins, refunds, and support.',
      heading: 'FAQ',
      sections: [
        { h: 'What is Play Chinchón?', p: 'Play Chinchón is a browser card game based on the Spanish game Chinchón. You can play solo against bots or with friends in a lobby or private room.' },
        { h: 'Do I need an account?', p: 'No. Guests can play without signing in. Sign-in is optional and uses a 6-digit email code. Signed-in players can earn XP and buy coins.' },
        { h: 'Can I change my player name?', p: `A signed-in player name is permanent. If you hit a typo, write to ${SUPPORT_EN}.` },
        { h: 'How do coins work?', p: 'Coins come from purchases and from free or promotional bonuses, such as signup or promo codes. They never expire, cannot be cashed out, and cannot be transferred to another player. Finished matches award XP, never coins.' },
        { h: 'How do refunds work?', p: 'An unused coin pack can be refunded within 14 days. There are no partial refunds. See the Refunds page for details.' },
        { h: 'Who processes payments?', p: `Payments, receipts, and applicable taxes are processed securely by ${PAYMENT_PROCESSOR_NAME} on behalf of Play Chinchón.` },
        { h: 'How do I get help?', p: `Email ${SUPPORT_EN}.` },
      ],
    },
    es: {
      title: 'Preguntas frecuentes · Play Chinchón',
      description: 'Respuestas sobre Play Chinchón, cuentas, nombres permanentes, monedas, reembolsos y soporte.',
      heading: 'Preguntas frecuentes',
      sections: [
        { h: '¿Qué es Play Chinchón?', p: 'Play Chinchón es un juego de cartas en el navegador basado en el Chinchón español. Puedes jugar solo contra bots o con amigos en el lobby o en una sala privada.' },
        { h: '¿Necesito una cuenta?', p: 'No. Los invitados pueden jugar sin entrar. El inicio de sesión es opcional y usa un código de 6 cifras por correo. Quien entra puede ganar XP y comprar monedas.' },
        { h: '¿Puedo cambiar mi nombre de jugador?', p: `El nombre de un jugador con cuenta es permanente. Si cometiste un error tipográfico, escríbenos a ${SUPPORT_ES}.` },
        { h: '¿Cómo funcionan las monedas?', p: 'Las monedas vienen de compras y de bonos gratuitos o promocionales, como el registro o los códigos promocionales. No vencen, no se canjean por efectivo y no se pueden transferir a otro jugador. Las partidas terminadas dan XP, nunca monedas.' },
        { h: '¿Cómo funcionan los reembolsos?', p: 'Un paquete de monedas sin usar tiene reembolso dentro de 14 días. No hay reembolsos parciales. Mira la página de Reembolsos.' },
        { h: '¿Quién procesa los pagos?', p: `Los pagos, recibos e impuestos aplicables son procesados de forma segura por ${PAYMENT_PROCESSOR_NAME} en nombre de Play Chinchón.` },
        { h: '¿Cómo pido ayuda?', p: `Escribe a ${SUPPORT_ES}.` },
      ],
    },
  },
  '/terms': {
    en: {
      title: 'Terms · Play Chinchón',
      description: 'Play Chinchón terms: optional email sign-in, permanent player names, coins, the Premier Pass, and Stripe payments.',
      heading: 'Terms',
      sections: [
        { h: 'The game', p: 'Play Chinchón is a browser card game. These notes describe how the current game works. They do not list a company address.' },
        { h: 'Accounts and names', p: `Sign-in is optional and uses an emailed 6-digit code. A signed-in player name is permanent and stays with that email. If you hit a typo, write to ${SUPPORT_EN}.` },
        { h: 'Coins and the pass', p: 'Coins never expire, cannot be cashed out or transferred, and unused coin packs are refundable within 14 days. The Premier Pass is $8.99 · Lifetime access. Lifetime access to Premier Pass lasts for as long as the website playchinchon.com exists and remains in operation.' },
        { h: 'Free and promotional coins', p: 'Free and promotional coins (including signup and promo-code coins) have no cash value, can never be redeemed or exchanged for money, and cannot be refunded.' },
        { h: 'Payments', p: `Payments, receipts, and applicable taxes are processed securely by ${PAYMENT_PROCESSOR_NAME} on behalf of Play Chinchón.` },
        { h: 'Contact', p: `Questions about these terms: ${SUPPORT_EN}.` },
      ],
    },
    es: {
      title: 'Términos · Play Chinchón',
      description: 'Términos de Play Chinchón: inicio de sesión opcional, nombres permanentes, monedas, el Pase Premier y pagos con Stripe.',
      heading: 'Términos',
      sections: [
        { h: 'El juego', p: 'Play Chinchón es un juego de cartas en el navegador. Estas notas describen cómo funciona el juego actual. No indican una dirección de empresa.' },
        { h: 'Cuentas y nombres', p: `El inicio de sesión es opcional y usa un código de 6 cifras por correo. El nombre de un jugador con cuenta es permanente y queda unido a ese correo. Si cometiste un error tipográfico, escríbenos a ${SUPPORT_ES}.` },
        { h: 'Monedas y el pase', p: 'Las monedas no vencen, no son transferibles ni canjeables por efectivo, y los paquetes sin usar tienen reembolso dentro de 14 días. El Pase Premier es $8.99 · Acceso de por vida. El acceso de por vida al Pase Premier dura mientras el sitio web playchinchon.com exista y siga en funcionamiento.' },
        { h: 'Monedas gratuitas y promocionales', p: 'Las monedas gratuitas y promocionales (incluidas las monedas de registro y las de código promocional) no tienen valor en efectivo, nunca pueden canjearse ni cambiarse por dinero y no pueden reembolsarse.' },
        { h: 'Pagos', p: `Los pagos, recibos e impuestos aplicables son procesados de forma segura por ${PAYMENT_PROCESSOR_NAME} en nombre de Play Chinchón.` },
        { h: 'Contacto', p: `Preguntas sobre estos términos: ${SUPPORT_ES}.` },
      ],
    },
  },
  '/privacy': {
    en: {
      title: 'Privacy · Play Chinchón',
      description: 'What Play Chinchón uses to run the game: email sign-in, player names, XP, coins, and Stripe payments.',
      heading: 'Privacy',
      sections: [
        { h: 'What this page covers', p: 'This page describes information Play Chinchón uses to run the game. It does not list a company address.' },
        { h: 'Account information', p: 'If you sign in, we use your email to send a 6-digit code and to keep your permanent player name, XP, coins, and shop items.' },
        { h: 'Play without an account', p: 'Guests can play with a table name. The game may keep a lobby or seat token on this device so you can rejoin.' },
        { h: 'Payments', p: `If you buy coins or the Premier Pass, ${PAYMENT_PROCESSOR_NAME} processes the payment. Play Chinchón does not store full card numbers.` },
        { h: 'Advertising measurement', p: 'We use Google Ads conversion tracking to see whether our ads lead to visits, new accounts, or shop purchases. We do not sell your personal information.' },
        { h: 'Contact', p: `Privacy questions: ${SUPPORT_EN}.` },
      ],
    },
    es: {
      title: 'Privacidad · Play Chinchón',
      description: 'Qué usa Play Chinchón para funcionar: inicio de sesión por correo, nombres, XP, monedas y pagos con Stripe.',
      heading: 'Privacidad',
      sections: [
        { h: 'Qué cubre esta página', p: 'Esta página describe la información que Play Chinchón usa para funcionar. No indica una dirección de empresa.' },
        { h: 'Datos de la cuenta', p: 'Si entras, usamos tu correo para enviar un código de 6 cifras y para guardar tu nombre permanente, XP, monedas y artículos de la tienda.' },
        { h: 'Jugar sin cuenta', p: 'Los invitados pueden jugar con un nombre de mesa. El juego puede guardar un token de lobby o de asiento en este dispositivo para que puedas volver.' },
        { h: 'Pagos', p: `Si compras monedas o el Pase Premier, ${PAYMENT_PROCESSOR_NAME} procesa el pago. Play Chinchón no guarda el número completo de la tarjeta.` },
        { h: 'Medición de anuncios', p: 'Usamos el seguimiento de conversiones de Google Ads para saber si nuestros anuncios llevan a visitas, cuentas nuevas o compras en la tienda. No vendemos tu información personal.' },
        { h: 'Contacto', p: `Preguntas de privacidad: ${SUPPORT_ES}.` },
      ],
    },
  },
  '/refunds': {
    en: {
      title: 'Refunds · Play Chinchón',
      description: 'Play Chinchón refunds: unused coin packs within 14 days, no partial refunds, and the Premier Pass.',
      heading: 'Refunds',
      sections: [
        { h: 'Coin packs', p: 'Coins never expire, cannot be cashed out or transferred, and unused coin packs are refundable within 14 days. A pack can be refunded only if none of its coins have been used. There are no partial refunds.' },
        { h: 'Free and promotional coins', p: 'Free and promotional coins (including signup and promo-code coins) have no cash value, can never be redeemed or exchanged for money, and cannot be refunded.' },
        { h: 'Refund amount', p: 'A refund of a wholly unused pack is the purchase price minus the payment processing fee for that purchase.' },
        { h: 'Premier Pass', p: 'The Premier Pass is $8.99 · Lifetime access. If a Premier Pass payment is refunded or disputed, pass access ends.' },
        { h: 'Payments', p: `Payments, receipts, and applicable taxes are processed securely by ${PAYMENT_PROCESSOR_NAME} on behalf of Play Chinchón.` },
        { h: 'Contact', p: `Refund questions: ${SUPPORT_EN}.` },
      ],
    },
    es: {
      title: 'Reembolsos · Play Chinchón',
      description: 'Reembolsos de Play Chinchón: paquetes sin usar dentro de 14 días, sin reembolsos parciales, y el Pase Premier.',
      heading: 'Reembolsos',
      sections: [
        { h: 'Paquetes de monedas', p: 'Las monedas no vencen, no son transferibles ni canjeables por efectivo, y los paquetes sin usar tienen reembolso dentro de 14 días. Un paquete solo se reembolsa si no se ha usado ninguna de sus monedas. No hay reembolsos parciales.' },
        { h: 'Monedas gratuitas y promocionales', p: 'Las monedas gratuitas y promocionales (incluidas las monedas de registro y las de código promocional) no tienen valor en efectivo, nunca pueden canjearse ni cambiarse por dinero y no pueden reembolsarse.' },
        { h: 'Importe del reembolso', p: 'El reembolso de un paquete totalmente sin usar es el precio de compra menos la comisión de procesamiento de ese pago.' },
        { h: 'Pase Premier', p: 'El Pase Premier es $8.99 · Acceso de por vida. Si un pago del Pase Premier se reembolsa o se disputa, el acceso al pase termina.' },
        { h: 'Pagos', p: `Los pagos, recibos e impuestos aplicables son procesados de forma segura por ${PAYMENT_PROCESSOR_NAME} en nombre de Play Chinchón.` },
        { h: 'Contacto', p: `Preguntas de reembolso: ${SUPPORT_ES}.` },
      ],
    },
  },
  '/cookies': {
    en: {
      title: 'Cookies · Play Chinchón',
      description: 'Cookies and device storage used by Play Chinchón, including the sign-in session cookie.',
      heading: 'Cookies',
      sections: [
        { h: 'Cookies and this device', p: 'Play Chinchón uses a small number of cookies and similar storage so the game can keep you signed in and remember choices on this device.' },
        { h: 'Sign-in cookie', p: 'If you sign in, the game sets an HttpOnly session cookie named chinchon_sid so the server can recognize your account.' },
        { h: 'Saved on this device', p: 'This device may store your language, deck, card back, table look, lobby token, and seat so a refresh can return you to the same game.' },
        { h: 'Advertising measurement', p: 'Play Chinchón uses the Google Ads tag to measure visits, sign-ups, and shop purchases that come from our ads. Google may set a cookie on this device to match an ad click to a visit.' },
        { h: 'Contact', p: `Cookie questions: ${SUPPORT_EN}.` },
      ],
    },
    es: {
      title: 'Cookies · Play Chinchón',
      description: 'Cookies y almacenamiento que usa Play Chinchón, incluida la cookie de sesión.',
      heading: 'Cookies',
      sections: [
        { h: 'Cookies y este dispositivo', p: 'Play Chinchón usa pocas cookies y un almacenamiento parecido para mantener la sesión y recordar opciones en este dispositivo.' },
        { h: 'Cookie de sesión', p: 'Si entras, el juego guarda una cookie de sesión HttpOnly llamada chinchon_sid para que el servidor reconozca tu cuenta.' },
        { h: 'Guardado en este dispositivo', p: 'Este dispositivo puede guardar el idioma, la baraja, el reverso, el aspecto de la mesa, el token del lobby y el asiento para que una recarga te devuelva a la misma partida.' },
        { h: 'Medición de anuncios', p: 'Play Chinchón usa la etiqueta de Google Ads para medir visitas, registros y compras en la tienda que llegan desde nuestros anuncios. Google puede guardar una cookie en este dispositivo para relacionar un clic en un anuncio con una visita.' },
        { h: 'Contacto', p: `Preguntas sobre cookies: ${SUPPORT_ES}.` },
      ],
    },
  },
};

function normalizePath(pathname) {
  const p = String(pathname || '/');
  if (p === '/rules.html' || p === '/rules/') return '/rules';
  if (p === '/faq.html') return '/faq';
  if (p === '/privacy.html') return '/privacy';
  if (p === '/terms.html') return '/terms';
  if (p === '/refunds.html') return '/refunds';
  if (p === '/cookies.html') return '/cookies';
  return p;
}

function renderPublicPage(pathname, lang) {
  const path = normalizePath(pathname);
  if (path === '/rules') return renderRulesPage(lang);
  const page = PAGES[path];
  if (!page) return null;
  const l = lang === 'es' ? 'es' : 'en';
  const copy = page[l];
  const other = page[l === 'es' ? 'en' : 'es'];
  const body = `<h1>${esc(copy.heading)}</h1>
    ${sectionsHtml(copy.sections)}
    <div hidden lang="${l === 'es' ? 'en' : 'es'}">
      <h1>${esc(other.heading)}</h1>
      ${sectionsHtml(other.sections)}
    </div>`;
  return pageShell({
    lang: l,
    title: copy.title,
    description: copy.description,
    canonicalPath: path,
    body,
  });
}

function robotsTxt() {
  return `User-agent: *\nAllow: /\nSitemap: ${CANONICAL_HOST}/sitemap.xml\n`;
}

function sitemapXml() {
  const urls = PUBLIC_PATHS.map((p) => {
    const loc = `${CANONICAL_HOST}${p === '/' ? '/' : p}`;
    if (p === '/rules') {
      return `  <url><loc>${loc}</loc><lastmod>${LAST_UPDATED}</lastmod></url>`;
    }
    return `  <url><loc>${loc}</loc></url>`;
  });
  urls.push(`  <url><loc>${CANONICAL_HOST}/rules?lang=es</loc><lastmod>${LAST_UPDATED}</lastmod></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

function applyGameHead(html, lang) {
  const es = lang === 'es';
  const title = es ? ES_TITLE : EN_TITLE;
  const desc = es ? ES_DESC : EN_DESC;
  const canonical = es ? `${CANONICAL_HOST}/es/` : `${CANONICAL_HOST}/`;
  let out = html.replace(/<html lang="[^"]*">/, `<html lang="${es ? 'es' : 'en'}">`);
  out = out.replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`);
  out = out.replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${desc}" />`);
  out = out.replace(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${title}" />`);
  out = out.replace(/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${desc}" />`);
  out = out.replace(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${canonical}" />`);
  if (!/rel="canonical"/.test(out)) {
    out = out.replace('</title>', `</title>\n  <link rel="canonical" href="${canonical}" />\n  ${hreflangTags()}`);
  } else {
    out = out.replace(/<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${canonical}" />`);
  }
  if (es) {
    out = out.replace(
      /By continuing, you agree to our <a href="\/terms">Terms<\/a> and acknowledge our <a href="\/privacy">Privacy Policy<\/a>\./g,
      'Al continuar, aceptas nuestros <a href="/terms?lang=es">Términos</a> y reconoces nuestra <a href="/privacy?lang=es">Política de Privacidad</a>.'
    );
    out = out.replace(
      /Payments, receipts, and applicable taxes are processed securely by Stripe on behalf of Play Chinchón\. The Premier Pass is \$8\.99 · Lifetime access\./g,
      'Los pagos, recibos e impuestos aplicables son procesados de forma segura por Stripe en nombre de Play Chinchón. El Pase Premier es $8.99 · Acceso de por vida.'
    );
    out = out.replace(/href="\/"([^>]*)>Play Chinchón<\/a>/g, 'href="/es/"$1>Play Chinchón</a>');
    out = out.replace(/>Rules<\/a>/g, '>Reglas</a>');
    out = out.replace(/>FAQ<\/a>/g, '>Preguntas frecuentes</a>');
    out = out.replace(/>Terms<\/a>/g, '>Términos</a>');
    out = out.replace(/>Privacy<\/a>/g, '>Privacidad</a>');
    out = out.replace(/>Refunds<\/a>/g, '>Reembolsos</a>');
    out = out.replace(/href="\/rules"/g, 'href="/rules?lang=es"');
    out = out.replace(/>How to play Chinchón<\/a>/, '>Cómo jugar al Chinchón</a>');
    out = out.replace(/href="\/faq"/g, 'href="/faq?lang=es"');
    out = out.replace(/href="\/terms"/g, 'href="/terms?lang=es"');
    out = out.replace(/href="\/privacy"/g, 'href="/privacy?lang=es"');
    out = out.replace(/href="\/refunds"/g, 'href="/refunds?lang=es"');
    out = out.replace(/href="\/cookies"/g, 'href="/cookies?lang=es"');
    out = out.replace(/support@playchinchon\.com/g, SUPPORT_ES);
  }
  return out;
}

function wwwRedirectLocation(hostHeader, pathname, search) {
  const host = String(hostHeader || '').split(':')[0].toLowerCase();
  if (host !== 'www.playchinchon.com') return null;
  if (pathname === '/health' || pathname === '/healthz') return null;
  return CANONICAL_HOST + (pathname || '/') + (search || '');
}

module.exports = {
  CANONICAL_HOST,
  PAYMENT_PROCESSOR_NAME,
  EN_TITLE,
  ES_TITLE,
  EN_DESC,
  ES_DESC,
  PUBLIC_PATHS,
  renderPublicPage,
  robotsTxt,
  sitemapXml,
  applyGameHead,
  wwwRedirectLocation,
  normalizePath,
};
