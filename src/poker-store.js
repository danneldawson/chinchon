'use strict';

// Chin-Poquer persistence (Phase 1): daily tickets live on the account,
// weekly finishing stacks live in poker-week.json beside accounts.json.
// Coins and Stripe are never touched.

const fs = require('fs');
const path = require('path');
const poker = require('./poker');
const { accountsFileFromEnv } = require('./accounts');

const FILE_VERSION = 1;
const TOP_N = 10;

function pokerFileFromEnv(env = process.env) {
  if (env.CHINCHON_POKER_FILE) return env.CHINCHON_POKER_FILE;
  const accounts = accountsFileFromEnv(env);
  if (accounts) return path.join(path.dirname(accounts), 'poker-week.json');
  if (env.CHINCHON_STATE_FILE) return path.join(path.dirname(env.CHINCHON_STATE_FILE), 'poker-week.json');
  return null;
}

function createPokerStore(opts = {}) {
  const file = opts.file || null;
  const now = opts.now || (() => Date.now());
  let data = { version: FILE_VERSION, week: poker.weekId(now()), entries: [] };
  let refuseSave = false;

  function load() {
    if (!file) return false;
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (e) {
      if (e && e.code === 'ENOENT') return false;
      refuseSave = true;
      return false;
    }
    try {
      const raw = JSON.parse(text);
      if (raw && Array.isArray(raw.entries)) {
        data = { version: FILE_VERSION, week: String(raw.week || poker.weekId(now())), entries: raw.entries };
        rotateWeek();
        return true;
      }
    } catch { /* corrupt */ }
    refuseSave = true;
    return false;
  }

  function save() {
    if (!file || refuseSave) return false;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data));
      fs.renameSync(tmp, file);
      return true;
    } catch {
      return false;
    }
  }

  function rotateWeek() {
    const week = poker.weekId(now());
    if (data.week !== week) {
      data = { version: FILE_VERSION, week, entries: [] };
      save();
    }
  }

  function recordFinish({ accountId, name, stack }) {
    if (!accountId) return top();
    rotateWeek();
    const n = Math.max(0, Math.floor(Number(stack) || 0));
    const existing = data.entries.find((e) => e.accountId === accountId);
    if (existing) {
      if (n > existing.stack) {
        existing.stack = n;
        existing.name = String(name || existing.name || '');
        existing.at = now();
      }
    } else {
      data.entries.push({
        accountId,
        name: String(name || ''),
        stack: n,
        at: now(),
      });
    }
    data.entries.sort((a, b) => b.stack - a.stack || (a.at || 0) - (b.at || 0));
    if (data.entries.length > 50) data.entries.length = 50;
    save();
    return top();
  }

  function top(limit = TOP_N) {
    rotateWeek();
    return {
      week: data.week,
      entries: data.entries.slice(0, limit).map((e, i) => ({
        rank: i + 1,
        name: e.name,
        stack: e.stack,
      })),
    };
  }

  if (file) load();

  return { file, load, save, recordFinish, top, weekId: () => poker.weekId(now()) };
}

module.exports = { createPokerStore, pokerFileFromEnv, TOP_N };
