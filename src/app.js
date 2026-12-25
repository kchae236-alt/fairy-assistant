// K박사 창: 말풍선, 드래그, 진료 차트 열기, 알림, 잔소리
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
  const now = new Date();
  const h = now.getHours();
  const first = Store.classesOn().find((c) => toMin(c.start) > h * 60 + now.getMinutes());
  const ev = nextEvent();
  if (h >= 6 && h < 11 && first) return `첫 수업이 ${first.start} ${first.course.name}일세. 5분 전엔 앉아 있게`;
  if (ev && ev.start - now < 3 * 3600000) return `${timeStr(new Date(ev.start))}에 ${ev.title} 있네. 잊은 척하지 말게`;
  if (h < 6) return '자네, 지금이 몇 시인지는 알고 있나?';
  if (h < 11) return '이제 일어났나. 해가 중천일세';
  if (h < 14) return '식사는 제때 했나? 대충 때우지 말게';
  if (h < 18) return '오후일세. 오전에 한 건 뭔가?';
  if (h < 22) return '오늘 한 일을 정확히 말해 보게';
  return '내일 1교시는 아니겠지? 이제 자게';
}

const chatter = [
  '자세를 펴게. 거북목 되네', '물 좀 마시게. 커피 말고', '그 창은 닫게. 딴짓하는 거 다 보이네',
  '할 일은 확인했나?', '책상 정리부터 하게', '휴대폰은 내려놓게', '"이따가"는 안 하겠다는 뜻이지',
  '오늘 할 일은 오늘 하게', '내가 몇 번을 말하나', '한 번 누르면 오늘 브리핑을 해 주겠네',
  '내 조언은 원래 유료일세', '나 정도 되는 교수가 챙겨 주는 걸 감사히 여기게', '흠, 오늘도 내 이론이 옳았군',
];
const catTalk = ['뭘 보나. 할 일이나 하게', '심심한 거 아닐세', '쯧, 귀찮게 하는군', '할 말 있으면 정확히 하게', '…칭찬이라면 받아 두지', '내가 좀 천재긴 하지', '이 정도 연구는 아침 먹기 전에 끝내네', '자네는 운이 좋아. 나 같은 교수를 만났으니'];
const tiredTalk = ['…자네 과제 채점하다 기가 다 빨렸네', '오늘은 좀 지치는군…', '연구가 끝이 없네…'];
const shyTalk = ['…뭘 그렇게 보나. 부, 부끄럽게', '흠흠. 아무것도 아닐세', '…칭찬해 달라는 건 아닐세'];
const psychoTalk = ['후후… 마감이 지났는데 아직도 안 했군', '괜찮네… 난 아주 침착하네. 아주.', '자네가 할 때까지 계속 지켜보겠네. 계속.'];
const annoyedTalk = ['…흠. 그게 최선인가?', '내가 같은 말을 몇 번 해야 하나', '자네 때문에 혈압이 오르네'];

const gesaTalk = ['…', '쿵. 쿵. 쿵.', '자네 과제엔 비트가 없군.', '빛은 필요 없네.', '128 BPM으로 일하게.', '침묵도 음악일세.'];
function idleTalk() {
  if (fairy.classList.contains('o-gesa') && Math.random() < 0.6) { say(pick(gesaTalk)); return; }
  const s = Store.get();
  const soon = Store.upcomingTasks(2)[0];
  const left = s.todos.filter((t) => !t.done).length;
  const r = Math.random();
  // 마감 여러 개 넘긴 채 버티면 가끔 화 대신 섬뜩하게
  if (lateItems().length >= 2 && r < 0.3 && !fairy.classList.contains('researching')) { setMood('psycho', 7000); say(pick(psychoTalk)); return; }
  if (fairy.classList.contains('angry') || fairy.classList.contains('researching')) return;
  if (soon && r < 0.3) { say(`${soon.title} ${ddayLabel(dday(soon.due))}일세. 시작은 했나?`); smug(); }
  else if (left >= 6 && r < 0.45) { setMood('annoyed', 6000); say(`할 일이 ${left}개나 쌓였네. 하나도 안 줄었군`); }
  else if (left && r < 0.5) { say(`할 일이 ${left}개 남았네`); smug(); }
  else if (r < 0.05) { setMood('shy', 6000); say(pick(shyTalk)); }
  else if (r < 0.62 && (new Date().getHours() >= 23 || new Date().getHours() < 5)) { setMood('drained', 9000); say(pick(tiredTalk)); }
  else if (r < 0.72) { setMood('annoyed', 5000); say(pick(annoyedTalk)); }
  else if (r < 0.86) { setMood('cat', 10000); say(pick(catTalk)); }
  else say(pick(chatter));
}

