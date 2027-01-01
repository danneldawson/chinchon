'use strict';

// Day-5 reminder and day-7 charge for the Premier Pass trial.
// Restart-safe: state lives in coins.db. Charge uses Idempotency-Key
// trial-charge:<accountId>. A cancelled trial is never charged.

const passMod = require('./pass');
const trialMod = require('./trial');
const stripeMod = require('./stripe');

function envOf(env, key) {
  return String(env[key] == null ? '' : env[key]).trim();
}

function publicBase(env) {
  const u = envOf(env, 'CHINCHON_PUBLIC_URL');
  if (u) return u.replace(/\/+$/, '');
  const port = envOf(env, 'PORT') || '3000';
  return 'http://localhost:' + port;
}

function formatChargeDate(ms, locale) {
  try {
    return new Date(Number(ms)).toLocaleDateString(locale === 'es' ? 'es' : 'en-GB', {
      day: 'numeric', month: 'long', year: 'numeric',
    });
  } catch {
    return new Date(Number(ms)).toISOString().slice(0, 10);
  }
}

function reminderCopy(locale, { chargeDate, cancelUrl }) {
  if (locale === 'es') {
    return {
      subject: 'Tu prueba del Pase Premier termina pronto',
      text: `Tu prueba gratis de 7 días del Pase Premier termina pronto.\n\n`
        + `$8.99 se cobra una vez el ${chargeDate} por Acceso de por vida, salvo que canceles. Sin renovaciones.\n\n`
        + `Cancelar la prueba: ${cancelUrl}\n\n`
        + `Si cancelas, conservas el acceso hasta el final del día 7 y no se cobra nada.`,
    };
  }
  return {
    subject: 'Your Premier Pass trial ends soon',
    text: `Your 7-day free trial of the Premier Pass ends soon.\n\n`
      + `$8.99 charged once on ${chargeDate} for Lifetime access unless you cancel. No renewals.\n\n`
      + `Cancel trial: ${cancelUrl}\n\n`
      + `If you cancel, you keep access until day 7 ends and you are not charged.`,
  };
}

function failCopy(locale, { checkoutUrl }) {
  if (locale === 'es') {
    return {
      subject: 'Confirma el pago para conservar el Pase Premier',
      text: `No pudimos cobrar $8.99 por el Acceso de por vida al Pase Premier.\n\n`
        + `El acceso de la prueba terminó. Confirma el pago para conservar el Pase Premier:\n${checkoutUrl}\n\n`
        + `Sin renovaciones.`,
    };
  }
  return {
    subject: 'Confirm payment to keep Premier',
    text: `We could not charge $8.99 for Lifetime access to the Premier Pass.\n\n`
      + `Trial access has ended. Confirm payment to keep Premier:\n${checkoutUrl}\n\n`
      + `No renewals.`,
  };
}

async function sendTrialMail({ mailer, env, fetchImpl, to, subject, text, log }) {
  if (!to) return { ok: false, skipped: true };
  if (mailer && typeof mailer.sendPlain === 'function' && mailer.name && mailer.name !== 'console') {
    return mailer.sendPlain({ to, subject, text });
  }
  const resendKey = envOf(env, 'RESEND_API_KEY');
  const from = envOf(env, 'CHINCHON_MAIL_FROM');
  const fromOk = /@[^\s@>]+\.[^\s@>]+>?$/.test(from);
  if (resendKey && fromOk && fetchImpl) {
    try {
      const r = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, text }),
      });
      if (!r || !r.ok) {
        if (log && log.error) log.error('[trial] resend send failed', r && r.status);
        return { ok: false };
      }
      return { ok: true };
    } catch (e) {
      if (log && log.error) log.error('[trial] resend send failed:', e && e.message);
      return { ok: false };
    }
  }
  if (mailer && typeof mailer.sendPlain === 'function') {
    return mailer.sendPlain({ to, subject, text });
  }
  return { ok: true, skipped: true };
}

function localeOf(account) {
  const loc = account && (account.locale || account.lang);
  return loc === 'es' ? 'es' : 'en';
}

