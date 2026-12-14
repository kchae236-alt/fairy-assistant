// K박사 창: 말풍선, 드래그, 진료 차트(상담 / 오늘 / 할 일 / 메모), 알림
const $ = (s) => document.querySelector(s);
const { esc, dday, ddayLabel, toMin, timeStr, dateStr, DAYS, weekday, uid } = U;
const bridge = Store.api;

/* ───────── 말풍선 ───────── */
let bubbleTimer;
function say(text, ms = 5000, angry = false) {
  const b = $('#bubble');
  b.textContent = text;
  b.classList.toggle('angry', angry);
  b.classList.add('show');
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => b.classList.remove('show'), ms);
}

function greeting() {
  const h = new Date().getHours();
  const first = Store.classesOn().find((c) => toMin(c.start) > h * 60 + new Date().getMinutes());
  if (h >= 6 && h < 11 && first) return `…첫 수업 ${first.start} ${first.course.name}. 늦지 마`;
  if (h < 6) return '…아직도 안 자?';
  if (h < 11) return '…일어났네';
  if (h < 14) return '밥은 먹었냐';
  if (h < 18) return '…할 거 해';
  if (h < 22) return '오늘 한 거 있어?';
  return '…자라 좀';
}

const chatter = ['…', '물 마셔', '할 일 했어?', '나 건드리지 마', '…피곤해', '눌러봐. 차트 나옴', '딴짓하지 마', '…'];
const catTalk = ['…뭘 봐', '심심한 거 아니거든', '…흥', '할 말 있으면 눌러서 해', '…칭찬해도 돼'];

function idleTalk() {
  const s = Store.get();
  const soon = Store.upcomingTasks(2)[0];
  const left = s.todos.filter((t) => !t.done).length;
  const r = Math.random();
  if (fairy.classList.contains('angry')) return;
  if (soon && r < 0.35) { say(`${soon.title} ${ddayLabel(dday(soon.due))}. 알지?`); smug(); }
  else if (left && r < 0.55) { say(`할 일 ${left}개 남았는데`); smug(); }
  else if (r < 0.8) { setMood('cat', 10000); say(pick(catTalk)); }
  else say(pick(chatter));
}

/* ───────── 알림 ───────── */
const notified = JSON.parse(localStorage.getItem('notified') || '{}');
function once(key) {
  if (notified[key]) return false;
  notified[key] = Date.now();
  const keys = Object.keys(notified);
  if (keys.length > 500) keys.sort((a, b) => notified[a] - notified[b]).slice(0, 200).forEach((k) => delete notified[k]);
  localStorage.setItem('notified', JSON.stringify(notified));
  return true;
}

function notify(title, body, page) {
  say(`${title} ${body}`, 8000);
  animate('hop');
  try {
    const n = new Notification(title, { body, silent: false });
    n.onclick = () => bridge.openDash(page);
  } catch {}
}

/* ───────── 혼내기: 일정 안 지키면 ───────── */
const SCOLD = '잘못했어 안했어';
let lastScold = 0;

function lateItems(now = new Date()) {
  const s = Store.get();
  const items = [];
  for (const t of s.todos) if (!t.done && t.due && new Date(t.due) < now) items.push({ key: `todo:${t.id}`, label: t.text });
  for (const t of s.tasks) {
    if (t.done || new Date(t.due) >= now) continue;
    const c = Store.course(t.courseId);
    items.push({ key: `task:${t.id}`, label: `${c ? `[${c.name}] ` : ''}${t.title}` });
  }
  return items;
}

const POSES = ['cross', 'point', 'glasses', 'back', 'v', 'poke'];
function setPose(p) {
  POSES.forEach((x) => fairy.classList.remove(`pose-${x}`));
  fairy.classList.add(`pose-${p}`);
}
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
let moodTimer;
// 표정 + 포즈: 화남 → 삿대질, 기쁨 → 브이, 고양이 입 → 뒷짐 (가끔 브이/볼 콕)
function setMood(m, ms) {
  clearTimeout(moodTimer);
  fairy.classList.remove('angry', 'happy', 'cat');
  if (m) fairy.classList.add(m);
  setPose(m === 'angry' ? 'point' : m === 'happy' ? 'v' : m === 'cat' ? (Math.random() < 0.6 ? 'back' : pick(['v', 'poke'])) : 'cross');
  if (ms) moodTimer = setTimeout(() => setMood(lateItems().length ? 'angry' : null), ms);
}
// 말할 때 가끔 안경 척
function smug(ms = 4000) {
  if (['angry', 'cat', 'happy'].some((c) => fairy.classList.contains(c))) return;
  setPose('glasses');
  clearTimeout(moodTimer);
  moodTimer = setTimeout(() => setMood(lateItems().length ? 'angry' : null), ms);
}

