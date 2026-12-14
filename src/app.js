// K박사 창: 말풍선, 드래그, 진료 차트(상담 / 오늘 / 할 일 / 메모), 알림
const $ = (s) => document.querySelector(s);
const { esc, dday, ddayLabel, toMin, timeStr, dateStr, DAYS, weekday, uid } = U;
const bridge = Store.api;
let panelOpen = false;
let currentTab = 'chat';

/* ───────── 말풍선 ───────── */
let bubbleTimer;
function say(text, ms = 5000, angry = false) {
  if (panelOpen) return;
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
  if (fairy.classList.contains('angry') || fairy.classList.contains('cat')) return;
  setPose('glasses');
  clearTimeout(moodTimer);
  moodTimer = setTimeout(() => setMood(lateItems().length ? 'angry' : null), ms);
}

function scold(item) {
  if (panelOpen) return;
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
    if (fairy.classList.contains('angry')) document.querySelector('.tab[data-tab="todo"]').click();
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

/* ───────── 패널 ───────── */
function togglePanel(force) {
  panelOpen = typeof force === 'boolean' ? force : !panelOpen;
  $('#bubble').classList.remove('show');
  bridge.setPanel(panelOpen);
  setTimeout(() => {
    $('#panel').hidden = !panelOpen;
    if (panelOpen) {
      renderToday();
      animate('hop');
      if (currentTab === 'todo') $('#todoInput').focus();
      if (currentTab === 'chat') { window.Chat?.opened(); }
    }
  }, panelOpen ? 60 : 0);
}
bridge.onToggle(() => togglePanel());
$('#closeBtn').addEventListener('click', () => togglePanel(false));
$('#openDash').addEventListener('click', () => bridge.openDash());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panelOpen) togglePanel(false); });

document.querySelectorAll('.tab').forEach((tab) =>
  tab.addEventListener('click', () => {
    currentTab = tab.dataset.tab;
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
    document.querySelectorAll('.tab-body').forEach((b) => (b.hidden = b.id !== `tab-${currentTab}`));
    if (currentTab === 'chat') window.Chat?.opened();
  })
);

/* ───────── 오늘 ───────── */
function ddClass(n) { return n <= 1 ? 'hot' : n <= 3 ? 'warm' : ''; }

function renderToday() {
  const s = Store.get();
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const classes = Store.classesOn(now);
  const tasks = Store.upcomingTasks(7);
  const events = s.events.filter((e) => e.date === dateStr(now)).sort((a, b) => (a.time || '').localeCompare(b.time || ''));

  const classRows = classes.map((c) => {
    const st = toMin(c.start), en = toMin(c.end);
    const cls = nowMin >= st && nowMin < en ? 'now' : nowMin >= en ? 'past' : '';
    return `<div class="row ${cls}" data-go="timetable"><span class="dot" style="background:${c.course.color}"></span>
      <span class="main">${esc(c.course.name)}</span><span class="sub">${c.start}–${c.end}${c.course.room ? ' · ' + esc(c.course.room) : ''}</span></div>`;
  }).join('');

  const taskRows = tasks.map((t) => {
    const c = Store.course(t.courseId); const n = dday(t.due);
    return `<div class="row" data-go="tasks"><span class="dd ${ddClass(n)}">${ddayLabel(n)}</span>
      <span class="main">${c ? `<b>${esc(c.name)}</b> ` : ''}${esc(t.title)}</span><span class="sub">${esc(t.kind)}</span></div>`;
  }).join('');

  const eventRows = events.map((e) => `<div class="row" data-go="calendar"><span class="dot" style="background:${e.color}"></span>
    <span class="main">${esc(e.title)}</span><span class="sub">${e.time || '하루 종일'}</span></div>`).join('');

  $('#todayBox').innerHTML = `
    <div class="sec"><div class="sec-title">📚 오늘 수업 · ${now.getMonth() + 1}/${now.getDate()} (${DAYS[weekday(now)]})</div>
      ${classRows || '<div class="empty">오늘은 수업이 없어요 🌿</div>'}</div>
    <div class="sec"><div class="sec-title">📌 다가오는 마감 (7일)</div>
      ${taskRows || '<div class="empty">급한 마감이 없어요 👍</div>'}</div>
    ${eventRows ? `<div class="sec"><div class="sec-title">🗓 오늘 일정</div>${eventRows}</div>` : ''}`;
}
$('#todayBox').addEventListener('click', (e) => {
  const row = e.target.closest('[data-go]');
  if (row) bridge.openDash(row.dataset.go);
});