/* ───────── 캘린더 일정 (🔗 연동에서 켰을 때) ───────── */
let intState = { calendar: { on: false, events: [] } };
bridge.intStatus().then((st) => { if (st) { intState = st; applyEverytime(st.everytime); } });
bridge.onIntChanged((st) => { if (st) { intState = st; applyEverytime(st.everytime); } });

// 에브리타임 시간표 → 현재 학기 수업으로 반영 (직접 넣은 수업은 그대로 둠)
function applyEverytime(et) {
  if (!et?.connected || !et.subjects?.length) return;
  const s = Store.get();
  if (!s) return setTimeout(() => applyEverytime(et), 500);
  const sem = s.currentSemester;
  const old = s.courses.filter((c) => c.source === 'everytime' && c.semesterId === sem);
  const next = et.subjects.map((x, i) => {
    const prev = old.find((c) => c.name === x.name);
    return { id: prev?.id || U.uid(), semesterId: sem, source: 'everytime', name: x.name, prof: x.prof || '',
      room: x.slots[0]?.room || '', color: prev?.color || U.COLORS[i % U.COLORS.length],
      slots: x.slots.map((t) => ({ day: t.day, start: t.start, end: t.end, room: t.room || '' })) };
  });
  const strip = (l) => JSON.stringify(l.map(({ id, ...r }) => r));
  if (strip(old) === strip(next)) return;
  Store.update((st) => { st.courses = st.courses.filter((c) => !(c.source === 'everytime' && c.semesterId === sem)).concat(next); });
}
const calEvents = () => (intState.calendar?.on ? intState.calendar.events || [] : []);
const nextEvent = () => calEvents().find((e) => !e.allDay && e.start > Date.now());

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
    n.onclick = () => bridge.chartToggle('today');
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

