// 두 창(요정, 수첩)이 함께 쓰는 데이터 저장소 + 공용 도우미
(() => {
  const fallbackKey = 'fairy-state';
  const api = window.api || {
    load: async () => JSON.parse(localStorage.getItem(fallbackKey) || '{}'),
    save: (s) => localStorage.setItem(fallbackKey, JSON.stringify(s)),
    onChanged() {}, setPanel() {}, dragStart() {}, dragEnd: async () => false, flyHold() {}, showMenu() {}, onToggle() {},
    openDash() {}, onGoto() {}, claudeAsk: async () => ({ ok: false, error: 'not_installed' }), onClaudeDelta() {}, claudeLogin: async () => false, onFly() {}, onGyul() {}, comeHere() {}, exportData() {}, importData() {},
    chartToggle() {}, chartHide() {}, onChartShown() {}, relay() {}, onRelay() {},
    intStatus: async () => ({ calendar: { on: false, events: [] }, notion: { connected: false }, lms: { connected: false, items: [] } }), onIntChanged() {},
    calEnable: async () => ({}), calRefresh: async () => ({}), calSettings() {}, calAdd: async () => ({ error: 'off' }),
    notionConnect: async () => ({ ok: false, error: 'failed' }), notionDisconnect: async () => ({}), notionSync: async () => ({}), lmsConnect: async () => ({ ok: false, error: 'failed' }), lmsDisconnect: async () => ({}), lmsRefresh: async () => ({}), etConnect: async () => ({ ok: false, error: 'failed' }), etDisconnect: async () => ({}), etRefresh: async () => ({}),
    briefShow() {}, briefHide() {}, briefResize() {}, onBriefRefresh() {},
  };

  const pad = (n) => String(n).padStart(2, '0');
  const dateStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const timeStr = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const monthStr = (d = new Date()) => dateStr(d).slice(0, 7);
  const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const weekday = (d = new Date()) => (d.getDay() + 6) % 7; // 0=월 … 6=일
  const DAYS = ['월', '화', '수', '목', '금', '토', '일'];

  function defaultSemesterName(d = new Date()) {
    const m = d.getMonth() + 1;
    if (m === 1) return `${d.getFullYear() - 1}년 2학기`;
    return `${d.getFullYear()}년 ${m >= 2 && m <= 7 ? 1 : 2}학기`;
  }

  // 마감까지 남은 "날짜" 수 (시간 무시)
  function dday(due) {
    const a = parseDate(dateStr()); const b = parseDate(due.slice(0, 10));
    return Math.round((b - a) / 86400000);
  }
  const ddayLabel = (n) => (n === 0 ? 'D-DAY' : n > 0 ? `D-${n}` : `D+${-n}`);
  const won = (n) => `${Math.round(n).toLocaleString('ko-KR')}원`;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // 쿠티비(KUTV) 일정인지
  const isKutv = (e) => /kutv|쿠티비|ku\s?tv/i.test(`${e.title || ''} ${e.cal || ''}`);
  const COLORS = ['#ffb3cf', '#a6dcff', '#a8e6c4', '#ffd98a', '#cdb8ff', '#ffc3a0', '#9fe3e0', '#f5b8f0'];

  function defaults() {
    const semId = uid();
    return {
      version: 2,
      memos: [], todos: [],
      semesters: [{ id: semId, name: defaultSemesterName() }],
      currentSemester: semId,
      courses: [], tasks: [], notes: [], events: [], money: [],
      budgets: {}, defaultBudget: 500000,
    };
  }

  let state = null;
  const listeners = new Set();
  const emit = (remote = false) => listeners.forEach((fn) => fn(state, remote));

  function normalize(raw) {
    const d = defaults();
    const s = { ...d, ...raw };
    for (const k of ['memos', 'todos', 'courses', 'tasks', 'notes', 'events', 'money']) if (!Array.isArray(s[k])) s[k] = [];
    if (!Array.isArray(s.semesters) || !s.semesters.length) { s.semesters = d.semesters; s.currentSemester = d.currentSemester; }
    if (!s.semesters.some((x) => x.id === s.currentSemester)) s.currentSemester = s.semesters[s.semesters.length - 1].id;
    return s;
  }

  const Store = {
    api,
    async init() {
      state = normalize(await api.load());
      api.onChanged((s) => { state = normalize(s); emit(true); });
      return state;
    },
    get: () => state,
    subscribe: (fn) => listeners.add(fn),
    // 상태를 바꾸고 저장 + 다시 그리기
    update(mutator) {
      mutator(state);
      api.save(state);
      emit();
    },
    // 다시 그리지 않고 저장만 (타이핑 중인 입력칸 유지용)
    quietSave(mutator) {
      mutator(state);
      api.save(state);
    },

    // ── 조회 도우미 ──
    courses: () => state.courses.filter((c) => c.semesterId === state.currentSemester),
    course: (id) => state.courses.find((c) => c.id === id),
    // 특정 날짜의 수업 (현재 학기 기준), 시작 시간순
    classesOn(d = new Date()) {
      const wd = weekday(d);
      const out = [];
      for (const c of Store.courses()) for (const s of c.slots || []) if (+s.day === wd) out.push({ course: c, ...s });
      return out.sort((a, b) => toMin(a.start) - toMin(b.start));
    },
    upcomingTasks(days = 7) {
      return state.tasks
        .filter((t) => !t.done && dday(t.due) <= days)
        .sort((a, b) => a.due.localeCompare(b.due));
    },
    budgetFor: (m) => state.budgets[m] ?? state.defaultBudget,
  };

  Object.assign(window, { Store, U: { pad, dateStr, timeStr, monthStr, parseDate, toMin, weekday, DAYS, dday, ddayLabel, won, esc, uid, COLORS, isKutv, defaultSemesterName } });
})();
