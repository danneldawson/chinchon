'use strict';

// One admin check for every /api/admin route (coins refunds, suspensions):
// "Authorization: Bearer <CHINCHON_ADMIN_TOKEN>". With no token set, admin
// routes do not exist (404). The token is only ever compared, never logged
// or returned.

const crypto = require('crypto');

function tokenMatches(given, want) {
  if (!want || !given) return false;
  const a = crypto.createHash('sha256').update(String(given)).digest();
  const b = crypto.createHash('sha256').update(String(want)).digest();
  return crypto.timingSafeEqual(a, b);
}

function createAdminAuth(env = process.env) {
  const token = () => env.CHINCHON_ADMIN_TOKEN || '';
  return {
    configured: () => !!token(),
    isAdmin(req) {
      const h = String((req.headers && req.headers.authorization) || '');
      return h.startsWith('Bearer ') && tokenMatches(h.slice(7).trim(), token());
    },
  };
}

module.exports = { createAdminAuth, tokenMatches };
