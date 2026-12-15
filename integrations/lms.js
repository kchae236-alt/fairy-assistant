// LMS 연동: 캔버스(고려대 LMS 등)의 "캘린더 피드" 주소(.ics)를 받아 과제·시험 마감을 읽는다.
// 피드 주소는 비밀번호처럼 다룬다 (맥 키체인 암호화로 저장, 화면에는 안 넘김).
const { app, safeStorage, net } = require('electron');
const path = require('path');
const fs = require('fs');

const file = () => path.join(app.getPath('userData'), 'lms.json');
const read = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return null; } };
const write = (v) => fs.writeFileSync(file(), JSON.stringify(v));

function saveUrl(url) {
  const enc = safeStorage.isEncryptionAvailable() ? { enc: safeStorage.encryptString(url).toString('base64') } : { plain: url };
  write({ ...enc, items: [], updated: null, error: null });
}
function loadUrl() {
  const c = read();
  if (!c) return null;
  try { return c.enc ? safeStorage.decryptString(Buffer.from(c.enc, 'base64')) : c.plain; } catch { return null; }
}

/* ── .ics 해석 ── */
function unfold(text) { return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, ''); }
const unesc = (v) => v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
function parseDate(val, params) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(val.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, se, z] = m;
  if (!h) return { ms: new Date(+y, mo - 1, +d, 23, 59).getTime(), allDay: true }; // 날짜만 있으면 그날 밤까지
  if (z) return { ms: Date.UTC(+y, mo - 1, +d, +h, +mi, +(se || 0)), allDay: false };
  return { ms: new Date(+y, mo - 1, +d, +h, +mi, +(se || 0)).getTime(), allDay: false }; // TZID는 맥 시간대로 봄
}
function parseIcs(text) {
  const out = [];
  let cur = null;
  for (const line of unfold(text).split('\n')) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') { if (cur && cur.title && cur.due) out.push(cur); cur = null; continue; }
    if (!cur) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const [name, ...params] = line.slice(0, i).split(';');
    const val = line.slice(i + 1);
    if (name === 'SUMMARY') cur.title = unesc(val);
    else if (name === 'DTSTART' && !cur.due) { const d = parseDate(val, params); if (d) { cur.due = d.ms; cur.allDay = d.allDay; } }
    else if (name === 'DTEND') { const d = parseDate(val, params); if (d && !d.allDay) cur.end = d.ms; }
    else if (name === 'URL') cur.url = val.trim();
    else if (name === 'UID') cur.uid = val.trim();
  }
  for (const e of out) {
    // 캔버스 제목: "과제 이름 [과목]"
    const m = /^(.*)\s\[([^\]]+)\]\s*$/.exec(e.title);
    if (m) { e.title = m[1].trim(); e.course = m[2].trim(); }
  }
  return out;
}

function validUrl(u) {
  try {
    const x = new URL(String(u).trim().replace(/^webcal:/i, 'https:'));
    return x.protocol === 'https:' || (process.env.LMS_ALLOW_HTTP && x.protocol === 'http:') ? x.toString() : null;
  } catch { return null; }
}

async function fetchItems(url) {
  const res = await net.fetch(url, { cache: 'no-store' });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { code: res.status === 401 || res.status === 403 || res.status === 404 ? 'bad_url' : 'failed' });
  const text = await res.text();
  if (!text.includes('BEGIN:VCALENDAR')) throw Object.assign(new Error('캘린더 피드가 아님'), { code: 'not_ics' });
  const from = Date.now() - 2 * 86400000, to = Date.now() + 45 * 86400000;
  return parseIcs(text).filter((e) => e.due >= from && e.due <= to).sort((a, b) => a.due - b.due).slice(0, 200);
}

async function connect(rawUrl) {
  const url = validUrl(rawUrl);
  if (!url) return { ok: false, error: 'bad_url' };
  try {
    const items = await fetchItems(url);
    saveUrl(url);
    write({ ...read(), items, updated: Date.now(), error: null });
    return { ok: true };
  } catch (e) { return { ok: false, error: e.code || 'failed', detail: e.message }; }
}

async function refresh() {
  const url = loadUrl();
  if (!url) return status();
  const c = read();
  try { write({ ...c, items: await fetchItems(url), updated: Date.now(), error: null }); }
  catch (e) { write({ ...c, error: e.code || 'failed' }); }
  return status();
}

function disconnect() { try { fs.unlinkSync(file()); } catch {} return status(); }

function status() {
  const c = read();
  if (!c || !loadUrl()) return { connected: false, items: [] };
  return { connected: true, items: c.items || [], updated: c.updated, error: c.error };
}

module.exports = { connect, refresh, disconnect, status, _test: { parseIcs, validUrl } };
