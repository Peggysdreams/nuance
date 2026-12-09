// Nuance 後端（Cloudflare Worker）：1) Google 授權換發  2) 好友功能（需綁定 D1 資料庫，變數名稱 DB）
// 作用：用 Client Secret 把 Google 的授權碼換成 refresh token，之後用 refresh token 換發 1 小時的 access token。
// Client Secret 只存在這裡（Worker Secret），不會出現在 App 裡。本 Worker 不儲存、不記錄任何使用者資料。

const G_TOKEN = 'https://oauth2.googleapis.com/token';
const G_REVOKE = 'https://oauth2.googleapis.com/revoke';

const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
  });

async function google(url, params) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  let j = {};
  try { j = await r.json(); } catch (e) {}
  return { ok: r.ok, status: r.status, j };
}


// ================= 好友功能 =================
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, key_hash TEXT NOT NULL, nick TEXT NOT NULL, code TEXT NOT NULL UNIQUE, created INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS friends(a TEXT NOT NULL, b TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(a,b))',
  'CREATE TABLE IF NOT EXISTS blocks(blocker TEXT NOT NULL, blocked TEXT NOT NULL, PRIMARY KEY(blocker,blocked))',
  'CREATE TABLE IF NOT EXISTS shares(uid TEXT NOT NULL, day TEXT NOT NULL, payload TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY(uid,day))',
  'CREATE TABLE IF NOT EXISTS sprays(from_id TEXT NOT NULL, to_id TEXT NOT NULL, day TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(from_id,to_id,day))',
  'CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, day TEXT NOT NULL, peer TEXT NOT NULL, author TEXT NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS ix_comments_owner ON comments(owner, day)',
  'CREATE INDEX IF NOT EXISTS ix_comments_peer ON comments(peer)',
  'CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY AUTOINCREMENT, reporter TEXT NOT NULL, target TEXT NOT NULL, reason TEXT NOT NULL, created INTEGER NOT NULL)',
];
let inited = false;
async function init(db) {
  if (inited) return;
  await db.batch(SCHEMA.map(q => db.prepare(q)));
  inited = true;
}
const rnd = (n, alpha) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(x => alpha[x % alpha.length]).join(''); };
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha = async t => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
const cs = s => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, '').trim() : '');
const lim = (s, n) => [...cs(s)].slice(0, n).join('');
const isHex = v => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
const isDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const bad = (e, s = 400) => ({ status: s, body: { error: e } });
const DAY_MS = 86400000;

function cleanShare(p) {
  if (!p || typeof p !== 'object' || !isDay(p.date) || !isHex(p.hex)) return null;
  const parts = (Array.isArray(p.parts) ? p.parts : []).slice(0, 8).map(x => ({
    n: lim(x && x.n, 12), h: isHex(x && x.h) ? x.h : '#cccccc', w: Math.max(0, Math.min(1000, +(x && x.w) || 0)), m: lim(x && x.m, 60),
  })).filter(x => x.n && x.w > 0);
  const pl = (Array.isArray(p.pl) ? p.pl : []).slice(0, 6).map(x => ({
    n: lim(x && x.n, 12), l: [0, 1, 2].includes(x && x.l) ? x.l : 1, m: lim(x && x.m, 40), c: isHex(x && x.c) ? x.c : '',
  })).filter(x => x.n);
  if (!parts.length || !pl.length) return null;
  return { date: p.date, hex: p.hex, name: lim(p.name, 40), zh: lim(p.zh, 20), parts, pl, line: lim(p.line, 80) };
}