const POSES = ['cross', 'point', 'glasses', 'back', 'poke', 'limp', 'sit', 'tidy', 'boom', 'eat', 'cast'];
const MOODS = ['angry', 'happy', 'cat', 'annoyed', 'drained', 'disgust', 'shy', 'psycho'];
function setPose(p) {
  POSES.forEach((x) => fairy.classList.remove(`pose-${x}`));
  fairy.classList.add(`pose-${p}`);
}
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
let moodTimer;
// 표정 + 포즈: 화남 → 삿대질, 기쁨 → 뒷짐, 고양이 입 → 뒷짐 (가끔 볼 콕)
function setMood(m, ms) {
  clearTimeout(moodTimer);
  fairy.classList.remove(...MOODS);
  if (MOODS.includes(m)) fairy.classList.add(m); else m = null;
  const pose = { angry: 'point', happy: 'back', cat: Math.random() < 0.7 ? 'back' : 'poke', annoyed: 'cross', drained: 'limp', disgust: 'cross', shy: 'poke', psycho: 'back' }[m];
  setPose(fairy.classList.contains('researching') && !m ? 'sit' : pose || (fairy.classList.contains('boom') ? 'boom' : 'cross'));
  if (ms) moodTimer = setTimeout(() => setMood(lateItems().length ? 'angry' : null), ms);
}
// 말할 때 가끔 안경 척
function smug(ms = 4000) {
  if (MOODS.some((c) => fairy.classList.contains(c)) || fairy.classList.contains('researching')) return;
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
      const n = new Notification(SCOLD, { body: `${item.label} — 마감이 지났네. 변명은 듣지 않겠네` });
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
      notify(`📚 ${c.course.name}`, `${left}분 전일세. 아직도 출발 안 했나?${c.course.room ? ` (${c.course.room})` : ''}`, 'timetable');
    }
  }

  for (const e of calEvents()) {
    if (e.allDay) continue;
    const left = Math.round((e.start - now.getTime()) / 60000);
    const k = U.isKutv(e);
    if (k && left > 10 && left <= 30 && once(`event30:${e.title}:${e.start}`)) {
      bridge.comeHere();
      notify(`🎬 KUTV ${e.title}`, `${left}분 뒤일세. 쿠티비 일은 늦으면 안 되네${e.loc ? ` (${e.loc})` : ''}`);
    }
    if (left > 0 && left <= 10 && once(`event:${e.title}:${e.start}`)) {
      if (k) bridge.comeHere();
      notify(`${k ? '🎬 KUTV' : '🗓'} ${e.title}`, `${left}분 전일세. 늦으면 잘못했어 안했어${e.loc ? ` (${e.loc})` : ''}`);
      smug(6000);
    }
  }

  // 마감 임박: 할 일 30분 전, LMS 마감 하루 전·1시간 전 → 박사가 직접 와서 알려줌
  for (const t of Store.get().todos) {
    if (t.done || !t.due) continue;
    const mins = (new Date(t.due) - now) / 60000;
    if (mins > 0 && mins <= 30 && once(`todo30:${t.id}`)) {
      bridge.comeHere();
      notify('💊 마감 임박', `"${t.text}" ${Math.round(mins)}분 남았네. 지금 하게`);
    }
  }
  for (const x of intState.lms?.items || []) {
    const mins = (x.due - now.getTime()) / 60000;
    const label = `${x.course ? `[${x.course}] ` : ''}${x.title}`;
    if (mins > 0 && mins <= 60 && once(`lms1h:${x.uid || x.title}:${x.due}`)) {
      bridge.comeHere(); setMood('annoyed', 6000);
      notify('🎓 LMS 마감 1시간 전', `${label} — 제출은 했나?`);
    } else if (mins > 60 && mins <= 24 * 60 && now.getHours() >= 9 && once(`lms1d:${x.uid || x.title}:${x.due}`)) {
      bridge.comeHere();
      notify('🎓 LMS 마감 내일까지', `${label} — 미리 끝내 두게`);
    }
  }

  for (const t of Store.get().tasks) {
    if (t.done) continue;
    const course = Store.course(t.courseId);
    const label = `${course ? `[${course.name}] ` : ''}${t.title}`;
    const minsLeft = (new Date(t.due) - now) / 60000;
    if (minsLeft > 0 && minsLeft <= 60 && once(`task:${t.id}:1h`)) {
      bridge.comeHere();
      notify(`⏰ ${t.kind} 마감 1시간 전`, `${label} — 지금 안 하면 끝일세`, 'tasks');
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
  if (e.button !== 0 || e.ctrlKey) return; // 우클릭(·ctrl+클릭)은 드래그 아님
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
  if (!moved) onClick();
}

// 한 번 누르면 브리핑, 두 번 누르면 진료 차트 열기/닫기. 너무 많이 누르면 화냄
let clickTimer = null;
const clicks = [];
function onClick() {
  const now = Date.now();
  clicks.push(now);
  while (clicks.length && now - clicks[0] > 4000) clicks.shift();
  if (clicks.length >= 6) { // 4초 안에 6번 이상
    clearTimeout(clickTimer); clickTimer = null;
    clicks.length = 0;
    bridge.briefHide();
    setMood('angry', 6000);
    say(pick(['그만 누르게! 내가 장난감인 줄 아나!', '자네 지금 뭐 하는 건가!', '한 번만 더 누르면 학점에 반영하겠네!']), 6000, true);
    return;
  }
  if (clicks.length === 4) { setMood('annoyed', 4000); say(pick(['…왜 자꾸 누르나', '용건이 있으면 말로 하게']), 4000); }
  if (clickTimer) { // 두 번째 클릭 → 차트
    clearTimeout(clickTimer); clickTimer = null;
    togglePanel();
    return;
  }
  clickTimer = setTimeout(() => { clickTimer = null; $('#bubble').classList.remove('show'); bridge.briefShow(); animate('hop'); }, 280);
}
fairy.addEventListener('pointerup', release);
fairy.addEventListener('lostpointercapture', release);
fairy.addEventListener('contextmenu', (e) => { e.preventDefault(); bridge.showMenu(); });

bridge.onFly(({ flying, walking, dir, researching }) => {
  fairy.classList.toggle('flying', !!flying);
  fairy.classList.toggle('walking', !!walking);
  if (dir) fairy.classList.toggle('face-left', dir < 0);
  fairy.style.setProperty('--tilt', `${walking ? 0 : dir * 10}deg`);
  fairy.style.setProperty('--trail-x', dir < 0 ? '90px' : '-16px');
  if (!!researching !== fairy.classList.contains('researching')) {
    fairy.classList.toggle('researching', !!researching);
    if (researching) {
      setMood(null);
      const kutv = fairy.classList.contains('o-kutv');
      if (fairy.classList.contains('o-gesa')) { say(pick(['…디제잉 중일세. 자네는 과제를 하게.', '이 비트가 끝나기 전에 끝내게.', '쿵. 쿵. …집중.']), 4000); return; }
      say(pick(kutv ? ['컨컴 지키고 있겠네. 자네는 할 일 하게', '…조용히 하게, 송출 중일세', 'PGM 이상 없음. 자네 과제는 이상 있고'] : ['연구 좀 하고 있겠네. 자네는 할 일 하게', '…조용히 하게, 연구 중일세']), 4000);
    }
    else setMood(lateItems().length ? 'angry' : null);
  }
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
  else if (m.type === 'shout') { bridge.comeHere(); say(pick(['어허! 말 조심하게!', '자네 지금 교수한테 무슨 말인가!', '잘못했어 안했어!']), 6000, true); }
  else if (m.type === 'todoDone') {
    const wasAngry = fairy.classList.contains('angry');
    animate(Store.get().todos.some((x) => !x.done) ? 'hop' : 'party');
    if (wasAngry && !lateItems().length) setMood('happy', 4000);
  }
});

/* ───────── 옷 ───────── */
let outfit = null;
const OUTFIT_LINES = { doctor: ['진료 시작하겠네. 증상은 마감 공포증이군', '…의사 박사 아니고 그냥 박사일세. 그래도 처방은 하지', '처방: 지금 당장 과제 시작. 하루 세 번.'], wcoat: ['코트는 교수의 품격일세', '흠, 카멜색이 나한테 어울리는 건 알고 있었네', '목도리는… 누가 떠 준 건 아닐세', '자네도 껴입게. 아프면 과제 연장 안 해 주네'],   gesa: ['…', '어둠 속에서 과제를 하게.', '베이스를 올리게. 마감은 내리지 말고.', '말이 많군. 끄게.'], santa: ['…이게 뭔가. 누가 입혔나', '크리스마스니까 봐주겠네. 사진은 찍지 말게', '쯧. 귀는 왜 달려 있는 건가'], coat: ['…역시 가운이 낫군', '이제야 좀 교수 같군'],
  kutvb: ['KUTV 후리스일세. 촬영장은 춥거든', '검정이 제일 무난하지. 방송국 국룰일세'],
  kutv: ['KUTV 바람막이일세. 방송국 일도 내가 챙기지', '…바람이 차군. 오늘은 촬영 날인가?'], suit: ['학회 발표 날일세. 말 걸지 말게', '흠, 베이지가 어울리는 건 타고나는 걸세'] };
const HAIR_LINES = { kkachi: ['…밤새 연구하면 원래 이렇게 되네', '머리 손질할 시간에 논문을 한 편 더 읽지'], comma: ['흠, 단정하군. 원래 이게 내 스타일일세', '역시 정돈된 머리가 낫지'] };
let hairNow = null;
function applyHair(first) {
  const v = Store.get().hair === 'kkachi' ? 'kkachi' : 'comma';
  if (v === hairNow) return;
  hairNow = v;
  if (first) { fairy.classList.toggle('h-kkachi', v === 'kkachi'); return; }
  // 두 손으로 머리를 슥슥 정리 → 펑 → 새 머리
  clearTimeout(moodTimer);
  fairy.classList.remove(...MOODS);
  setPose('tidy');
  fairy.classList.add('tidying');
  say(v === 'kkachi' ? '흠… 잠깐, 머리 좀 만지겠네' : '잠깐, 머리 좀 정리하겠네', 1800);
  setTimeout(() => { fairy.classList.add('poofing'); fairy.classList.toggle('h-kkachi', v === 'kkachi'); }, 900);
  setTimeout(() => {
    fairy.classList.remove('tidying', 'poofing');
    setPose('glasses');
    say(pick(HAIR_LINES[v]), 5000);
    moodTimer = setTimeout(() => setMood(lateItems().length ? 'angry' : null), 3000);
  }, 1700);
}
// KUTV 옷일 때만 붐마이크 + 이어폰
let gearOn = false;
function applyGear(first) {
  const s = Store.get();
  const masked = !!s.mask && s.outfit === 'gesa';
  if (masked !== fairy.classList.contains('masked')) {
    fairy.classList.toggle('masked', masked);
    if (!first && masked) say(pick(['…', '얼굴은 필요 없네. 결과만 보여 주게.', '빛을 끄게. 내 눈이 비추겠네.']), 5000);
  }
  const on = !!s.boom && (s.outfit === 'kutv' || s.outfit === 'kutvb');
  if (on === gearOn) return;
  gearOn = on;
  fairy.classList.toggle('boom', on);
  if (MOODS.some((c) => fairy.classList.contains(c)) || fairy.classList.contains('researching')) return;
  setPose(on ? 'boom' : 'cross');
  if (!first && on) say(pick(['녹음 들어가네. 조용히 하게', '인터컴 체크. …자네 목소리 말고 마감 소리가 들리는군', '…레벨 괜찮군']), 5000);
}
function applyOutfit(first) {
  let o = ['santa', 'kutv', 'kutvb', 'suit', 'gesa', 'winter', 'wcoat', 'wknit', 'doctor'].includes(Store.get().outfit) ? Store.get().outfit : 'coat';
  if (o === 'winter' || o === 'wknit') o = 'wcoat'; // 겨울옷은 코트 하나만
  applyGear(first);
  if (o === outfit) return;
  fairy.classList.toggle('santa', o === 'santa');
  fairy.classList.toggle('o-kutv', o === 'kutv' || o === 'kutvb');
  fairy.classList.toggle('o-kutvb', o === 'kutvb');
  fairy.classList.toggle('o-suit', o === 'suit');
  fairy.classList.toggle('o-gesa', o === 'gesa');
  fairy.classList.toggle('o-winter', ['winter', 'wcoat', 'wknit'].includes(o));
  fairy.classList.toggle('o-wcoat', o === 'wcoat');
  fairy.classList.toggle('o-doctor', o === 'doctor');
  fairy.classList.toggle('o-wknit', o === 'wknit');
  if (!first) { say(pick(OUTFIT_LINES[o]), 5000); animate('hop'); if (o === 'santa') setMood('cat', 5000); }
  outfit = o;
}

/* ───────── 귤 먹이기 ───────── */
const GYUL_LINES = [
  ['…귤이군. 비타민 C는 두뇌에 좋지', '흠, 제주산인가? 합격일세', '고, 고맙다는 건 아니고… 연구용으로 먹어 두지', '귤 까는 솜씨도 내가 세계 최고일세', '달군. 자네치고는 고르는 눈이 있어'],
  ['자네, 나를 귤로 매수하려는 건가?', '손이 노래지겠군… 그래도 하나만 더 주게', '귤로는 마감이 안 미뤄지네. 알지?'],
  ['그만! 내가 귤인지 귤이 나인지 모르겠네', '…배부르네. 이제 과제나 하게'],
];
const BURGER_LINES = [
  ['햄버거라… 연구자의 완전식품이지. 고맙…지는 않네', '흠, 패티가 두툼하군. 합격일세 🍔', '야식은 몸에 안 좋지만… 이건 연구 에너지일세', '콜라는 없나? …아니, 됐네'],
  ['또 햄버거인가? 자네 나를 살찌워서 뭘 하려는 건가', '…가운 단추가 안 잠기겠군', '패스트푸드도 적당히 하게. 나 말고 자네 말일세'],
  ['그만! 이러다 내가 패티가 되겠네', '…배불러서 연구를 못 하겠군. 자네 책임일세'],
];
const COFFEE_LINES = [
  ['…아메리카노군. 연구자의 혈액이지 ☕', '흠, 샷 추가인가? 자네 센스가 늘었군', '고, 고맙다는 건 아니네. 카페인이 필요했을 뿐이지', '커피 한 잔이면 논문 세 편일세'],
  ['또 커피인가? …심장이 좀 빨리 뛰는군', '자네도 마셨나? 같이 밤새는 건가', '카페인은 마감의 친구지. 자네 마감 말일세'],
  ['눈이… 아주 맑군. 아주. 후후…', '잠이 안 오네. 자네 과제 검사나 해 주지. 전부.'],
];
let eating = false;
// 중계 캐스터 모드: 헤드셋 누르고 주먹 흔들며 실황 중계
const CAST_SCRIPTS = [
  ['자, KUTV 중계석일세! 해설은 세계 최고 천재, K박사!', '오늘의 선수, 자네가 책상 앞에 앉았습니다!', '노트북을 엽니다… 엽니다…!', '들어갑니다아아아! …유튜브로요. 이게 무슨 일입니까!'],
  ['지금 마감까지 남은 시간, 아슬아슬합니다!', '선수 손이 키보드 위에서 멈췄습니다… 멈췄어요…', '아아, 휴대폰을 집어 듭니다! 최악의 플레이!', '해설자로서 한마디 하겠네. 잘못했어 안 했어?'],
  ['경기 종료 3분 전! 과제 제출 버튼으로 향합니다!', '마우스가 움직입니다! 클릭! 클릭!', '제출 완료오오오! 고오오올! 역사적인 순간입니다!', '…흠. 이 정도는 나라면 1분이면 했겠지만 말일세'],
];
let casting = false;
function startCast() {
  if (casting || eating) return;
  casting = true;
  clearTimeout(moodTimer);
  const lines = pick(CAST_SCRIPTS);
  fairy.classList.add('casting');
  setMood('happy', 30000);
  if (!fairy.classList.contains('santa')) setPose('cast');
  lines.forEach((l, k) => setTimeout(() => {
    fairy.classList.toggle('shouting', k % 2 === 0 || /[!！]{1}$/.test(l));
    say(l, 2800, true);
  }, k * 2800));
  setTimeout(() => {
    fairy.classList.remove('casting', 'shouting');
    casting = false;
    setMood(lines.at(-1).includes('잘못') ? 'annoyed' : 'cat', 4000);
  }, lines.length * 2800 + 300);
}

function feedGyul(kind) {
  if (kind === 'cast') return startCast();
  if (kind === 'burger' || kind === 'coffee') return feedFood(kind);
  return feedFood('gyul');
}
function feedFood(kind) {
  if (eating) return;
  eating = true;
  const g = document.getElementById(kind), ny = document.getElementById('nyam');
  ny.textContent = kind === 'coffee' ? '후룩' : '냠';
  const today = new Date().toDateString();
  let cnt = { d: today, n: 0 };
  try { const c = JSON.parse(localStorage.getItem(kind) || '{}'); if (c.d === today) cnt = c; } catch {}
  cnt.n += 1;
  localStorage.setItem(kind, JSON.stringify(cnt));
  clearTimeout(moodTimer);
  const santa = fairy.classList.contains('santa');
  const EAT = ['lift', 'bite1', 'bite2', 'bite3', 'eat-pop', 'eat-gyul', 'eat-burger', 'eat-coffee'];
  const popNyam = () => { ny.classList.remove('pop'); void ny.offsetWidth; ny.classList.add('pop'); };
  if (santa) { // 산타 옷엔 먹는 팔이 없어서 예전처럼 입 앞에 띄움
    g.className = 'gyul drop';
    setTimeout(() => fairy.classList.add('chewing'), 600);
    [900, 1350, 1800].forEach((t, k) => setTimeout(() => { g.className = 'gyul b' + (k + 1); popNyam(); }, t));
  } else {
    setPose('eat');
    fairy.classList.add('eat-' + kind, 'eat-pop');
    // 세 번: 들어 올려 → 한 입(냠) → 내림
    [500, 1150, 1800].forEach((t, k) => {
      setTimeout(() => fairy.classList.add('lift'), t);
      setTimeout(() => { fairy.classList.remove('bite1', 'bite2'); fairy.classList.add('bite' + (k + 1), 'chewing'); popNyam(); }, t + 200);
      if (k < 2) setTimeout(() => fairy.classList.remove('lift'), t + 450);
    });
  }
  setTimeout(() => {
    fairy.classList.remove('chewing', ...EAT);
    g.className = 'gyul';
    const lv = cnt.n >= 6 ? 2 : cnt.n >= 3 ? 1 : 0;
    setMood(lv === 2 ? (kind === 'coffee' ? 'psycho' : 'annoyed') : 'cat', 5000);
    say(kind === 'coffee' ? pick(COFFEE_LINES[lv]) : kind === 'burger' ? pick(BURGER_LINES[lv]) : pick(GYUL_LINES[lv]) + (lv === 0 ? ' 🍊' : ''), 5000);
    eating = false;
  }, santa ? 2200 : 2500);
}
if (bridge.onGyul) bridge.onGyul((k) => feedGyul(k));

/* ───────── 시작 ───────── */


(async () => {
  await Store.init();
  applyOutfit(true); applyHair(true);
  Store.subscribe(() => { applyOutfit(false); applyHair(false); });
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  setTimeout(() => say(greeting()), 800);
  setInterval(idleTalk, 90 * 1000);
  setInterval(checkReminders, 30 * 1000);
  setTimeout(checkReminders, 3000);
})();
