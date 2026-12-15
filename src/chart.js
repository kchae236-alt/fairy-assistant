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
  if (cal.error === 'denied') return cal.denyKind === 'automation'
    ? '<div class="empty">맥이 캘린더 앱 연결을 막아 두었네. <button class="text-btn" data-cal="settings">설정 열기</button> → 자동화 → K박사 아래 "캘린더"를 켜게</div>'
    : '<div class="empty">맥이 캘린더를 막아 두었네. <button class="text-btn" data-cal="settings">설정 열기</button> → K박사를 켜게</div>';
  if (cal.error === 'not_mac') return '<div class="empty">캘린더는 맥에서만 되네</div>';
  if (cal.error) return '<div class="empty">캘린더를 못 읽었네. <button class="text-btn" data-cal="retry">다시</button></div>';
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

  const lmsItems = (window.IntState?.lms?.items || []).filter((x) => x.due > now.getTime() && x.due - now.getTime() < 7 * 86400000);
  const lmsRows = lmsItems.map((x) => {
    const n = dday(dateStr(new Date(x.due)));
    const d = new Date(x.due);
    return `<div class="row"><span class="dd ${ddClass(n)}">${ddayLabel(n)}</span>
      <span class="main">${x.course ? `<b>${esc(x.course)}</b> ` : ''}${esc(x.title)}</span><span class="sub">${d.getMonth() + 1}/${d.getDate()}${x.allDay ? '' : ' ' + timeStr(d)}</span></div>`;
  }).join('');
  const taskRows = lmsRows + tasks.map((t) => {
    const c = Store.course(t.courseId); const n = dday(t.due);
    return `<div class="row" data-go="tasks"><span class="dd ${ddClass(n)}">${ddayLabel(n)}</span>
      <span class="main">${c ? `<b>${esc(c.name)}</b> ` : ''}${esc(t.title)}</span><span class="sub">${esc(t.kind)}</span></div>`;
  }).join('');

  const eventRows = events.map((e) => {
    const st = new Date(e.start), en = new Date(e.end);
    const cls = now >= st && now < en ? 'now' : now >= en ? 'past' : '';
    const k = U.isKutv(e);
    return `<div class="row ${cls}${k ? ' kutv' : ''}">${k ? '<span class="kutv-tag">KUTV</span>' : '<span class="dot" style="background:#3b7dd8"></span>'}
    <span class="main">${esc(e.title)}</span><span class="sub">${e.allDay ? '하루 종일' : `${timeStr(st)}–${timeStr(en)}`}${e.loc ? ' · ' + esc(e.loc) : ''}</span></div>`;
  }).join('');

  $('#todayBox').innerHTML = `
    <div class="sec"><div class="sec-title">📚 오늘 수업 · ${now.getMonth() + 1}/${now.getDate()} (${DAYS[weekday(now)]})</div>
      ${classRows || '<div class="empty">오늘 수업 없음. 그렇다고 노는 날은 아닐세</div>'}</div>
    <div class="sec"><div class="sec-title">📌 다가오는 마감 (7일)</div>
      ${taskRows || '<div class="empty">급한 마감 없음. 방심은 금물일세</div>'}</div>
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
  if (!s.todos.length) list.innerHTML = '<li class="empty" style="background:none">처방 없음. 할 일을 적게</li>';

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
  $('#progressText').textContent = !total ? '할 일이 없다고? …정말인가?'
    : done === total ? `…다 했군. 인정하지 (${done}/${total})` : `${done}/${total} 했군 · 나머지도 하게`;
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
window.IntState = { calendar: { on: false, events: [] }, notion: { connected: false }, lms: { connected: false, items: [] }, everytime: { connected: false } };
const ERR = {
  denied: '맥이 캘린더를 막아 두었네. 시스템 설정 → 개인정보 보호 및 보안 → 캘린더에서 K박사를 켜게.',
  not_mac: '맥에서만 되네.', failed: '캘린더를 못 읽었네. 다시 해 보게.',
  no_token: '시크릿 키를 넣게.', bad_link: '데이터베이스 링크가 이상하군. 데이터베이스 페이지에서 복사한 게 맞나?',
  bad_token: '시크릿 키가 틀렸네.', not_shared: '그 데이터베이스에 통합이 연결 안 되어 있네. 2번 단계를 다시 하게.',
  rate: '노션이 잠시 쉬라는군. 조금 있다 다시 하게.', not_connected: '연결 안 됨',
  bad_url: '주소가 틀렸네. 캘린더 피드 주소를 통째로 복사해 오게.', not_ics: '그건 캘린더 피드 주소가 아닐세.',
  bad_et: 'everytime.kr/@… 으로 된 시간표 공유 링크를 넣게.',
  private: '시간표를 못 읽었네. 공개 범위를 "전체 공개"로 바꿨나?', empty: '시간표가 비어 있군. 이번 학기 시간표가 맞나?',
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
function renderLms() {
  const l = window.IntState.lms || { connected: false, items: [] };
  $('#lmsOn').hidden = !l.connected;
  $('#lmsForm').hidden = l.connected;
  if (l.connected) {
    const left = l.items.filter((x) => x.due > Date.now()).length;
    $('#lmsState').textContent = l.error ? `⚠️ ${ERR[l.error] || l.error}` : `✅ 다가오는 마감 ${left}개 · ${ago(l.updated)}`;
    $('#lmsState').classList.toggle('bad', !!l.error);
  }
}
$('#lmsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#lmsConnect').disabled = true;
  $('#lmsMsg').textContent = '읽는 중…';
  const r = await bridge.lmsConnect($('#lmsUrl').value);
  $('#lmsConnect').disabled = false;
  if (r.ok) { $('#lmsUrl').value = ''; $('#lmsMsg').textContent = ''; bridge.relay({ type: 'say', text: 'LMS 연결했네. 이제 마감은 내가 챙기겠네' }); }
  else $('#lmsMsg').textContent = `어허. ${ERR[r.error] || r.detail || r.error}`;
  setInt(await bridge.intStatus());
});
$('#lmsRefresh').addEventListener('click', async () => { $('#lmsState').textContent = '읽는 중…'; await bridge.lmsRefresh(); setInt(await bridge.intStatus()); });
$('#lmsOff').addEventListener('click', async () => { if (!confirm('LMS 연결을 끊겠나?')) return; await bridge.lmsDisconnect(); setInt(await bridge.intStatus()); });

function renderEt() {
  const t = window.IntState.everytime || { connected: false };
  $('#etOn').hidden = !t.connected;
  $('#etForm').hidden = t.connected;
  if (t.connected) {
    $('#etState').textContent = t.error ? `⚠️ ${ERR[t.error] || t.error}` : `✅ ${t.year || ''}${t.semester ? `-${t.semester}학기` : ''} 수업 ${t.subjects.length}개 · ${ago(t.updated)}`;
    $('#etState').classList.toggle('bad', !!t.error);
  }
}
$('#etForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#etConnect').disabled = true;
  $('#etMsg').textContent = '읽는 중…';
  const r = await bridge.etConnect($('#etUrl').value);
  $('#etConnect').disabled = false;
  if (r.ok) { $('#etUrl').value = ''; $('#etMsg').textContent = ''; bridge.relay({ type: 'say', text: `시간표 받았네. 수업 ${r.subjects.length}개. 지각하면 알지?` }); }
  else $('#etMsg').textContent = `어허. ${ERR[r.error === 'bad_url' ? 'bad_et' : r.error] || r.detail || r.error}`;
  setInt(await bridge.intStatus());
});
$('#etRefresh').addEventListener('click', async () => { $('#etState').textContent = '읽는 중…'; await bridge.etRefresh(); setInt(await bridge.intStatus()); });
$('#etOff').addEventListener('click', async () => { if (!confirm('에브리타임 연결을 끊겠나? 받아온 수업도 지워지네.')) return; await bridge.etDisconnect(); setInt(await bridge.intStatus()); });

function setInt(st) { if (st) window.IntState = st; renderLink(); renderLms(); renderEt(); renderToday(); }

$('#linkBack').addEventListener('click', () => openTab('chat'));

$('#notionForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#notionConnect').disabled = true;
  $('#notionMsg').textContent = '연결하는 중…';
  const r = await bridge.notionConnect($('#notionToken').value, $('#notionLink').value);
  $('#notionConnect').disabled = false;
  if (r.ok) { $('#notionToken').value = ''; $('#notionLink').value = ''; $('#notionMsg').textContent = ''; window.Doc.smug(3000); bridge.relay({ type: 'say', text: '노션을 붙였네. 이제 거기 적어도 내가 다 보겠네' }); }
  else $('#notionMsg').textContent = `어허. ${ERR[r.error] || r.detail || r.error}`;
  setInt(await bridge.intStatus());
});
$('#notionSync').addEventListener('click', async () => {
  $('#notionState').textContent = '동기화 중…';
  await bridge.notionSync();
  setInt(await bridge.intStatus());
});
$('#notionOff').addEventListener('click', async () => {
  if (!confirm('노션 연결을 끊겠나? (양쪽 할 일은 그대로 남네)')) return;
  await bridge.notionDisconnect();
  setInt(await bridge.intStatus());
});

/* ───────── 시작 ───────── */
function renderAll() { renderToday(); renderTodos(); renderLink(); renderLms(); renderEt(); }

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
