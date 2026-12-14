// 진료 차트 창: 상담 / 오늘 / 할 일 / 메모 (캐릭터와 따로 움직이는 창)
const $ = (s) => document.querySelector(s);
const { esc, dday, ddayLabel, toMin, timeStr, dateStr, DAYS, weekday, uid } = U;
const bridge = Store.api;
let currentTab = 'chat';

// 상담 탭(chat.js)이 캐릭터 표정을 바꿀 때 쓰는 통로
window.Doc = {
  setMood: (mood, ms) => bridge.relay({ type: 'mood', mood, ms }),
  smug: (ms) => bridge.relay({ type: 'smug', ms }),
};
$('#chartDate').textContent = `${new Date().getMonth() + 1}/${new Date().getDate()}`;

function openTab(name) {
  const tab = document.querySelector(`.tab[data-tab="${name}"]`);
  if (tab) tab.click();
}
$('#closeBtn').addEventListener('click', () => bridge.chartHide());
$('#openDash').addEventListener('click', () => bridge.openDash());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') bridge.chartHide(); });

document.querySelectorAll('.tab').forEach((tab) =>
  tab.addEventListener('click', () => {
    currentTab = tab.dataset.tab;
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
    document.querySelectorAll('.tab-body').forEach((b) => (b.hidden = b.id !== `tab-${currentTab}`));
    if (currentTab === 'chat') window.Chat?.opened();
    if (currentTab === 'todo') setTimeout(() => $('#todoInput').focus(), 50);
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
      if (e.target.checked) bridge.relay({ type: 'todoDone' });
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

(async () => {
  await Store.init();
  Store.subscribe(renderAll);
  renderAll();
  const first = location.hash.slice(1);
  if (first) openTab(first); else window.Chat?.opened();
  bridge.onChartShown((tab) => { renderToday(); renderTodos(); if (tab) openTab(tab); else if (currentTab === 'chat') window.Chat?.opened(); });
  setInterval(() => { renderToday(); renderTodos(); }, 30 * 1000);
})();
