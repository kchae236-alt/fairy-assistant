// 노션 연동: K박사 할 일 ↔ 노션 데이터베이스 양방향 동기화
// 토큰은 맥 키체인 암호화(safeStorage)로 저장하고 화면 쪽에는 절대 넘기지 않는다.
const { app, safeStorage, net } = require('electron');
const path = require('path');
const fs = require('fs');

const BASE = (process.env.NOTION_BASE || 'https://api.notion.com/').replace(/\/?$/, '/');
const VERSION = '2022-06-28';
const file = (n) => path.join(app.getPath('userData'), n);
const readJson = (n, d) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch { return d; } };
const writeJson = (n, v) => { fs.mkdirSync(app.getPath('userData'), { recursive: true }); fs.writeFileSync(file(n), JSON.stringify(v, null, 1)); };

/* ── 토큰 ── */
function saveToken(token) {
  const sec = readJson('secrets.json', {});
  sec.notion = safeStorage.isEncryptionAvailable()
    ? { enc: safeStorage.encryptString(token).toString('base64') }
    : { plain: token };
  writeJson('secrets.json', sec);
}
function loadToken() {
  const n = readJson('secrets.json', {}).notion;
  if (!n) return null;
  try { return n.enc ? safeStorage.decryptString(Buffer.from(n.enc, 'base64')) : n.plain; } catch { return null; }
}
function clearToken() { const sec = readJson('secrets.json', {}); delete sec.notion; writeJson('secrets.json', sec); }

/* ── API ── */
class NotionError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
async function api(method, p, body, token = loadToken()) {
  if (!token) throw new NotionError('no_token', '토큰 없음');
  const res = await net.fetch(BASE + p, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Notion-Version': VERSION, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = res.status === 401 ? 'bad_token' : res.status === 404 ? 'not_shared' : res.status === 429 ? 'rate' : 'failed';
    throw new NotionError(code, data.message || `HTTP ${res.status}`);
  }
  return data;
}

// 노션 링크나 ID에서 32자리 ID 뽑기
function parseId(s) {
  const m = String(s || '').replace(/-/g, '').match(/([0-9a-f]{32})(?![0-9a-f])/i);
  return m ? m[1] : null;
}

/* ── 연결 ── */
const cfg = () => readJson('notion.json', null); // { dbId, dbTitle, props:{title,done,due}, links:{todoId:{page,hash}}, lastSync, lastError }
const saveCfg = (c) => writeJson('notion.json', c);

function pickProp(props, type, prefer) {
  const names = Object.keys(props).filter((k) => props[k].type === type);
  return names.find((n) => prefer.test(n)) || names[0] || null;
}

async function connect(token, dbLink) {
  token = String(token || '').trim();
  const dbId = parseId(dbLink);
  if (!token) return { ok: false, error: 'no_token' };
  if (!dbId) return { ok: false, error: 'bad_link' };
  try {
    let db = await api('GET', `v1/databases/${dbId}`, null, token);
    const props = db.properties || {};
    const title = pickProp(props, 'title', /.*/);
    let done = pickProp(props, 'checkbox', /완료|done|체크|check/i);
    let due = pickProp(props, 'date', /마감|due|기한|날짜|date/i);
    const add = {};
    if (!done) { done = '완료'; add[done] = { checkbox: {} }; }
    if (!due) { due = '마감'; add[due] = { date: {} }; }
    if (Object.keys(add).length) db = await api('PATCH', `v1/databases/${dbId}`, { properties: add }, token);
    saveToken(token);
    const old = cfg();
    saveCfg({ dbId, dbTitle: (db.title || []).map((t) => t.plain_text).join('') || '제목 없음', props: { title, done, due },
      links: old && old.dbId === dbId ? old.links : {}, lastSync: null, lastError: null });
    return { ok: true, status: status() };
  } catch (e) {
    return { ok: false, error: e.code || 'failed', detail: e.message };
  }
}

function disconnect() { clearToken(); try { fs.unlinkSync(file('notion.json')); } catch {} return status(); }

function status() {
  const c = cfg();
  if (!c || !loadToken()) return { connected: false };
  return { connected: true, dbTitle: c.dbTitle, lastSync: c.lastSync, lastError: c.lastError };
}

