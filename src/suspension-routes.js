'use strict';

// Admin routes for account suspensions (Dec 13, 2026). Same Bearer
// CHINCHON_ADMIN_TOKEN check as the coin admin routes (src/admin-auth.js).
// These work even when coins are switched off.
//
//   POST /api/admin/suspend      { email, reason, until? }  until = ISO date/time or ms; none = permanent
//   POST /api/admin/unsuspend    { email }
//   GET  /api/admin/suspensions  (?all=1 also lists ended ones)
//
// server.js passes enforce(account): end sessions, leave the lobby, leave rooms.

function createSuspensionRoutes(deps) {
  const { suspensions, accounts, adminAuth, readBody, sendJson, enforce } = deps;

  function handle(req, res, url) {
    const p = url.pathname;
    const method = req.method;
    const mine = (method === 'POST' && (p === '/api/admin/suspend' || p === '/api/admin/unsuspend'))
      || (method === 'GET' && p === '/api/admin/suspensions');
    if (!mine) return null;
    if (!adminAuth.configured()) return readBody(req).then(() => sendJson(res, 404, { error: 'not found' }));
    if (!adminAuth.isAdmin(req)) return readBody(req).then(() => sendJson(res, 401, { error: 'unauthorised' }));

    if (method === 'GET') {
      const all = url.searchParams.get('all') === '1';
      const rows = suspensions.list({ includeEnded: all }).map((e) => {
        const a = accounts.accountByEmail(e.email);
        return { email: e.email, accountName: a ? a.name : null, reason: e.reason, startedAt: e.startedAt, until: e.until, by: e.by, active: e.active };
      });
      return sendJson(res, 200, { suspensions: rows });
    }
    return readBody(req).then((body) => {
      if (p === '/api/admin/suspend') {
        const r = suspensions.suspend({ email: body.email, reason: body.reason, until: body.until });
        if (r.error) return sendJson(res, r.error === 'save-failed' ? 500 : 400, { error: r.error });
        const acct = accounts.accountByEmail(r.email);
        const enforced = acct ? enforce(acct) : null;
        return sendJson(res, 200, { ok: true, email: r.email, startedAt: r.entry.startedAt, until: r.entry.until, hasAccount: !!acct, accountName: acct ? acct.name : null, enforced });
      }
      const r = suspensions.unsuspend(body.email);
      if (r.error) return sendJson(res, r.error === 'save-failed' ? 500 : 400, { error: r.error });
      return sendJson(res, 200, { ok: true, email: r.email, removed: r.removed });
    });
  }

  return { handle };
}

module.exports = { createSuspensionRoutes };
