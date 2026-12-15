// 에브리타임 시간표 연동 (비공식)
// 에브리타임은 공개 API가 없어서, 사용자가 "공개"로 설정한 시간표의 공유 링크(everytime.kr/@…)를
// 에브리타임 웹이 쓰는 주소로 읽어온다. 에브리타임이 이 방식을 바꾸면 끊길 수 있다.
// 로그인 정보는 받지 않는다.
const { app } = require('electron');
const path = require('path');
const fs = require('fs');

const BASE = process.env.EVERYTIME_BASE || 'https://api.everytime.kr';
const file = () => path.join(app.getPath('userData'), 'everytime.json');
const read = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return null; } };
const write = (v) => fs.writeFileSync(file(), JSON.stringify(v));

function parseId(input) {
  const s = String(input || '').trim();
  const m = /everytime\.kr\/@([A-Za-z0-9_-]+)/.exec(s) || /^@?([A-Za-z0-9_-]{6,})$/.exec(s);
  return m ? m[1] : null;
}

const attr = (tag, name) => { const m = new RegExp(name + '="([^"]*)"').exec(tag); return m ? m[1] : ''; };
const unxml = (v) => v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const hhmm = (n) => { const m = Number(n) * 5; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

// 응답 XML → [{name, prof, slots:[{day(0=월), start, end, room}]}]
function parseTable(xml) {
  const table = /<table\b([^>]*)>/.exec(xml);
  const subjects = [];
  for (const m of xml.matchAll(/<subject\b[^>]*>([\s\S]*?)<\/subject>/g)) {
    const body = m[1];
    const name = unxml(attr(/<name\b[^>]*>/.exec(body)?.[0] || '', 'value'));
    const prof = unxml(attr(/<professor\b[^>]*>/.exec(body)?.[0] || '', 'value'));
    const slots = [];
    for (const d of body.matchAll(/<data\b[^>]*\/?>/g)) {
      const day = Number(attr(d[0], 'day')), st = attr(d[0], 'starttime'), en = attr(d[0], 'endtime');
      if (Number.isFinite(day) && st && en) slots.push({ day, start: hhmm(st), end: hhmm(en), room: unxml(attr(d[0], 'place')) });
    }
    if (name && slots.length) subjects.push({ name, prof, slots });
  }
  return { year: table ? attr(table[0], 'year') : '', semester: table ? attr(table[0], 'semester') : '', subjects };
}

async function fetchTable(id) {
  // Electron net은 Origin·Referer 헤더를 막아서 Node fetch를 쓴다
  const res = await fetch(`${BASE}/find/timetable/table/friend`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      Accept: '*/*', Origin: 'https://everytime.kr', Referer: 'https://everytime.kr/',
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
    },
    body: `identifier=${encodeURIComponent(id)}&friendInfo=true`,
  });
  if (!res.ok) throw Object.assign(new Error('http ' + res.status), { code: 'failed' });
  const text = await res.text();
  if (!/<table\b/.test(text)) throw Object.assign(new Error('no table'), { code: 'private' });
  return parseTable(text);
}

async function connect(input) {
  const id = parseId(input);
  if (!id) return { ok: false, error: 'bad_url' };
  try {
    const t = await fetchTable(id);
    if (!t.subjects.length) return { ok: false, error: 'empty' };
    write({ id, table: t, updated: Date.now(), error: null });
    return { ok: true, ...status() };
  } catch (e) {
    return { ok: false, error: e.code || 'failed', detail: e.message };
  }
}

async function refresh() {
  const c = read();
  if (!c?.id) return status();
  try {
    const t = await fetchTable(c.id);
    if (t.subjects.length) write({ ...c, table: t, updated: Date.now(), error: null });
    else write({ ...c, error: 'empty' });
  } catch (e) { write({ ...c, error: e.code || 'failed' }); }
  return status();
}

function disconnect() { try { fs.unlinkSync(file()); } catch {} return status(); }

function status() {
  const c = read();
  if (!c?.id) return { connected: false };
  return { connected: true, subjects: c.table?.subjects || [], year: c.table?.year, semester: c.table?.semester, updated: c.updated, error: c.error };
}

module.exports = { connect, refresh, disconnect, status, _test: { parseId, parseTable } };