/* ── 변환 ── */
const pad = (n) => String(n).padStart(2, '0');
function tzOffset(d) { const o = -d.getTimezoneOffset(); return `${o >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(o) / 60))}:${pad(Math.abs(o) % 60)}`; }
function localDue(iso) { // 노션 날짜 → 'YYYY-MM-DDTHH:MM'
  if (!iso) return null;
  if (!iso.includes('T')) return `${iso}T23:59`;
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function notionDue(due) { // 'YYYY-MM-DDTHH:MM' → 노션 날짜
  if (!due) return null;
  const d = new Date(due);
  return { start: `${due}:00${tzOffset(d)}` };
}
const norm = (t) => ({ text: String(t.text || '').trim(), done: !!t.done, due: t.due || null });
const hash = (t) => JSON.stringify(norm(t));

function fromPage(page, P) {
  const pr = page.properties || {};
  const text = (pr[P.title]?.title || []).map((x) => x.plain_text).join('');
  return { text, done: !!pr[P.done]?.checkbox, due: localDue(pr[P.due]?.date?.start) };
}
function toProps(t, P) {
  return {
    [P.title]: { title: [{ text: { content: t.text.slice(0, 1900) } }] },
    [P.done]: { checkbox: !!t.done },
    [P.due]: { date: notionDue(t.due) },
  };
}

/* ── 동기화 ── */
let running = null;
function sync(getTodos, setTodos) {
  if (!running) running = doSync(getTodos, setTodos).finally(() => { running = null; });
  return running;
}

async function doSync(getTodos, setTodos) {
  const c = cfg();
  if (!c || !loadToken()) return { ok: false, error: 'not_connected' };
  const P = c.props;
  try {
    // 노션 쪽 전부 읽기
    const pages = [];
    let cursor;
    do {
      const r = await api('POST', `v1/databases/${c.dbId}/query`, { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
      pages.push(...r.results.filter((p) => !p.archived && !p.in_trash));
      cursor = r.has_more ? r.next_cursor : null;
    } while (cursor);
    const remote = new Map(pages.map((p) => [p.id, fromPage(p, P)]));

    // 동기화 도중 바뀐 할 일을 덮어쓰지 않게, 계산은 최신 목록에 대해 마지막에 한 번에 적용
    const todos = getTodos().map((t) => ({ ...t }));
    const links = { ...c.links };
    const linkedPages = new Set(Object.values(links).map((l) => l.page));
    const ops = [];
    let out = [];

    for (const t of todos) {
      const l = links[t.id];
      if (!l) { // 새로 만든 할 일 → 노션에 추가
        ops.push(async () => {
          const p = await api('POST', 'v1/pages', { parent: { database_id: c.dbId }, properties: toProps(norm(t), P) });
          links[t.id] = { page: p.id, hash: hash(t) };
        });
        out.push(t);
        continue;
      }
      const r = remote.get(l.page);
      if (!r) { delete links[t.id]; continue; } // 노션에서 지움 → 여기서도 지움
      const localChanged = hash(t) !== l.hash, remoteChanged = hash(r) !== l.hash;
      if (localChanged) { // 둘 다 바뀌면 여기(K박사) 쪽이 이김
        ops.push(async () => { await api('PATCH', `v1/pages/${l.page}`, { properties: toProps(norm(t), P) }); links[t.id] = { page: l.page, hash: hash(t) }; });
        out.push(t);
      } else if (remoteChanged) {
        const merged = { ...t, ...r };
        links[t.id] = { page: l.page, hash: hash(merged) };
        out.push(merged);
      } else out.push(t);
    }
    // 여기서 지운 할 일 → 노션에서 보관(삭제)
    const alive = new Set(todos.map((t) => t.id));
    for (const [id, l] of Object.entries(links)) {
      if (!alive.has(id)) {
        ops.push(async () => { if (remote.has(l.page)) await api('PATCH', `v1/pages/${l.page}`, { archived: true }); delete links[id]; });
      }
    }
    // 노션에서 새로 생긴 항목 → 여기로
    for (const [pid, r] of remote) {
      if (linkedPages.has(pid) || !r.text.trim()) continue;
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      out.push({ id, ...r });
      links[id] = { page: pid, hash: hash(r) };
    }

    for (const op of ops) await op(); // 노션은 초당 3회 제한이 있어 하나씩
    // 동기화 도중 새로 생긴 할 일은 그대로 살림
    // 동기화 도중 새로 생기거나 고친 할 일은 그대로 살리고, 지운 건 다시 살리지 않음
    const latest = new Map(getTodos().map((t) => [t.id, t]));
    const snap = new Map(todos.map((t) => [t.id, t]));
    out = out
      .filter((t) => !snap.has(t.id) || latest.has(t.id))
      .map((t) => (snap.has(t.id) && hash(latest.get(t.id)) !== hash(snap.get(t.id)) ? latest.get(t.id) : t));
    for (const [id, t] of latest) if (!snap.has(id)) out.push(t);
    setTodos(out);
    saveCfg({ ...c, links, lastSync: Date.now(), lastError: null });
    return { ok: true, pulled: remote.size };
  } catch (e) {
    saveCfg({ ...c, lastError: e.code || 'failed' });
    return { ok: false, error: e.code || 'failed', detail: e.message };
  }
}

module.exports = { connect, disconnect, status, sync, _test: { parseId, localDue, notionDue } };