function createTrialJob(deps) {
  const {
    getCoins, accounts, mailer, env = process.env, log = console,
    fetchImpl = globalThis.fetch, now = () => Date.now(),
  } = deps;
  const coins = () => getCoins();
  const key = () => env.STRIPE_SECRET_KEY || '';
  let running = false;

  function grantLifetime(accountId, { customerId, paymentIntent, sessionId, stateAt }) {
    return coins().savePass({
      accountId, customerId: customerId || undefined, paymentIntent: paymentIntent || undefined,
      sessionId: sessionId || undefined, lifetime: true, status: 'active',
      currentPeriodEnd: 0, cancelAtPeriodEnd: false, stateAt: stateAt || now(),
    });
  }

  async function sendReminder(row) {
    const account = accounts.get(row.accountId);
    const locale = localeOf(account);
    const cancelUrl = publicBase(env) + '/pass-trial-cancel.html?token=' + encodeURIComponent(row.cancelToken || '');
    const copy = reminderCopy(locale, { chargeDate: formatChargeDate(row.endsAt, locale), cancelUrl });
    const sent = await sendTrialMail({
      mailer, env, fetchImpl, to: account && account.email, subject: copy.subject, text: copy.text, log,
    });
    coins().saveTrial({ accountId: row.accountId, reminderSentAt: now() });
    return sent;
  }

  async function sendFailMail(row) {
    if (row.failEmailedAt) return { ok: true, duplicate: true };
    const account = accounts.get(row.accountId);
    const locale = localeOf(account);
    const copy = failCopy(locale, { checkoutUrl: publicBase(env) + '/?shop=pass' });
    const sent = await sendTrialMail({
      mailer, env, fetchImpl, to: account && account.email, subject: copy.subject, text: copy.text, log,
    });
    coins().saveTrial({ accountId: row.accountId, failEmailedAt: now() });
    return sent;
  }

  function endFailed(row) {
    coins().saveTrial({
      accountId: row.accountId, status: 'failed', needsConfirm: true, endsAt: now(),
    });
  }

  async function chargeOne(row) {
    const store = coins();
    if (!store) return { ok: false, error: 'coins-off' };
    const fresh = store.trialFor(row.accountId);
    if (!fresh) return { ok: false, error: 'no-trial' };
    if (fresh.status === 'cancelled' || fresh.status === 'ended') return { ok: true, skipped: 'cancelled' };
    if (fresh.status === 'charged') return { ok: true, duplicate: true };
    if (passMod.isPassActive(store.passFor(fresh.accountId))) {
      store.saveTrial({ accountId: fresh.accountId, status: 'charged', needsConfirm: false });
      return { ok: true, alreadyOwned: true };
    }
    if (fresh.status !== 'trialing') return { ok: true, skipped: fresh.status };
    if (!fresh.customerId || !fresh.paymentMethod) {
      endFailed(fresh);
      await sendFailMail(store.trialFor(fresh.accountId));
      return { ok: false, error: 'no-payment-method' };
    }
    const idem = trialMod.chargeKey(fresh.accountId);
    store.saveTrial({
      accountId: fresh.accountId, chargeAttemptedAt: fresh.chargeAttemptedAt || now(), chargeKey: idem,
    });
    if (!key()) {
      endFailed(fresh);
      await sendFailMail(store.trialFor(fresh.accountId));
      return { ok: false, error: 'stripe-not-configured' };
    }
    let pi;
    try {
      pi = await stripeMod.createOffSessionPaymentIntent({
        key: key(), customerId: fresh.customerId, paymentMethod: fresh.paymentMethod,
        amountCents: passMod.PASS.cents, accountId: fresh.accountId, idempotencyKey: idem,
      });
    } catch (e) {
      const piObj = e && e.paymentIntent;
      const piId = typeof piObj === 'string' ? piObj : (piObj && piObj.id) || null;
      if (piId) store.saveTrial({ accountId: fresh.accountId, chargePaymentIntent: piId });
      endFailed(store.trialFor(fresh.accountId));
      await sendFailMail(store.trialFor(fresh.accountId));
      return { ok: false, error: (e && e.stripeCode) || 'charge-failed', message: e && e.message };
    }
    const piId = pi && pi.id;
    if (piId) store.saveTrial({ accountId: fresh.accountId, chargePaymentIntent: piId });
    if (pi && pi.status === 'succeeded' && Number(pi.amount) === passMod.PASS.cents) {
      grantLifetime(fresh.accountId, {
        customerId: fresh.customerId, paymentIntent: piId, sessionId: fresh.sessionId, stateAt: now(),
      });
      store.saveTrial({ accountId: fresh.accountId, status: 'charged', needsConfirm: false });
      return { ok: true, charged: true, paymentIntent: piId };
    }
    endFailed(store.trialFor(fresh.accountId));
    await sendFailMail(store.trialFor(fresh.accountId));
    return { ok: false, error: (pi && pi.status) || 'charge-failed' };
  }

  async function run(at = now()) {
    const store = coins();
    if (!store || running) return { ok: true, skipped: true };
    running = true;
    const out = { reminders: 0, charges: 0, ended: 0, failed: 0 };
    try {
      for (const row of store.listTrials()) {
        if (trialMod.cancelExpiryDue(row, at)) {
          store.saveTrial({ accountId: row.accountId, status: 'ended', needsConfirm: false });
          out.ended += 1;
          continue;
        }
        if (trialMod.reminderDue(row, at)) {
          await sendReminder(row);
          out.reminders += 1;
        }
        const latest = store.trialFor(row.accountId);
        if (trialMod.chargeDue(latest, at)) {
          const r = await chargeOne(latest);
          if (r && r.charged) out.charges += 1;
          else if (r && !r.ok) out.failed += 1;
        }
      }
      return { ok: true, ...out };
    } finally {
      running = false;
    }
  }

  return { run, chargeOne, sendReminder, grantLifetime };
}

module.exports = { createTrialJob, reminderCopy, failCopy, formatChargeDate, publicBase };
