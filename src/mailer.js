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

const SEND_TIMEOUT_MS = 10000;

// One HTTP provider. Never throws: a network error, a timeout (10s) or a
// non-2xx answer all come back as { ok: false }, so the server answers
// "mail-failed" instead of hanging or crashing. The API key is never logged.
function httpMailer(name, url, headers, bodyFor, fetchImpl, timeoutMs = SEND_TIMEOUT_MS) {
  return {
    name,
    async send({ to, code, locale }) {
      let r;
      try {
        const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined;
        r = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: JSON.stringify(bodyFor(to, code, locale)), signal });
      } catch (e) {
        console.error(`[mail:${name}] send failed: ${e && e.name === 'TimeoutError' ? 'timed out' : (e && e.message) || e}`);
        return { ok: false, error: 'network' };
      }
      if (!r || !r.ok) {
        let detail = '';
        try { detail = (await r.text()).slice(0, 200); } catch { /* ignore */ }
        console.error(`[mail:${name}] send failed ${r && r.status} ${detail}`);
        return { ok: false, status: r && r.status };
      }
      return { ok: true };
    },
  };
}

// Railway values are often pasted with a stray space or newline; trim them.
function envOf(env, key) {
  return String(env[key] == null ? '' : env[key]).trim();
}

function createMailer(env = process.env, fetchImpl = globalThis.fetch, opts = {}) {
  const provider = envOf(env, 'CHINCHON_MAIL_PROVIDER').toLowerCase() || 'console';
  const from = envOf(env, 'CHINCHON_MAIL_FROM');
  const fromOk = /@[^\s@>]+\.[^\s@>]+>?$/.test(from);
  const warn = opts.warn || ((m) => console.warn(m));
  if (provider === 'resend') {
    const key = envOf(env, 'RESEND_API_KEY');
    if (key && fromOk && fetchImpl) {
      return httpMailer('resend', 'https://api.resend.com/emails', { Authorization: `Bearer ${key}` },
        (to, code, locale) => ({ from, to: [to], subject: subjectFor(locale), text: textFor(code, locale) }), fetchImpl, opts.timeoutMs);
    }
    warn(`[mail] resend is not fully configured (${[!key && 'RESEND_API_KEY', !fromOk && 'CHINCHON_MAIL_FROM'].filter(Boolean).join(', ') || 'fetch'} missing or invalid); codes go to the server log instead.`);
    return consoleMailer();
  }
  if (provider === 'postmark') {
    const token = envOf(env, 'POSTMARK_SERVER_TOKEN');
    if (token && fromOk && fetchImpl) {
      return httpMailer('postmark', 'https://api.postmarkapp.com/email', { 'X-Postmark-Server-Token': token },
        (to, code, locale) => ({ From: from, To: to, Subject: subjectFor(locale), TextBody: textFor(code, locale), MessageStream: 'outbound' }), fetchImpl, opts.timeoutMs);
    }
    warn(`[mail] postmark is not fully configured (${[!token && 'POSTMARK_SERVER_TOKEN', !fromOk && 'CHINCHON_MAIL_FROM'].filter(Boolean).join(', ') || 'fetch'} missing or invalid); codes go to the server log instead.`);
    return consoleMailer();
  }
  if (provider !== 'console') warn(`[mail] unknown CHINCHON_MAIL_PROVIDER "${provider}"; codes go to the server log instead.`);
  return consoleMailer();
}

module.exports = { createMailer, consoleMailer, httpMailer, subjectFor, textFor, SEND_TIMEOUT_MS };
