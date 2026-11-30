'use strict';

// Sends the sign-in code. One small adapter per provider, picked by env:
//   CHINCHON_MAIL_PROVIDER = resend | postmark | console (default console)
//   CHINCHON_MAIL_FROM     = e.g. "Chinchon <login@yourdomain.com>"
//   RESEND_API_KEY / POSTMARK_SERVER_TOKEN for the real providers.
// "console" sends nothing: it prints the code to the server log and keeps the
// last few in memory (tests read them). It is the fallback whenever a real
// provider is not fully configured, so sign-in always works in development.

function subjectFor(locale) {
  return locale === 'es' ? 'Tu codigo de Chinchon' : 'Your Chinchon code';
}
function textFor(code, locale) {
  return locale === 'es'
    ? `Tu codigo para entrar en Chinchon es ${code}\n\nCaduca en 10 minutos. Si no lo pediste, ignora este correo.`
    : `Your Chinchon sign-in code is ${code}\n\nIt expires in 10 minutes. If you did not ask for it, ignore this email.`;
}

function consoleMailer() {
  const outbox = [];
  return {
    name: 'console',
    outbox,
    async send({ to, code, locale }) {
      outbox.push({ to, code, locale, at: Date.now(), subject: subjectFor(locale) });
      if (outbox.length > 20) outbox.shift();
      if (process.env.NODE_ENV !== 'test' && !process.env.CHINCHON_QUIET_MAIL) console.log(`[mail:console] sign-in code for ${to}: ${code}`);
      return { ok: true };
    },
  };
}

function httpMailer(name, url, headers, bodyFor, fetchImpl) {
  return {
    name,
    async send({ to, code, locale }) {
      const r = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: JSON.stringify(bodyFor(to, code, locale)) });
      if (!r.ok) {
        let detail = '';
        try { detail = (await r.text()).slice(0, 200); } catch { /* ignore */ }
        console.error(`[mail:${name}] send failed ${r.status} ${detail}`);
        return { ok: false, status: r.status };
      }
      return { ok: true };
    },
  };
}

function createMailer(env = process.env, fetchImpl = globalThis.fetch) {
  const provider = String(env.CHINCHON_MAIL_PROVIDER || 'console').toLowerCase();
  const from = env.CHINCHON_MAIL_FROM;
  if (provider === 'resend' && env.RESEND_API_KEY && from && fetchImpl) {
    return httpMailer('resend', 'https://api.resend.com/emails', { Authorization: `Bearer ${env.RESEND_API_KEY}` },
      (to, code, locale) => ({ from, to: [to], subject: subjectFor(locale), text: textFor(code, locale) }), fetchImpl);
  }
  if (provider === 'postmark' && env.POSTMARK_SERVER_TOKEN && from && fetchImpl) {
    return httpMailer('postmark', 'https://api.postmarkapp.com/email', { 'X-Postmark-Server-Token': env.POSTMARK_SERVER_TOKEN },
      (to, code, locale) => ({ From: from, To: to, Subject: subjectFor(locale), TextBody: textFor(code, locale), MessageStream: 'outbound' }), fetchImpl);
  }
  if (provider !== 'console') console.warn(`[mail] ${provider} is not fully configured (key and CHINCHON_MAIL_FROM needed); codes go to the server log instead.`);
  return consoleMailer();
}

module.exports = { createMailer, consoleMailer, subjectFor, textFor };
