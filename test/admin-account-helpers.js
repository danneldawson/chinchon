'use strict';
// Test helper: move a signed-up account onto the production admin id.
const { ADMIN_ACCOUNT_ID } = require('../src/accounts');

function adoptAdminAccountId(accounts, user) {
  const fromId = user && (user.id || (user.account && user.account.id));
  if (!fromId) throw new Error('missing account id');
  const data = accounts._data();
  const rec = data.accounts[fromId] || data.accounts[ADMIN_ACCOUNT_ID];
  if (!rec) throw new Error('account not in store: ' + fromId);
  if (fromId !== ADMIN_ACCOUNT_ID) {
    if (data.accounts[ADMIN_ACCOUNT_ID] && data.accounts[ADMIN_ACCOUNT_ID] !== rec) {
      throw new Error('admin account id already present');
    }
    delete data.accounts[fromId];
    rec.id = ADMIN_ACCOUNT_ID;
    data.accounts[ADMIN_ACCOUNT_ID] = rec;
    for (const s of Object.values(data.sessions || {})) {
      if (s.accountId === fromId) s.accountId = ADMIN_ACCOUNT_ID;
    }
  }
  if (user.id) user.id = ADMIN_ACCOUNT_ID;
  if (user.account) user.account.id = ADMIN_ACCOUNT_ID;
  return user;
}

function releaseAdminAccount(accounts) {
  const data = accounts._data();
  delete data.accounts[ADMIN_ACCOUNT_ID];
  for (const [k, s] of Object.entries(data.sessions || {})) {
    if (s && s.accountId === ADMIN_ACCOUNT_ID) delete data.sessions[k];
  }
}

function rekeyLobbyMembers(lobby, fromId, toId = ADMIN_ACCOUNT_ID) {
  if (!lobby || !lobby.members) return;
  for (const member of lobby.members.values()) {
    if (member && member.accountId === fromId) member.accountId = toId;
  }
}

module.exports = { ADMIN_ACCOUNT_ID, adoptAdminAccountId, releaseAdminAccount, rekeyLobbyMembers };