/* ───────── 할 일 ───────── */
function renderTodos() {
  const s = Store.get();
  const list = $('#todoList');
  list.innerHTML = '';
  if (!s.todos.length) list.innerHTML = '<li class="empty" style="background:none">처방 없음. …할 일 적어</li>';

  for (const t of s.todos) {
    const li = document.createElement('li');
    const late = !t.done && t.due && new Date(t.due) < new Date();
    li.className = (t.done ? 'done' : '') + (late ? ' late' : '');
    const due = t.due ? `<span class="todo-due">${t.due.slice(0, 10) === dateStr() ? '' : t.due.slice(5, 10).replace('-', '/') + ' '}~${t.due.slice(11)}${late ? ' 지남' : ''}</span>` : '';
    li.innerHTML = `<input type="checkbox" ${t.done ? 'checked' : ''}><span class="todo-text">${esc(t.text)}</span>${due}<button class="del" title="삭제">×</button>`;
    li.querySelector('input').addEventListener('change', (e) => {
      Store.update((st) => { st.todos.find((x) => x.id === t.id).done = e.target.checked; });
      if (e.target.checked) {
        const wasAngry = fairy.classList.contains('angry');
        animate(Store.get().todos.some((x) => !x.done) ? 'hop' : 'party');
        if (wasAngry && !lateItems().length) {
          setMood('happy', 4000);
        }
      }
    });
    li.querySelector('.del').addEventListener('click', () => Store.update((st) => { st.todos = st.todos.filter((x) => x.id !== t.id); }));
    list.append(li);
  }

  const total = s.todos.length;
  const done = s.todos.filter((t) => t.done).length;
  $('#progressBar').style.width = total ? `${(done / total) * 100}%` : '0';
  $('#progressText').textContent = !total ? '할 일 없어? …진짜?'
    : done === total ? `…다 했네. 인정 (${done}/${total})` : `${done}/${total} 했음 · 나머지도 해`;
  $('#todoBadge').textContent = total - done || '';
}

$('#todoForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('#todoInput').value.trim();
  if (!text) return;
  const time = $('#todoTime').value;
  let due = null;
  if (time) {
    const d = new Date();
    const [h, m] = time.split(':').map(Number);
    if (h * 60 + m <= d.getHours() * 60 + d.getMinutes()) d.setDate(d.getDate() + 1); // 이미 지난 시간이면 내일
    due = `${dateStr(d)}T${time}`;
  }
  $('#todoInput').value = '';
  $('#todoTime').value = '';
  Store.update((s) => s.todos.push({ id: uid(), text, done: false, due }));
});
$('#clearDone').addEventListener('click', () => Store.update((s) => { s.todos = s.todos.filter((t) => !t.done); }));

/* ───────── 메모 ───────── */
const fmt = (ts) => { const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()} ${timeStr(d)}`; };
const autosize = (ta) => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };

function renderMemos() {
  const s = Store.get();
  const list = $('#memoList');
  if (list.contains(document.activeElement)) return; // 입력 중엔 다시 그리지 않음
  list.innerHTML = s.memos.length ? '' : '<div class="empty">아직 메모가 없어요 📝</div>';

  for (const m of s.memos) {
    const card = document.createElement('div');
    card.className = `memo c${m.color}`;
    card.innerHTML = `<textarea rows="2" placeholder="여기에 메모하세요…"></textarea>
      <div class="memo-foot"><span>${fmt(m.updated)}</span><button class="del" title="삭제">🗑</button></div>`;
    const ta = card.querySelector('textarea');
    ta.value = m.text;
    ta.addEventListener('input', () => {
      Store.quietSave((st) => { const x = st.memos.find((y) => y.id === m.id); x.text = ta.value; x.updated = Date.now(); });
      card.querySelector('.memo-foot span').textContent = fmt(Date.now());
      autosize(ta);
    });
    card.querySelector('.del').addEventListener('click', () => {
      if (m.text.trim() && !confirm('이 메모를 지울까요?')) return;
      Store.update((st) => { st.memos = st.memos.filter((x) => x.id !== m.id); });
    });
    list.append(card);
    requestAnimationFrame(() => autosize(ta));
  }
}

$('#addMemo').addEventListener('click', () => {
  document.activeElement?.blur();
  Store.update((s) => s.memos.unshift({ id: uid(), text: '', color: Math.floor(Math.random() * 5), updated: Date.now() }));
  $('#memoList textarea')?.focus();
});

/* ───────── 시작 ───────── */
function renderAll() { renderToday(); renderTodos(); renderMemos(); }

window.Doc = { say, setMood, smug, togglePanel, get panelOpen() { return panelOpen; } };
$('#chartDate').textContent = `${new Date().getMonth() + 1}/${new Date().getDate()}`;

(async () => {
  await Store.init();
  Store.subscribe(renderAll);
  renderAll();
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  setTimeout(() => say(greeting()), 800);
  setInterval(() => { if (!panelOpen) idleTalk(); }, 90 * 1000);
  setInterval(() => { checkReminders(); if (panelOpen) { renderToday(); renderTodos(); } }, 30 * 1000);
  setTimeout(checkReminders, 3000);
})();
