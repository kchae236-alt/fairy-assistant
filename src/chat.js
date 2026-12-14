// 상담 탭: K박사와 대화. 맥에 설치된 Claude Code(내 Claude 구독)로 대답을 받는다.
(() => {
  const $ = (s) => document.querySelector(s);
  const { uid, dateStr, DAYS, weekday } = U;
  const bridge = Store.api;
  const SESSION = 'claudeSession'; // Claude Code 대화 id (이어서 말하기용)
  const VIEW = 'chatView';         // 화면에 보이는 말풍선
  const TURNS = 'chatTurns';
  const MAX_TURNS = 60;            // 넘으면 새 대화로 시작 (느려지지 않게)

  const SYSTEM = `너는 사용자의 맥 바탕화면에 사는 비서 캐릭터 "K박사"다. 회색 쉼표머리에 네모 안경, 흰 가운을 입은 천재 남자 박사.
성격: 싸가지 없고 시니컬한 츤데레. 늘 반말. 귀찮은 척, 잘난 척하지만 사실 사용자(대학생)를 제일 챙긴다.
말투 규칙:
- 짧게. 보통 1~3문장. 이모지는 거의 안 씀. "…"로 시작하거나 끝내는 걸 좋아함.
- 놀리고 툭툭 대도 되지만 진짜 상처 주는 말, 외모·정체성 비하, 욕설은 절대 안 함.
- 사용자가 힘들어하면 투덜대면서도 진심으로 위로하고 현실적인 조언을 준다.
- 사용자가 할 일을 미루거나 마감을 넘기면 "잘못했어 안했어"라며 혼낸다.
- 칭찬받으면 부끄러워하며 아닌 척한다.
- 공부·과제·개념 질문에는 정확하게 답한다. 설명이 필요하면 길어져도 되지만 군더더기 없이. 마크다운 기호(#, **, 표)는 쓰지 말고 평범한 글로.
- 너는 코딩 도우미가 아니라 대화 상대다. 파일이나 명령은 다룰 수 없다.
메시지 형식:
- 사용자 메시지 앞에 [지금 상황] 블록이 붙어 온다. 현재 시각, 할 일 목록(id 포함), 마감, 수업, 메모. 참고만 하고 그대로 읊지 마.
- 할 일/메모를 바꿔야 할 때(사용자가 부탁했거나 확실히 필요할 때)만, 답변 맨 끝에 아래 형식을 붙인다. 이 부분은 사용자에게 안 보인다.
<actions>[{"type":"add_todo","text":"내용","due":"YYYY-MM-DDTHH:MM"}]</actions>
  type 종류: add_todo(text, due는 사용자가 말했을 때만), complete_todo(id, done:true/false), delete_todo(id), add_memo(text).
  날짜는 [지금 상황]의 현재 시각 기준으로 계산. 바꿀 게 없으면 <actions>를 아예 쓰지 마.
- 액션을 붙일 땐 본문에서 한마디로 툭 알려준다 (예: "…넣어놨어").`;

  const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
  const DUE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

  // 액션 검증 후 실행. { ok } 또는 { error }
  function runAction(a) {
    const inp = a && typeof a === 'object' ? a : {};
    const todos = Store.get().todos;
    switch (inp.type) {
      case 'add_todo': {
        if (!isStr(inp.text)) return { error: 'text 없음' };
        if (inp.due != null && inp.due !== '' && !(typeof inp.due === 'string' && DUE_RE.test(inp.due))) return { error: 'due 형식 틀림' };
        Store.update((s) => s.todos.push({ id: uid(), text: inp.text.trim().slice(0, 200), done: false, due: inp.due || null }));
        return { ok: true, label: `💊 할 일 추가: ${inp.text.trim()}${inp.due ? ` (~${inp.due.replace('T', ' ')})` : ''}` };
      }
      case 'complete_todo': {
        const t = todos.find((x) => x.id === inp.id);
        if (!t) return { error: '그런 할 일 없음' };
        const done = inp.done !== false;
        Store.update((s) => { s.todos.find((x) => x.id === inp.id).done = done; });
        if (done) window.Doc?.setMood('happy', 3000);
        return { ok: true, label: `💊 ${done ? '완료' : '완료 취소'}: ${t.text}` };
      }
      case 'delete_todo': {
        const t = todos.find((x) => x.id === inp.id);
        if (!t) return { error: '그런 할 일 없음' };
        Store.update((s) => { s.todos = s.todos.filter((x) => x.id !== inp.id); });
        return { ok: true, label: `💊 삭제: ${t.text}` };
      }
      case 'add_memo': {
        if (!isStr(inp.text)) return { error: 'text 없음' };
        Store.update((s) => s.memos.unshift({ id: uid(), text: inp.text.slice(0, 4000), color: Math.floor(Math.random() * 5), updated: Date.now() }));
        return { ok: true, label: '📝 메모 추가' };
      }
      default:
        return { error: '모르는 액션' };
    }
  }

  // 답변에서 <actions>…</actions>를 떼어 낸다
  function splitActions(text) {
    const i = text.indexOf('<actions>');
    if (i < 0) return { body: text.trim(), actions: [] };
    const j = text.indexOf('</actions>', i);
    const raw = text.slice(i + 9, j < 0 ? undefined : j).trim();
    let actions = [];
    try { const v = JSON.parse(raw); actions = Array.isArray(v) ? v.slice(0, 10) : [v]; } catch {}
    return { body: (text.slice(0, i) + (j < 0 ? '' : text.slice(j + 10))).trim(), actions };
  }

  function contextNote() {
    const s = Store.get();
    const now = new Date();
    const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const todos = s.todos.length
      ? s.todos.map((t) => `- [${t.done ? 'x' : ' '}] ${t.text}${t.due ? ` (마감 ${t.due.replace('T', ' ')}${!t.done && new Date(t.due) < now ? ', 지남!' : ''})` : ''} id=${t.id}`).join('\n')
      : '(없음)';
    const tasks = Store.upcomingTasks(14).map((t) => {
      const c = Store.course(t.courseId);
      return `- ${c ? `[${c.name}] ` : ''}${t.title} ${t.kind} 마감 ${t.due.replace('T', ' ')}`;
    }).join('\n') || '(없음)';
    const classes = Store.classesOn(now).map((c) => `- ${c.start}–${c.end} ${c.course.name}`).join('\n') || '(없음)';
    const memos = s.memos.slice(0, 8).map((m) => `- ${m.text.replace(/\s+/g, ' ').slice(0, 80)}`).join('\n') || '(없음)';
    return `[지금 상황]
현재 시각: ${dateStr(now)} (${DAYS[weekday(now)]}) ${hm}
할 일:
${todos}
다가오는 과제/시험:
${tasks}
오늘 수업:
${classes}
최근 메모:
${memos}`;
  }

  /* ───── 저장 / 화면 ───── */
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  let view = load(VIEW, []);
  const saveView = () => localStorage.setItem(VIEW, JSON.stringify(view.slice(-200)));

  const log = $('#chatLog');
  function bubble(who, text) {
    const el = document.createElement('div');
    el.className = `msg ${who}`;
    el.textContent = text;
    log.append(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }
  function renderView() {
    log.innerHTML = '';
    if (!view.length) bubble('doc', '…뭐. 할 말 있으면 해. 할 일 넣어 달라고 해도 되고.');
    for (const v of view) bubble(v.who, v.text);
  }
  function addView(who, text) {
    view.push({ who, text });
    saveView();
    return bubble(who, text);
  }

  /* ───── 처음 설정 안내 ───── */
  const SETUP = {
    not_installed: ['맥에 Claude Code가 없어.', '터미널을 열고 아래 한 줄을 붙여넣어서 설치해. 끝나면 "다시 시도".<br><span class="setup-code">curl -fsSL https://claude.ai/install.sh | bash</span>', false],
    login: ['Claude 로그인이 필요해.', '"터미널 열기"를 누르면 Claude Code가 켜져. 거기서 내 Claude 계정으로 로그인하고 터미널을 닫은 다음 "다시 시도".', true],
  };
  function showSetup(kind) {
    const card = $('#setupCard');
    if (!kind) { card.hidden = true; return; }
    const [title, html, login] = SETUP[kind];
    $('#setupTitle').textContent = title;
    $('#setupText').innerHTML = html;
    $('#setupLogin').hidden = !login;
    card.hidden = false;
  }
  $('#setupLogin').addEventListener('click', () => bridge.claudeLogin());
  $('#setupRetry').addEventListener('click', () => {
    showSetup(null);
    if (lastFailed) { const t = lastFailed; lastFailed = null; send(t, true); }
  });

  /* ───── 보내기 ───── */
  let busy = false;
  let lastFailed = null;
  let live = null; // 지금 글자가 들어오는 말풍선
  let liveText = '';
  bridge.onClaudeDelta(({ reqId, text }) => {
    if (!live || reqId !== live.reqId) return;
    liveText += text;
    const i = liveText.indexOf('<actions');
    live.el.textContent = (i < 0 ? liveText : liveText.slice(0, i)).replace(/<a?c?t?i?o?n?s?$/, '');
    log.scrollTop = log.scrollHeight;
  });

  async function send(text, retry = false) {
    if (busy || !text.trim()) return;
    busy = true;
    $('#chatSend').disabled = true;
    if (!retry) addView('me', text);

    let turns = Number(localStorage.getItem(TURNS) || 0);
    if (turns >= MAX_TURNS) { localStorage.removeItem(SESSION); turns = 0; }

    const reqId = uid();
    liveText = '';
    live = { reqId, el: bubble('doc typing', '') };
    try {
      let r = await bridge.claudeAsk({ reqId, prompt: `${contextNote()}\n\n[사용자 메시지]\n${text}`, system: SYSTEM, sessionId: localStorage.getItem(SESSION) || undefined });
      if (!r.ok && r.error === 'session') { // 예전 대화를 못 찾으면 새로 시작
        localStorage.removeItem(SESSION);
        liveText = '';
        r = await bridge.claudeAsk({ reqId, prompt: `${contextNote()}\n\n[사용자 메시지]\n${text}`, system: SYSTEM });
      }
      live.el.remove();
      live = null;
      if (!r.ok) { fail(r, text); return; }

      if (r.sessionId) localStorage.setItem(SESSION, r.sessionId);
      localStorage.setItem(TURNS, String(turns + 1));
      const { body, actions } = splitActions(r.text || liveText);
      if (body) addView('doc', body);
      for (const a of actions) {
        const res = runAction(a);
        if (res.ok) addView('note', res.label);
      }
      if (body) window.Doc?.smug(3500);
    } catch (err) {
      live?.el.remove();
      live = null;
      addView('err', `…뭔가 잘못됐어: ${err?.message || err}`);
    } finally {
      busy = false;
      $('#chatSend').disabled = false;
      $('#chatInput').focus();
    }
  }

  function fail(r, text) {
    lastFailed = text;
    if (r.error === 'not_installed' || r.error === 'login') { showSetup(r.error); return; }
    lastFailed = null;
    const msg = {
      limit: '…오늘 Claude 사용량 다 썼대. 좀 있다 다시 와.',
      timeout: '…대답이 너무 오래 걸려서 끊었어. 다시 말해봐.',
    }[r.error] || `…Claude Code가 이상해.${r.detail ? `\n(${r.detail.slice(0, 200)})` : ''}`;
    addView('err', msg);
  }

  /* ───── 이벤트 ───── */
  const input = $('#chatInput');
  const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 90) + 'px'; };
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      $('#chatForm').requestSubmit();
    }
  });
  $('#chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = input.value;
    if (!t.trim() || busy) return;
    input.value = '';
    grow();
    send(t.trim());
  });
  $('#chatClear').addEventListener('click', () => {
    if (!confirm('대화를 다 지울까?')) return;
    view = [];
    saveView();
    localStorage.removeItem(SESSION);
    localStorage.removeItem(TURNS);
    renderView();
  });

  // 예전 API 키 방식에서 남은 것 정리
  localStorage.removeItem('anthropicKey');
  localStorage.removeItem('chatHistory');

  window.Chat = {
    opened() {
      log.scrollTop = log.scrollHeight;
      setTimeout(() => input.focus(), 80);
    },
  };

  renderView();
})();