function scold(item) {
  lastScold = Date.now();
  bridge.comeHere();
  setMood('angry', 9000);
  say(SCOLD, 9000, true);
  if (item) {
    try {
      const n = new Notification(SCOLD, { body: `${item.label} — 시간 지났어` });
      n.onclick = () => togglePanel(true);
    } catch {}
  }
}

function checkLate() {
  const late = lateItems();
  if (!late.length) { if (fairy.classList.contains('angry')) setMood(null); return; }
  const fresh = late.find((it) => once(`late:${it.key}`));
  if (fresh) scold(fresh);
  else if (Date.now() - lastScold > 15 * 60 * 1000) scold(); // 안 하면 15분마다 다시
}

function checkReminders() {
  checkLate();
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const today = dateStr(now);

  for (const c of Store.classesOn(now)) {
    const left = toMin(c.start) - nowMin;
    if (left > 0 && left <= 10 && once(`class:${today}:${c.course.id}:${c.start}`)) {
      notify(`📚 ${c.course.name}`, `수업 ${left}분 전이에요!${c.course.room ? ` (${c.course.room})` : ''}`, 'timetable');
    }
  }

  for (const t of Store.get().tasks) {
    if (t.done) continue;
    const course = Store.course(t.courseId);
    const label = `${course ? `[${course.name}] ` : ''}${t.title}`;
    const minsLeft = (new Date(t.due) - now) / 60000;
    if (minsLeft > 0 && minsLeft <= 60 && once(`task:${t.id}:1h`)) {
      notify(`⏰ ${t.kind} 마감 1시간 전`, label, 'tasks');
      continue;
    }
    const d = dday(t.due);
    if ([3, 1, 0].includes(d) && now.getHours() >= 8 && minsLeft > 0 && once(`task:${t.id}:d${d}`)) {
      notify(`📌 ${t.kind} ${ddayLabel(d)}`, `${label} · ${t.due.slice(5, 10).replace('-', '/')} ${t.due.slice(11)}`, 'tasks');
    }
  }
}

/* ───────── 요정: 클릭 / 드래그 / 우클릭 ───────── */
const fairy = $('#fairy');
let pressing = false;

fairy.addEventListener('mouseenter', () => bridge.flyHold(true));
fairy.addEventListener('mouseleave', () => { if (!pressing) bridge.flyHold(false); });

fairy.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  fairy.setPointerCapture(e.pointerId);
  pressing = true;
  fairy.classList.add('dragging');
  bridge.dragStart();
});

async function release() {
  if (!pressing) return;
  pressing = false;
  fairy.classList.remove('dragging');
  const moved = await bridge.dragEnd();
  if (!moved) {
    togglePanel();
  }
}
fairy.addEventListener('pointerup', release);
fairy.addEventListener('lostpointercapture', release);
fairy.addEventListener('contextmenu', (e) => { e.preventDefault(); bridge.showMenu(); });

bridge.onFly(({ flying, dir }) => {
  fairy.classList.toggle('flying', flying);
  fairy.style.setProperty('--tilt', `${dir * 10}deg`);
  fairy.style.setProperty('--trail-x', dir < 0 ? '90px' : '-16px');
});

function animate(cls) {
  fairy.classList.remove('hop', 'party');
  void fairy.offsetWidth;
  fairy.classList.add(cls);
  setTimeout(() => fairy.classList.remove(cls), 1000);
}

/* ───────── 진료 차트 (따로 뜨는 창) ───────── */
function togglePanel(force) {
  $('#bubble').classList.remove('show');
  if (force === true) bridge.chartToggle(fairy.classList.contains('angry') ? 'todo' : 'chat');
  else bridge.chartToggle(fairy.classList.contains('angry') ? 'todo' : undefined);
  animate('hop');
}

// 차트 창에서 오는 신호
bridge.onRelay((m) => {
  if (!m || typeof m !== 'object') return;
  if (m.type === 'mood') setMood(m.mood || null, m.ms);
  else if (m.type === 'smug') smug(m.ms);
  else if (m.type === 'say' && typeof m.text === 'string') say(m.text.slice(0, 80));
  else if (m.type === 'todoDone') {
    const wasAngry = fairy.classList.contains('angry');
    animate(Store.get().todos.some((x) => !x.done) ? 'hop' : 'party');
    if (wasAngry && !lateItems().length) setMood('happy', 4000);
  }
});

/* ───────── 시작 ───────── */


(async () => {
  await Store.init();
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  setTimeout(() => say(greeting()), 800);
  setInterval(idleTalk, 90 * 1000);
  setInterval(checkReminders, 30 * 1000);
  setTimeout(checkReminders, 3000);
})();
