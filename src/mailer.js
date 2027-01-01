'use strict';

// Sends the sign-in code. One small adapter per provider, picked by env:
//   CHINCHON_MAIL_PROVIDER = resend | postmark | console (default console)
//   CHINCHON_MAIL_FROM     = e.g. "Chinchon <login@yourdomain.com>"
//   RESEND_API_KEY / POSTMARK_SERVER_TOKEN for the real providers.
// "console" sends nothing: it prints the code to the server log and keeps the
// last few in memory (tests read them). It is the fallback whenever a real
// provider is not fully configured, so sign-in always works in development.

function kindOf(kind) {
  return kind === 'recovery' || kind === 'email-changed' ? kind : 'signin';
}

function subjectFor(locale, kind) {
  const k = kindOf(kind);
  if (k === 'email-changed') return locale === 'es' ? 'Tu correo de Chinchon cambio' : 'Your Chinchon email changed';
  if (k === 'recovery') return locale === 'es' ? 'Tu codigo de recuperacion de Chinchon' : 'Your Chinchon recovery code';
  return locale === 'es' ? 'Tu codigo de Chinchon' : 'Your Chinchon code';
}
function textFor(code, locale, kind) {
  const k = kindOf(kind);
  if (k === 'email-changed') {
    return locale === 'es'
      ? 'El correo de tu cuenta de Chinchon se cambio con el PIN de recuperacion. Si no fuiste tu, escribe a support@playchinchon.com.'
      : 'The email on your Chinchon account was changed using a recovery PIN. If this was not you, contact support@playchinchon.com.';
  }
  if (k === 'recovery') {
    return locale === 'es'
      ? `Tu codigo para recuperar tu cuenta de Chinchon es ${code}\n\nCaduca en 10 minutos. Si no lo pediste, ignora este correo.`
      : `Your Chinchon account recovery code is ${code}\n\nIt expires in 10 minutes. If you did not ask for it, ignore this email.`;
  }
  return locale === 'es'
    ? `Tu codigo para entrar en Chinchon es ${code}\n\nCaduca en 10 minutos. Si no lo pediste, ignora este correo.`
    : `Your Chinchon sign-in code is ${code}\n\nIt expires in 10 minutes. If you did not ask for it, ignore this email.`;
}

function consoleMailer() {
  const outbox = [];
  return {
    name: 'console',
    outbox,
    async send({ to, code, locale, kind }) {
      const k = kindOf(kind);
      outbox.push({ to, code, locale, kind: k, at: Date.now(), subject: subjectFor(locale, k) });
      if (outbox.length > 20) outbox.shift();
      if (process.env.NODE_ENV !== 'test' && !process.env.CHINCHON_QUIET_MAIL) {
        if (k === 'email-changed') console.log(`[mail:console] email-changed notice for ${to}`);
        else console.log(`[mail:console] ${k === 'recovery' ? 'recovery' : 'sign-in'} code for ${to}: ${code}`);
      }
      return { ok: true };
    },
    async sendPlain({ to, subject, text }) {
      outbox.push({ to, subject, text, kind: 'plain', at: Date.now() });
      if (outbox.length > 40) outbox.shift();
      if (process.env.NODE_ENV !== 'test' && !process.env.CHINCHON_QUIET_MAIL) {
        console.log(`[mail:console] ${subject} for ${to}`);
      }
      return { ok: true };
    },
  };
}

const SEND_TIMEOUT_MS = 10000;

// One HTTP provider. Never throws: a network error, a timeout (10s) or a
// non-2xx answer all come back as { ok: false }, so the server answers
// "mail-failed" instead of hanging or crashing. The API key is never logged.
function httpMailer(name, url, headers, bodyFor, fetchImpl, timeoutMs = SEND_TIMEOUT_MS, from = '') {
  async function post(body) {
    let r;
    try {
      const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined;
      r = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: JSON.stringify(body), signal });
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
  }
  return {
    name,
    async send(msg) {
      const to = msg && msg.to;
      const code = msg && msg.code;
      const locale = msg && msg.locale;
      const kind = kindOf(msg && msg.kind);
      return post(bodyFor(to, code, locale, kind));
    },
    async sendPlain(msg) {
      const to = msg && msg.to;
      const subject = msg && msg.subject;
      const text = msg && msg.text;
      if (name === 'postmark') return post({ From: from, To: to, Subject: subject, TextBody: text, MessageStream: 'outbound' });
      return post({ from, to: [to], subject, text });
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
        (to, code, locale, kind) => ({ from, to: [to], subject: subjectFor(locale, kind), text: textFor(code, locale, kind) }), fetchImpl, opts.timeoutMs, from);
    }
    warn(`[mail] resend is not fully configured (${[!key && 'RESEND_API_KEY', !fromOk && 'CHINCHON_MAIL_FROM'].filter(Boolean).join(', ') || 'fetch'} missing or invalid); codes go to the server log instead.`);
    return consoleMailer();
  }
  if (provider === 'postmark') {
    const token = envOf(env, 'POSTMARK_SERVER_TOKEN');
    if (token && fromOk && fetchImpl) {
      return httpMailer('postmark', 'https://api.postmarkapp.com/email', { 'X-Postmark-Server-Token': token },
        (to, code, locale, kind) => ({ From: from, To: to, Subject: subjectFor(locale, kind), TextBody: textFor(code, locale, kind), MessageStream: 'outbound' }), fetchImpl, opts.timeoutMs, from);
    }
    warn(`[mail] postmark is not fully configured (${[!token && 'POSTMARK_SERVER_TOKEN', !fromOk && 'CHINCHON_MAIL_FROM'].filter(Boolean).join(', ') || 'fetch'} missing or invalid); codes go to the server log instead.`);
    return consoleMailer();
  }
  if (provider !== 'console') warn(`[mail] unknown CHINCHON_MAIL_PROVIDER "${provider}"; codes go to the server log instead.`);
  return consoleMailer();
}

module.exports = { createMailer, consoleMailer, httpMailer, subjectFor, textFor, SEND_TIMEOUT_MS };
