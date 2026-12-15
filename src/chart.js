// 진료 차트 창: 상담 / 오늘 / 할 일 / 연동 (캐릭터와 따로 움직이는 창)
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
  if (tab) return tab.click();
  if (!document.querySelector(`#tab-${name}`)) return;
  // 탭 버튼 없는 화면 (노션 연결)
  currentTab = name;
  document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
  document.querySelectorAll('.tab-body').forEach((b) => (b.hidden = b.id !== `tab-${name}`));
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
function calHint(cal) {
  if (!cal?.on) return '<div class="empty">캘린더 연동 꺼짐 (K박사 우클릭 → 캘린더 연동)</div>';
  if (cal.error === 'denied') return '<div class="empty">맥이 캘린더를 막아놨다. <button class="text-btn" data-cal="settings">설정 열기</button> → K박사 켜</div>';
  if (cal.error === 'not_mac') return '<div class="empty">캘린더는 맥에서만 된다</div>';
  if (cal.error) return '<div class="empty">캘린더를 못 읽었다. <button class="text-btn" data-cal="retry">다시</button></div>';
  if (cal.loading && !cal.updated) return '<div class="empty">일정 읽는 중…</div>';
  return '<div class="empty">오늘 일정 없음</div>';
}
function ddClass(n) { return n <= 1 ? 'hot' : n <= 3 ? 'warm' : ''; }

function renderToday() {
  const s = Store.get();
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const classes = Store.classesOn(now);
  const tasks = Store.upcomingTasks(7);
  const cal = window.IntState?.calendar;
  const endToday = new Date(now); endToday.setHours(23, 59, 59, 999);
  const events = (cal?.on ? cal.events : []).filter((e) => e.end > now.getTime() - 3600000 && e.start <= endToday.getTime());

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

  const eventRows = events.map((e) => {
    const st = new Date(e.start), en = new Date(e.end);
    const cls = now >= st && now < en ? 'now' : now >= en ? 'past' : '';
    return `<div class="row ${cls}"><span class="dot" style="background:#3b7dd8"></span>
    <span class="main">${esc(e.title)}</span><span class="sub">${e.allDay ? '하루 종일' : `${timeStr(st)}–${timeStr(en)}`}${e.loc ? ' · ' + esc(e.loc) : ''}</span></div>`;
  }).join('');

  $('#todayBox').innerHTML = `
    <div class="sec"><div class="sec-title">📚 오늘 수업 · ${now.getMonth() + 1}/${now.getDate()} (${DAYS[weekday(now)]})</div>
      ${classRows || '<div class="empty">오늘 수업 없음. 그렇다고 놀라는 날은 아니다</div>'}</div>
    <div class="sec"><div class="sec-title">📌 다가오는 마감 (7일)</div>
      ${taskRows || '<div class="empty">급한 마감 없음. 방심은 금물</div>'}</div>
    <div class="sec"><div class="sec-title">🗓 오늘 일정</div>
      ${eventRows || calHint(cal)}</div>`;
}
$('#todayBox').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cal]');
  if (b) { if (b.dataset.cal === 'settings') bridge.calSettings(); else bridge.calRefresh(); return; }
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

/* ───────── 연동 ───────── */
window.IntState = { calendar: { on: false, events: [] }, notion: { connected: false } };
const ERR = {
  denied: '맥이 캘린더 접근을 막았어. 시스템 설정 → 개인정보 보호 및 보안 → 캘린더(또는 자동화)에서 K박사를 켜.',
  not_mac: '맥에서만 돼.', failed: '캘린더를 못 읽었어. 다시 시도해 봐.',
  no_token: '시크릿 키를 넣어.', bad_link: '데이터베이스 링크가 이상해. 데이터베이스 페이지에서 링크 복사한 거 맞아?',
  bad_token: '시크릿 키가 틀렸어.', not_shared: '그 데이터베이스에 통합이 연결 안 돼 있어. 2번 단계 다시 해.',
  rate: '노션이 잠깐 쉬래. 조금 있다 다시.', not_connected: '연결 안 됨',
};
const ago = (t) => { if (!t) return '아직 안 함'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? '방금' : m < 60 ? `${m}분 전` : `${Math.round(m / 60)}시간 전`; };

function renderLink() {
  const n = window.IntState.notion;
  $('#notionOn').hidden = !n.connected;
  $('#notionForm').hidden = n.connected;
  if (n.connected) {
    $('#notionState').textContent = n.lastError ? `⚠️ ${ERR[n.lastError] || n.lastError}` : `✅ "${n.dbTitle}" · 마지막 동기화 ${ago(n.lastSync)}`;
    $('#notionState').classList.toggle('bad', !!n.lastError);
  }
}
function setInt(st) { if (st) window.IntState = st; renderLink(); renderToday(); }

$('#linkBack').addEventListener('click', () => openTab('chat'));

$('#notionForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#notionConnect').disabled = true;
  $('#notionMsg').textContent = '연결하는 중…';
  const r = await bridge.notionConnect($('#notionToken').value, $('#notionLink').value);
  $('#notionConnect').disabled = false;
  if (r.ok) { $('#notionToken').value = ''; $('#notionLink').value = ''; $('#notionMsg').textContent = ''; window.Doc.smug(3000); bridge.relay({ type: 'say', text: '노션 붙였다. 이제 거기서 적어도 내가 다 본다' }); }
  else $('#notionMsg').textContent = `어허. ${ERR[r.error] || r.detail || r.error}`;
  setInt(await bridge.intStatus());
});
$('#notionSync').addEventListener('click', async () => {
  $('#notionState').textContent = '동기화 중…';
  await bridge.notionSync();
  setInt(await bridge.intStatus());
});
$('#notionOff').addEventListener('click', async () => {
  if (!confirm('노션 연결을 끊을까? (양쪽 할 일은 그대로 남아)')) return;
  await bridge.notionDisconnect();
  setInt(await bridge.intStatus());
});

/* ───────── 시작 ───────── */
function renderAll() { renderToday(); renderTodos(); renderLink(); }

(async () => {
  await Store.init();
  window.IntState = (await bridge.intStatus()) || window.IntState;
  bridge.onIntChanged(setInt);
  Store.subscribe(renderAll);
  renderAll();
  const first = location.hash.slice(1);
  if (first) openTab(first); else window.Chat?.opened();
  bridge.onChartShown((tab) => { renderToday(); renderTodos(); if (tab) openTab(tab); else if (currentTab === 'chat') window.Chat?.opened(); });
  setInterval(() => { renderToday(); renderTodos(); }, 30 * 1000);
})();