async function social(path, b, req, env) {
  const db = env.DB;
  if (!db) return bad('db_not_bound', 500);
  await init(db);
  const now = Date.now();
  const one = (q, ...a) => db.prepare(q).bind(...a).first();
  const all = async (q, ...a) => (await db.prepare(q).bind(...a).all()).results || [];
  const run = (q, ...a) => db.prepare(q).bind(...a).run();

  if (path === '/s/register') {
    const nick = lim(b.nick, 20);
    if (!nick) return bad('nick_required');
    const uid = rnd(16, ALPHA.toLowerCase() + '0123456789'), key = rnd(40, ALPHA + ALPHA.toLowerCase() + '23456789');
    for (let i = 0; i < 5; i++) {
      const code = rnd(8, ALPHA);
      try {
        await run('INSERT INTO users(id,key_hash,nick,code,created) VALUES(?,?,?,?,?)', uid, await sha(key), nick, code, now);
        return { status: 200, body: { uid, key, code, nick } };
      } catch (e) { /* code 撞號，重試 */ }
    }
    return bad('try_again', 500);
  }

  // ---- 以下都需要登入 ----
  const m = /^Bearer ([a-z0-9]{16})\.([A-Za-z0-9]{40})$/.exec(req.headers.get('Authorization') || '');
  if (!m) return bad('unauthorized', 401);
  const me = await one('SELECT id,key_hash,nick,code FROM users WHERE id=?', m[1]);
  if (!me || me.key_hash !== await sha(m[2])) return bad('unauthorized', 401);
  const uid = me.id;
  const isFriend = async o => !!(await one('SELECT 1 x FROM friends WHERE a=? AND b=?', uid, o));

  switch (path) {
    case '/s/nick': {
      const nick = lim(b.nick, 20);
      if (!nick) return bad('nick_required');
      await run('UPDATE users SET nick=? WHERE id=?', nick, uid);
      return { status: 200, body: { ok: true, nick } };
    }
    case '/s/newcode': {
      for (let i = 0; i < 5; i++) {
        const code = rnd(8, ALPHA);
        try { await run('UPDATE users SET code=? WHERE id=?', code, uid); return { status: 200, body: { code } }; } catch (e) {}
      }
      return bad('try_again', 500);
    }
    case '/s/lookup': {
      const code = cs(b.code).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      const u = code && await one('SELECT id,nick FROM users WHERE code=?', code);
      if (!u || u.id === uid) return bad('not_found', 404);
      return { status: 200, body: { nick: u.nick, already: await isFriend(u.id) } };
    }
    case '/s/addfriend': {
      const code = cs(b.code).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      const u = code && await one('SELECT id,nick FROM users WHERE code=?', code);
      if (!u) return bad('not_found', 404);
      if (u.id === uid) return bad('self');
      if (await one('SELECT 1 x FROM blocks WHERE (blocker=? AND blocked=?) OR (blocker=? AND blocked=?)', uid, u.id, u.id, uid)) return bad('not_found', 404);
      if (await isFriend(u.id)) return { status: 200, body: { ok: true, nick: u.nick, already: true } };
      await db.batch([
        db.prepare('INSERT OR IGNORE INTO friends(a,b,created) VALUES(?,?,?)').bind(uid, u.id, now),
        db.prepare('INSERT OR IGNORE INTO friends(a,b,created) VALUES(?,?,?)').bind(u.id, uid, now),
      ]);
      return { status: 200, body: { ok: true, nick: u.nick } };
    }
    case '/s/unfriend':
    case '/s/block': {
      const o = cs(b.uid);
      if (!o || o === uid) return bad('bad_request');
      const st = [
        db.prepare('DELETE FROM friends WHERE (a=? AND b=?) OR (a=? AND b=?)').bind(uid, o, o, uid),
        db.prepare('DELETE FROM comments WHERE (owner=? AND peer=?) OR (owner=? AND peer=?)').bind(uid, o, o, uid),
        db.prepare('DELETE FROM sprays WHERE (from_id=? AND to_id=?) OR (from_id=? AND to_id=?)').bind(uid, o, o, uid),
      ];
      if (path === '/s/block') st.push(db.prepare('INSERT OR IGNORE INTO blocks(blocker,blocked) VALUES(?,?)').bind(uid, o));
      await db.batch(st);
      return { status: 200, body: { ok: true } };
    }
    case '/s/report': {
      const o = cs(b.uid);
      if (!o) return bad('bad_request');
      await run('INSERT INTO reports(reporter,target,reason,created) VALUES(?,?,?,?)', uid, o, lim(b.reason, 200), now);
      return { status: 200, body: { ok: true } };
    }
    case '/s/share': {
      const p = cleanShare(b.payload);
      if (!p) return bad('bad_payload');
      await run('INSERT INTO shares(uid,day,payload,updated) VALUES(?,?,?,?) ON CONFLICT(uid,day) DO UPDATE SET payload=excluded.payload, updated=excluded.updated', uid, p.date, JSON.stringify(p), now);
      return { status: 200, body: { ok: true } };
    }
    case '/s/unshare': {
      const day = isDay(b.day) ? b.day : null;
      if (!day) return bad('bad_request');
      await db.batch([
        db.prepare('DELETE FROM shares WHERE uid=? AND day=?').bind(uid, day),
        db.prepare('DELETE FROM comments WHERE owner=? AND day=?').bind(uid, day),
        db.prepare('DELETE FROM sprays WHERE to_id=? AND day=?').bind(uid, day),
      ]);
      return { status: 200, body: { ok: true } };
    }
    case '/s/spray': {
      const o = cs(b.to), day = b.day;
      if (!o || o === uid || !isDay(day)) return bad('bad_request');
      if (!(await isFriend(o))) return bad('not_friend', 403);
      if (!(await one('SELECT 1 x FROM shares WHERE uid=? AND day=?', o, day))) return bad('not_found', 404);
      await run('INSERT OR IGNORE INTO sprays(from_id,to_id,day,created) VALUES(?,?,?,?)', uid, o, day, now);
      return { status: 200, body: { ok: true } };
    }
    case '/s/comment': {
      const owner = cs(b.owner), day = b.day, text = lim(b.text, 200);
      if (!owner || !isDay(day) || !text) return bad('bad_request');
      let peer;
      if (owner === uid) { peer = cs(b.peer); if (!peer || peer === uid) return bad('bad_request'); }
      else peer = uid;
      const other = owner === uid ? peer : owner;
      if (!(await isFriend(other))) return bad('not_friend', 403);
      if (!(await one('SELECT 1 x FROM shares WHERE uid=? AND day=?', owner, day))) return bad('not_found', 404);
      const r = await run('INSERT INTO comments(owner,day,peer,author,text,created) VALUES(?,?,?,?,?,?)', owner, day, peer, uid, text, now);
      return { status: 200, body: { ok: true, id: r.meta && r.meta.last_row_id } };
    }
    case '/s/delcomment': {
      const id = +b.id;
      if (!Number.isInteger(id)) return bad('bad_request');
      await run('DELETE FROM comments WHERE id=? AND (author=? OR owner=?)', id, uid, uid);
      return { status: 200, body: { ok: true } };
    }
    case '/s/delete': {
      await db.batch([
        db.prepare('DELETE FROM comments WHERE owner=? OR peer=? OR author=?').bind(uid, uid, uid),
        db.prepare('DELETE FROM sprays WHERE from_id=? OR to_id=?').bind(uid, uid),
        db.prepare('DELETE FROM shares WHERE uid=?').bind(uid),
        db.prepare('DELETE FROM friends WHERE a=? OR b=?').bind(uid, uid),
        db.prepare('DELETE FROM blocks WHERE blocker=? OR blocked=?').bind(uid, uid),
        db.prepare('DELETE FROM users WHERE id=?').bind(uid),
      ]);
      return { status: 200, body: { ok: true } };
    }
    case '/s/feed': {
      const fr = await all('SELECT u.id uid, u.nick nick FROM friends f JOIN users u ON u.id=f.b WHERE f.a=? ORDER BY u.nick', uid);
      const shares = await all('SELECT s.uid uid, s.day day, s.payload payload, s.updated updated FROM shares s WHERE s.uid IN (SELECT b FROM friends WHERE a=?) AND s.day=(SELECT MAX(day) FROM shares WHERE uid=s.uid)', uid);
      const latest = {};
      for (const s of shares) if (!latest[s.uid]) latest[s.uid] = s;
      const mySprays = new Set((await all("SELECT sp.to_id||'|'||sp.day k FROM sprays sp WHERE sp.from_id=? AND sp.day=(SELECT MAX(day) FROM shares WHERE uid=sp.to_id)", uid)).map(r => r.k));
      const gotSprays = new Set((await all("SELECT sp.from_id||'|'||sp.day k FROM sprays sp WHERE sp.to_id=? AND sp.day=(SELECT MAX(day) FROM shares WHERE uid=sp.from_id)", uid)).map(r => r.k));
      const theirComments = await all('SELECT c.id id, c.owner owner, c.day day, c.author author, c.text text, c.created created FROM comments c WHERE c.peer=? AND c.owner!=? AND c.day=(SELECT MAX(day) FROM shares WHERE uid=c.owner) ORDER BY c.id', uid, uid);
      const friends = fr.map(f => {
        const s = latest[f.uid];
        let share = null, sprayedByMe = false, sprayedMe = false, comments = [];
        if (s) {
          share = { day: s.day, p: JSON.parse(s.payload), updated: s.updated };
          sprayedByMe = mySprays.has(f.uid + '|' + s.day);
          sprayedMe = gotSprays.has(f.uid + '|' + s.day);
          comments = theirComments.filter(c => c.owner === f.uid && c.day === s.day).map(c => ({ id: c.id, mine: c.author === uid, text: c.text, ts: c.created }));
        }
        return { uid: f.uid, nick: f.nick, share, sprayedByMe, sprayedMe, comments };
      });
      // 我自己的最新分享：誰噴了我、各好友的留言串
      const my = await one('SELECT day,payload,updated FROM shares WHERE uid=? ORDER BY day DESC LIMIT 1', uid);
      let mine = null;
      if (my) {
        const sprayers = await all('SELECT u.nick nick FROM sprays s JOIN users u ON u.id=s.from_id WHERE s.to_id=? AND s.day=? AND s.from_id IN (SELECT b FROM friends WHERE a=?) ORDER BY s.created', uid, my.day, uid);
        const cm = await all('SELECT id,peer,author,text,created FROM comments WHERE owner=? AND day=? AND peer IN (SELECT b FROM friends WHERE a=?) ORDER BY id', uid, my.day, uid);
        const nicks = Object.fromEntries(fr.map(f => [f.uid, f.nick]));
        const threads = {};
        for (const c of cm) (threads[c.peer] = threads[c.peer] || { peer: c.peer, nick: nicks[c.peer] || '好友', comments: [] }).comments.push({ id: c.id, mine: c.author === uid, text: c.text, ts: c.created });
        mine = { share: { day: my.day, p: JSON.parse(my.payload), updated: my.updated }, sprayers: sprayers.map(r => r.nick), threads: Object.values(threads) };
      }
      // 最近互動（給紅點與動態）
      const act = [];
      for (const r of await all('SELECT u.nick nick, s.day day, s.created ts FROM sprays s JOIN users u ON u.id=s.from_id WHERE s.to_id=? AND s.from_id IN (SELECT b FROM friends WHERE a=?) ORDER BY s.created DESC LIMIT 20', uid, uid))
        act.push({ t: 'spray', nick: r.nick, day: r.day, ts: r.ts });
      for (const r of await all('SELECT u.nick nick, c.day day, c.text text, c.created ts FROM comments c JOIN users u ON u.id=c.author WHERE (c.owner=? OR c.peer=?) AND c.author!=? AND c.author IN (SELECT b FROM friends WHERE a=?) ORDER BY c.id DESC LIMIT 20', uid, uid, uid, uid))
        act.push({ t: 'comment', nick: r.nick, day: r.day, text: r.text, ts: r.ts });
      act.sort((x, y) => y.ts - x.ts);
      return { status: 200, body: { me: { uid, nick: me.nick, code: me.code }, friends, mine, activity: act.slice(0, 30), now } };
    }
  }
  return bad('not_found', 404);
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    const ok = allowed.includes(origin);
    const cors = ok ? {
      'Access-Control-Allow-Origin': origin,
      'Vary': 'Origin',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    } : {};

    if (req.method === 'OPTIONS') return new Response(null, { status: ok ? 204 : 403, headers: cors });
    if (!ok) return json({ error: 'forbidden_origin' }, 403);
    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);
    let b;
    try { b = await req.json(); } catch (e) { return json({ error: 'bad_request' }, 400, cors); }
    const path = new URL(req.url).pathname;
    if (path.startsWith('/s/')) {
      try {
        const r = await social(path, b && typeof b === 'object' ? b : {}, req, env);
        return json(r.body, r.status, cors);
      } catch (e) { console.error('social error', e && e.stack || e); return json({ error: 'server_error' }, 500, cors); }
    }
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return json({ error: 'server_not_configured' }, 500, cors);
    const str = v => (typeof v === 'string' && v.length > 0 && v.length < 4096 ? v : null);

    try {
      let res;
      if (path === '/token') {
        const code = str(b.code);
        if (!code) return json({ error: 'bad_request' }, 400, cors);
        res = await google(G_TOKEN, {
          code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
          redirect_uri: 'postmessage', grant_type: 'authorization_code',
        });
      } else if (path === '/refresh') {
        const rt = str(b.refresh_token);
        if (!rt) return json({ error: 'bad_request' }, 400, cors);
        res = await google(G_TOKEN, {
          refresh_token: rt, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
          grant_type: 'refresh_token',
        });
      } else if (path === '/revoke') {
        const t = str(b.token);
        if (!t) return json({ error: 'bad_request' }, 400, cors);
        await google(G_REVOKE, { token: t });
        return json({ ok: true }, 200, cors);
      } else {
        return json({ error: 'not_found' }, 404, cors);
      }

      if (!res.ok) {
        return json({ error: res.j.error || 'google_error', error_description: res.j.error_description },
          res.status >= 400 && res.status < 500 ? 400 : 502, cors);
      }
      const { access_token, expires_in, scope, refresh_token } = res.j;
      return json({ access_token, expires_in, scope, refresh_token }, 200, cors);
    } catch (e) {
      return json({ error: 'upstream_unreachable' }, 502, cors);
    }
  },
};
