'use strict';

// Footer, sign-in, and shop billing copy (Dec 20, 2026).
// Dannel asked for proper Spanish accents in these strings.
// Swap PAYMENT_PROCESSOR_NAME if the Merchant of Record name changes.
(function (root) {
  const PAYMENT_PROCESSOR_NAME = 'Stripe';
  const SUPPORT_EN = 'support@playchinchon.com';
  const SUPPORT_ES = 'soporte@playchinchon.com';
  const EN_TITLE = 'Play Chinchón — Spanish Card Game Online';
  const ES_TITLE = 'Play Chinchón — Juego de Cartas Español Online';

  const COPY = {
    en: {
      brand: 'Play Chinchón',
      rules: 'Rules',
      faq: 'FAQ',
      terms: 'Terms',
      privacy: 'Privacy',
      refunds: 'Refunds',
      cookies: 'Cookies',
      support: SUPPORT_EN,
      termsLink: 'Terms',
      privacyLink: 'Privacy Policy',
      signInHtml: 'By continuing, you agree to our <a href="/terms">Terms</a> and acknowledge our <a href="/privacy">Privacy Policy</a>. Player names are permanent; contact <a href="mailto:support@playchinchon.com">support@playchinchon.com</a> if you hit a typo.',
      billing: `Payments, receipts, and applicable taxes are processed securely by ${PAYMENT_PROCESSOR_NAME} on behalf of Play Chinchón. Coins never expire, cannot be cashed out or transferred, and unused coin packs are refundable within 14 days. The Premier Pass ($6.99/year) renews automatically unless canceled before renewal.`,
      docTitle: EN_TITLE,
    },
    es: {
      brand: 'Play Chinchón',
      rules: 'Reglas',
      faq: 'Preguntas frecuentes',
      terms: 'Términos',
      privacy: 'Privacidad',
      refunds: 'Reembolsos',
      cookies: 'Cookies',
      support: SUPPORT_ES,
      termsLink: 'Términos',
      privacyLink: 'Política de Privacidad',
      signInHtml: 'Al continuar, aceptas nuestros <a href="/terms?lang=es">Términos</a> y reconoces nuestra <a href="/privacy?lang=es">Política de Privacidad</a>. Los nombres de jugador son permanentes; escríbenos a <a href="mailto:soporte@playchinchon.com">soporte@playchinchon.com</a> si cometiste un error tipográfico.',
      billing: `Los pagos, recibos e impuestos aplicables son procesados de forma segura por ${PAYMENT_PROCESSOR_NAME} en nombre de Play Chinchón. Las monedas no vencen, no son transferibles ni canjeables por efectivo, y los paquetes sin usar tienen reembolso dentro de 14 días. El Pase Premier ($6.99/año) se renueva automáticamente salvo que se cancele antes de la renovación.`,
      docTitle: ES_TITLE,
    },
  };

  function langOf(l) { return l === 'es' ? 'es' : 'en'; }
  function copy(l) { return COPY[langOf(l)]; }

  function fillFooter(nav, l) {
    if (!nav) return;
    const c = copy(l);
    const es = langOf(l) === 'es';
    const home = es ? '/es/' : '/';
    const q = es ? '?lang=es' : '';
    // Support email stays on its own line under the nav (Dec 22 two-row footer).
    // Putting it in the nav as well duplicated the address on the home screen.
    nav.innerHTML = `<a href="${home}" data-footer="brand">${c.brand}</a> · <a href="/rules${q}" data-footer="rules">${c.rules}</a> · <a href="/faq${q}" data-footer="faq">${c.faq}</a> · <a href="/terms${q}" data-footer="terms">${c.terms}</a> · <a href="/privacy${q}" data-footer="privacy">${c.privacy}</a> · <a href="/refunds${q}" data-footer="refunds">${c.refunds}</a> · <a href="/cookies${q}" data-footer="cookies">${c.cookies}</a>`;
  }

  function fillFooterSupport(l) {
    const email = copy(l).support;
    document.querySelectorAll('.site-footer-support a').forEach((a) => {
      a.setAttribute('href', 'mailto:' + email);
      a.textContent = email;
    });
  }

  function renderChrome(l) {
    fillFooter(document.getElementById('site-footer-nav'), l);
    fillFooter(document.getElementById('shop-footer-nav'), l);
    fillFooterSupport(l);
    document.querySelectorAll('.auth-legal').forEach((box) => { box.innerHTML = copy(l).signInHtml; });
    const bill = document.getElementById('shop-billing');
    if (bill) bill.textContent = copy(l).billing;
    if (document.getElementById('app')) document.title = copy(l).docTitle;
  }

  root.ChinchonLegal = {
    PAYMENT_PROCESSOR_NAME,
    SUPPORT_EN,
    SUPPORT_ES,
    EN_TITLE,
    ES_TITLE,
    COPY,
    copy,
    renderChrome,
  };
})(typeof window !== 'undefined' ? window : globalThis);
