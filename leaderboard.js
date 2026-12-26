'use strict';
/** 排行榜存取逻辑（从桌面版 leaderboard.py 移植）：前 10 名（名字 + 分数 + 日期）。 */

const TOP_N = 10;
const MAX_NAME = 12;

function pad2(n) {
  return n < 10 ? '0' + n : '' + n;
}

function todayStr() {
  const d = new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function compare(a, b) {
  if (b.score !== a.score) return b.score - a.score;
  const da = String(a.date || '');
  const db = String(b.date || '');
  if (da < db) return -1;
  if (da > db) return 1;
  return 0;
}

function sortEntries(entries) {
  return entries.slice().sort(compare).slice(0, TOP_N);
}

/** 清洗并排序从本地存储读出来的数据。 */
function normalize(entries) {
  const out = [];
  if (!Array.isArray(entries)) return out;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i] || {};
    const name = String(e.name === undefined ? '玩家' : e.name).trim().slice(0, MAX_NAME) || '玩家';
    let score = parseInt(e.score, 10);
    if (!Number.isFinite(score)) score = 0;
    out.push({ name, score, date: String(e.date || '') });
  }
  return sortEntries(out);
}

function qualifies(entries, score) {
  if (score <= 0) return false;
  if (entries.length < TOP_N) return true;
  return score > entries[entries.length - 1].score;
}

/** 返回 { entries: 新榜单, index: 新条目在榜单中的下标（没进榜为 -1） } */
function add(entries, name, score) {
  const cleanName = (String(name || '').trim().slice(0, MAX_NAME)) || '玩家';
  const entry = { name: cleanName, score: Math.trunc(Number(score) || 0), date: todayStr() };
  const combined = entries.concat([entry]);
  combined.sort(compare);
  const top = combined.slice(0, TOP_N);
  const index = top.indexOf(entry);
  return { entries: top, index };
}

const TetrisLeaderboard = {
  TOP_N,
  MAX_NAME,
  todayStr,
  normalize,
  sortEntries,
  qualifies,
  add,
};
// 浏览器里挂到 window，Node 测试里走 module.exports
if (typeof module !== 'undefined' && module.exports) module.exports = TetrisLeaderboard;
if (typeof window !== 'undefined') window.TetrisLeaderboard = TetrisLeaderboard;
