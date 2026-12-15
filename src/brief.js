// 한 번 클릭 브리핑: 오늘 수업 · 일정(KUTV 강조) · 마감 · 할 일을 짧게
const $ = (s) => document.querySelector(s);
const { esc, dday, ddayLabel, toMin, timeStr, dateStr, DAYS, weekday, isKutv } = U;
const bridge = Store.api;
let int = { calendar: { on: false, events: [] }, lms: { items: [] } };
let hideTimer;

function line(icon, main, sub, cls = '') {
  return `<div class="b-row ${cls}"><span class="b-ic">${icon}</span><span class="b-main">${main}</span>${sub ? `<span class="b-sub">${sub}</span>` : ''}</div>`;
}

function render() {
  const s = Store.get();
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const endToday = new Date(now); endToday.setHours(23, 59, 59, 999);
  $('#briefDate').textContent = `${now.getMonth() + 1}/${now.getDate()} (${DAYS[weekday(now)]})`;

  const rows = [];
  const kutv = [];
  for (const c of Store.classesOn(now)) {
    if (toMin(c.end) <= nowMin) continue;
    rows.push({ t: toMin(c.start), html: line('📚', esc(c.course.name), `${c.start}${c.course.room ? ' · ' + esc(c.course.room) : ''}`) });
  }
  for (const e of int.calendar?.on ? int.calendar.events : []) {
    if (e.end <= now.getTime() || e.start > endToday.getTime()) continue;
    const st = new Date(e.start);
    const k = isKutv(e);
    const html = line(k ? '<span class="kutv-tag">KUTV</span>' : '🗓', esc(e.title), e.allDay ? '하루 종일' : timeStr(st), k ? 'kutv' : '');
    (k ? kutv : rows).push({ t: e.allDay ? -1 : st.getHours() * 60 + st.getMinutes(), html });
  }
  rows.sort((a, b) => a.t - b.t);

  const dues = [];
  for (const x of int.lms?.items || []) {
    if (x.due <= now.getTime() || x.due - now.getTime() > 2 * 86400000) continue;
    const d = new Date(x.due);
    dues.push({ at: x.due, html: line('🎓', `${x.course ? `<b>${esc(x.course)}</b> ` : ''}${esc(x.title)}`, `${ddayLabel(dday(dateStr(d)))} ${x.allDay ? '' : timeStr(d)}`, 'due') });
  }
  for (const t of Store.upcomingTasks(1)) {
    const c = Store.course(t.courseId);
    dues.push({ at: new Date(t.due).getTime(), html: line('📌', `${c ? `<b>${esc(c.name)}</b> ` : ''}${esc(t.title)}`, ddayLabel(dday(t.due)), 'due') });
  }
  for (const t of s.todos) {
    if (t.done || !t.due) continue;
    const at = new Date(t.due).getTime();
    if (at - now.getTime() > 86400000) continue;
    dues.push({ at, html: line('💊', esc(t.text), at < now.getTime() ? '지났네' : `~${t.due.slice(11)}`, at < now.getTime() ? 'late' : 'due') });
  }
  dues.sort((a, b) => a.at - b.at);
  const left = s.todos.filter((t) => !t.done).length;

  const late = dues.some((d) => d.html.includes('b-row late'));
  $('#briefSay').textContent = late ? '자네, 마감 지난 게 있네. 지금 당장 처리하게.'
    : dues.length ? `오늘·내일 마감이 ${dues.length}개 있네. 미루지 말게.`
    : rows.length || kutv.length ? '오늘 일정일세. 늦지 않도록 하게.'
    : '오늘은 비교적 한가하군. 그렇다고 놀라는 뜻은 아닐세.';

  let html = '';
  if (kutv.length) html += `<div class="b-sec">🎬 쿠티비</div>${kutv.map((r) => r.html).join('')}`;
  html += `<div class="b-sec">오늘 일정</div>${rows.map((r) => r.html).join('') || '<div class="b-empty">남은 수업·일정 없음</div>'}`;
  if (dues.length) html += `<div class="b-sec">마감 임박</div>${dues.slice(0, 6).map((d) => d.html).join('')}`;
  html += `<div class="b-sec">할 일</div><div class="b-empty">${left ? `남은 할 일 ${left}개` : '남은 할 일 없음'}</div>`;
  $('#briefBody').innerHTML = html;
  requestAnimationFrame(() => bridge.briefResize($('#brief').offsetHeight + 16));
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => bridge.briefHide(), 12000);
}

document.addEventListener('click', () => bridge.briefHide());
(async () => {
  await Store.init();
  int = (await bridge.intStatus()) || int;
  bridge.onIntChanged((st) => { if (st) int = st; });
  Store.subscribe(render);
  bridge.onBriefRefresh(async () => { int = (await bridge.intStatus()) || int; render(); });
  render();
})();
