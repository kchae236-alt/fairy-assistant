// 맥 캘린더 연동 (구글·iCloud·학교 계정 등 맥 캘린더 앱에 추가된 모든 캘린더)
// osascript(JavaScript for Automation)로 EventKit을 불러 일정을 읽고 넣는다.
// EventKit이 안 되면 캘린더 앱 스크립트로 한 번 더 시도한다.
const { app } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

const EK_SCRIPT = String.raw`
ObjC.import('EventKit');
ObjC.import('Foundation');
function wait(check, sec) {
  const until = $.NSDate.dateWithTimeIntervalSinceNow(sec);
  while (!check() && $.NSDate.date.compare(until) < 0) $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.1));
}
function str(x) { try { const v = ObjC.unwrap(x); return typeof v === 'string' ? v : ''; } catch (e) { return ''; } }
function run(argv) {
  const cmd = argv[0];
  const store = $.EKEventStore.alloc.init;
  let st = $.EKEventStore.authorizationStatusForEntityType(0);
  if (st === 0) {
    let done = false;
    const cb = function () { done = true; };
    if (store.respondsToSelector('requestFullAccessToEventsWithCompletion:')) store.requestFullAccessToEventsWithCompletion(cb);
    else store.requestAccessToEntityTypeCompletion(0, cb);
    wait(function () { return done; }, 120);
    st = $.EKEventStore.authorizationStatusForEntityType(0);
  }
  if (st !== 3) return JSON.stringify({ error: 'denied', status: st });
  if (cmd === 'list') {
    const from = $.NSDate.dateWithTimeIntervalSince1970(Number(argv[1]));
    const to = $.NSDate.dateWithTimeIntervalSince1970(Number(argv[2]));
    const evs = store.eventsMatchingPredicate(store.predicateForEventsWithStartDateEndDateCalendars(from, to, $()));
    const out = [];
    for (let i = 0; i < evs.count; i++) {
      const e = evs.objectAtIndex(i);
      out.push({ title: str(e.title), start: e.startDate.timeIntervalSince1970 * 1000, end: e.endDate.timeIntervalSince1970 * 1000,
        allDay: !!e.allDay, cal: str(e.calendar.title), color: '', loc: str(e.location) });
    }
    return JSON.stringify({ events: out });
  }
  if (cmd === 'add') {
    const a = JSON.parse(argv[1]);
    const cal = store.defaultCalendarForNewEvents;
    if (!cal || cal.isNil()) return JSON.stringify({ error: 'no_calendar' });
    const e = $.EKEvent.eventWithEventStore(store);
    e.setTitle(a.title);
    e.setStartDate($.NSDate.dateWithTimeIntervalSince1970(a.start / 1000));
    e.setEndDate($.NSDate.dateWithTimeIntervalSince1970(a.end / 1000));
    e.setAllDay(!!a.allDay);
    e.setCalendar(cal);
    const err = $();
    const ok = store.saveEventSpanCommitError(e, 0, true, err);
    return JSON.stringify(ok ? { ok: true, cal: str(cal.title) } : { error: 'save_failed' });
  }
  return JSON.stringify({ error: 'bad_cmd' });
}`;

// EventKit이 안 될 때: 캘린더 앱에 직접 묻기 (반복 일정은 첫 회만 보일 수 있음)
const APP_SCRIPT = String.raw`
function run(argv) {
  const Cal = Application('Calendar');
  const wasRunning = Cal.running();
  try { return main(Cal, argv); } finally { if (!wasRunning) { try { Cal.quit(); } catch (e) {} } }
}
function main(Cal, argv) {
  if (argv[0] === 'list') {
    const from = new Date(Number(argv[1]) * 1000), to = new Date(Number(argv[2]) * 1000);
    const out = [];
    Cal.calendars().forEach(function (c) {
      let evs = [];
      try { evs = c.events.whose({ _and: [{ startDate: { _lessThan: to } }, { endDate: { _greaterThan: from } }] })(); } catch (e) { return; }
      evs.forEach(function (e) {
        out.push({ title: e.summary(), start: e.startDate().getTime(), end: e.endDate().getTime(), allDay: e.alldayEvent(), cal: c.name(), color: '', loc: e.location() || '' });
      });
    });
    return JSON.stringify({ events: out });
  }
  if (argv[0] === 'add') {
    const a = JSON.parse(argv[1]);
    const cal = Cal.calendars().filter(function (c) { return c.writable(); })[0];
    if (!cal) return JSON.stringify({ error: 'no_calendar' });
    cal.events.push(Cal.Event({ summary: a.title, startDate: new Date(a.start), endDate: new Date(a.end), alldayEvent: !!a.allDay }));
    return JSON.stringify({ ok: true, cal: cal.name() });
  }
}`;

function scriptFile(name, body) {
  const dir = path.join(app.getPath('userData'), 'scripts');
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, name);
  if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== body) fs.writeFileSync(f, body);
  return f;
}

function osa(name, body, args, timeout = 150000) {
  return new Promise((resolve) => {
    if (process.platform !== 'darwin') return resolve({ error: 'not_mac' });
    execFile('osascript', ['-l', 'JavaScript', scriptFile(name, body), ...args], { timeout, maxBuffer: 20 * 1024 * 1024 }, (err, out, errOut) => {
      if (err) return resolve({ error: /not allowed|-1743|권한/i.test(String(errOut)) ? 'denied' : 'failed', detail: String(errOut || err.message).slice(0, 300) });
      try { resolve(JSON.parse(out)); } catch { resolve({ error: 'failed', detail: String(out).slice(0, 300) }); }
    });
  });
}

// 어느 방법이 통했는지 기억 (ek: EventKit 직접, app: 캘린더 앱에 부탁)
let method = null;
let lastDenied = null; // 'calendar' | 'automation'

// 캘린더 앱 경로는 "자동화" 권한을 묻는다. 막히면 -1743.
async function viaApp(args) {
  const r = await osa('calendar-app.js', APP_SCRIPT, args);
  if (r.error === 'denied') lastDenied = 'automation';
  if (!r.error) method = 'app';
  return r;
}

async function call(args) {
  if (method === 'app') return viaApp(args);
  const r = await osa('calendar-ek.js', EK_SCRIPT, args);
  if (r.error === 'not_mac') return r;
  if (!r.error) { method = 'ek'; lastDenied = null; return r; }
  // 서명 안 된 앱은 osascript의 EventKit 요청이 권한 창 없이 조용히 거절될 때가 많다.
  // 그럴 땐 캘린더 앱에게 대신 물어본다 (처음 한 번 "K박사가 캘린더를 제어하려고 합니다" 창이 뜸).
  console.error('EventKit 안 됨, 캘린더 앱으로 재시도:', r.error, r.status, r.detail || '');
  const r2 = await viaApp(args);
  if (!r2.error) lastDenied = null;
  else if (r2.error !== 'denied' && r.error === 'denied') lastDenied = 'calendar';
  return r2.error && r.error === 'denied' && r2.error !== 'denied' ? r : r2;
}

// from~to (ms) 사이 일정
async function list(fromMs, toMs) {
  const r = await call(['list', String(Math.floor(fromMs / 1000)), String(Math.floor(toMs / 1000))]);
  if (r.events) r.events.sort((a, b) => a.start - b.start);
  return r;
}

async function add({ title, start, end, allDay }) {
  return call(['add', JSON.stringify({ title, start, end, allDay })]);
}

module.exports = { list, add, lastDenied: () => lastDenied };
