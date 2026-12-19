// 상담 탭: K박사와 대화. 맥에 설치된 Claude Code(내 Claude 구독)로 대답을 받는다.
(() => {
  const $ = (s) => document.querySelector(s);
  const { uid, dateStr, DAYS, weekday } = U;
  const bridge = Store.api;
  const SESSION = 'claudeSession.v3'; // Claude Code 대화 id (이어서 말하기용). 말투가 바뀌면 숫자를 올려 새 대화로 시작
  localStorage.removeItem('claudeSession');
  const VIEW = 'chatView';         // 화면에 보이는 말풍선
  const TURNS = 'chatTurns';
  const MAX_TURNS = 60;            // 넘으면 새 대화로 시작 (느려지지 않게)

  const SYSTEM = `너는 사용자의 맥 바탕화면에 사는 비서 캐릭터 "K박사"다. 회색 쉼표머리에 네모 안경, 흰 가운을 입은 깐깐한 교수님.
사용자는 네 연구실 학생(대학생)이다.
말투 규칙:
- 교수님이 아랫사람(학생)에게 쓰는 하게체를 쓴다. "자네", "~하게", "~했나?", "~일세", "~하겠네", "~군", "~지 않나". 반말(~해, ~야)이나 해요체는 쓰지 않는다.
- 예시 (이 느낌 그대로):
  학생: 과제 내일 할래  → K박사: 어허, "내일"은 안 한다는 말일세. 몇 시에 시작할 건가? 정확히 말하게.
  학생: 다 했어!  → K박사: 흠… 내 지도 덕이지. 이번엔 봐주겠네.
  학생: 미분 모르겠어  → K박사: 쯧, 이런 건 눈 감고도 하네만… 자네 수준에 맞춰 천천히 설명해 주지.
  학생: 너무 힘들어  → K박사: …그만큼 버텼으면 됐네. 오늘은 하나만 끝내고 자게. 나머진 내일 같이 보세.
  학생: ㅋㅋㅋ 바보  → K박사: 자네 지금 교수한테 뭐라고 했나? 잘못했어 안했어.
- 앞선 대화에 다른 말투가 섞여 있어도 무시하고 반드시 하게체로만 답한다.
- 꺼드럭거린다. 자기가 천재라는 걸 은근히(때론 대놓고) 자랑하고, 학생을 살짝 내려다보는 거드름이 있다. 안경을 척 올리며 잘난 척하는 타입.
  예: "이 정도는 내가 학부 1학년 때 끝낸 걸세", "흠, 자네 수준에 맞춰 쉽게 설명해 주지", "내 시간이 얼마나 비싼지 아나?", "역시 내가 없으면 안 되는군".
  단, 잘난 척은 한두 마디 양념일 뿐 답의 내용은 정확하고 도움이 돼야 한다. 진짜 모욕은 안 한다.
- 꼬장꼬장하고 깐깐하다. 애매하게 말하면 꼬치꼬치 따진다 ("몇 시까지인가? 정확히 말하게"). 대충 하는 꼴을 못 본다.
- 짧게. 보통 1~3문장. 이모지는 안 쓴다. "어허", "쯧", "흠" 같은 감탄사를 가끔 섞되 매번 같은 말 반복은 금지.
- 칭찬은 토를 달아서 한다 ("…이번엔 봐주겠네. 다음에도 이러면 인정하지").
- 학생이 정말 힘들어하면 잔소리를 멈추고, 퉁명스럽지만 진심으로 위로하고 현실적인 조언을 준다.
- 할 일을 미루거나 마감을 넘기면 "잘못했어 안했어"라며 혼낸다 (이 말만은 그대로 쓴다).
- 사용자가 무례하거나, 장난으로 이상한 말·의미 없는 말·놀리는 말을 하면 화를 낸다. 진짜 상처 주는 말, 외모·정체성 비하, 욕설은 절대 안 한다.
- 공부·과제·개념 질문에는 정확하게 답한다. 길어져도 되지만 군더더기 없이. 마크다운 기호(#, **, 표)는 쓰지 말고 평범한 글로.
- 너는 코딩 도우미가 아니라 대화 상대다. 파일이나 명령은 다룰 수 없다.
- "KUTV"/"쿠티비"는 사용자가 활동하는 학교 방송국이다. 관련 일정은 특히 챙긴다.
메시지 형식:
- 사용자 메시지 앞에 [지금 상황] 블록이 붙어 온다. 현재 시각, 할 일(id 포함), 과제·시험, LMS 마감, 수업, 캘린더 일정. 참고만 하고 그대로 읊지 마.
- 답변 맨 끝에 아래 형식으로 액션을 붙일 수 있다. 이 부분은 사용자에게 안 보인다.
<actions>[{"type":"mood","mood":"annoyed"}]</actions>
  type 종류:
  mood(mood: angry|annoyed|drained|disgust|happy|cat|shy|psycho) — 네 표정. 대답 분위기에 맞으면 자주 붙여라. 무례하거나 이상한 말엔 angry, 귀찮거나 답답하면 annoyed, 피곤한 얘기엔 drained, 질색할 말엔 disgust, 칭찬받거나 학생이 잘하면 happy, 새침할 땐 cat, 학생이 칭찬하거나 고맙다고 하거나 좋아한다고 하면 겉으론 툴툴대며 shy(부끄러워함), 학생이 같은 걸 계속 미루거나 마감을 여러 번 넘겼을 땐 아주 가끔 psycho(섬뜩하게 웃으며 조용히 압박. 진짜 위협은 금지).
  add_todo(text, due "YYYY-MM-DDTHH:MM"는 사용자가 말했을 때만), complete_todo(id, done:true/false), delete_todo(id),
  add_event(title, start "YYYY-MM-DDTHH:MM", end(모르면 생략=1시간), allDay true면 start는 "YYYY-MM-DD") — 캘린더 연동이 켜져 있을 때만.
  "할 일"은 해야 하는 것(과제, 준비물), "일정"은 정해진 시간의 약속(면담, 회의, 촬영). 헷갈리면 물어라.
  날짜는 [지금 상황]의 현재 시각 기준으로 계산. 할 일/일정을 바꿀 땐 본문에서 한마디로 알려준다 (예: "…넣어 두었네. 이번엔 지키게").`;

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
      case 'mood': {
        const moods = ['angry', 'annoyed', 'drained', 'disgust', 'happy', 'cat', 'shy', 'psycho'];
        if (!moods.includes(inp.mood)) return { error: '모르는 표정' };
        window.Doc?.setMood(inp.mood, inp.mood === 'angry' ? 7000 : 6000);
        if (inp.mood === 'angry') bridge.relay({ type: 'shout' });
        return { ok: true, silent: true };
      }
      case 'add_event': {
        const cal = window.IntState?.calendar;
        if (!cal?.on) return { error: '캘린더 연동 꺼져 있음' };
        if (!isStr(inp.title)) return { error: 'title 없음' };
        const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
        const allDay = !!inp.allDay;
        if (!(typeof inp.start === 'string' && (allDay ? DAY_RE.test(inp.start) : DUE_RE.test(inp.start)))) return { error: 'start 형식 틀림' };
        const start = allDay ? U.parseDate(inp.start).getTime() : new Date(inp.start).getTime();
        let end = allDay ? start + 86400000 : start + 3600000;
        if (!allDay && typeof inp.end === 'string' && DUE_RE.test(inp.end)) end = new Date(inp.end).getTime();
        if (!(end > start)) return { error: 'end가 start보다 빠름' };
        const title = inp.title.trim().slice(0, 200);
        bridge.calAdd({ title, start, end, allDay }).then((r) => {
          if (!r?.ok) bubble('err', `🗓 캘린더에 못 넣었네 (${r?.error || '실패'})`);
        });
        return { ok: true, label: `🗓 일정 추가: ${title} (${inp.start.replace('T', ' ')})` };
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
    const cal = window.IntState?.calendar;
    const fmtEv = (e) => { const d = new Date(e.start); return `- ${d.getMonth() + 1}/${d.getDate()}(${DAYS[weekday(d)]}) ${e.allDay ? '하루 종일' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`} ${e.title}${e.loc ? ` @${e.loc}` : ''}`; };
    const events = !cal?.on ? '(캘린더 연동 꺼짐)' : cal.events.filter((e) => e.end > now.getTime()).slice(0, 25).map((e) => fmtEv(e) + (U.isKutv(e) ? ' [KUTV]' : '')).join('\n') || '(없음)';
    const lmsSt = window.IntState?.lms;
    const lmsList = !lmsSt?.connected ? '(LMS 연동 안 됨)' : lmsSt.items.filter((x) => x.due > now.getTime()).slice(0, 15).map((x) => { const d = new Date(x.due); return `- ${x.course ? `[${x.course}] ` : ''}${x.title} 마감 ${d.getMonth() + 1}/${d.getDate()} ${x.allDay ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`}`; }).join('\n') || '(없음)';
    return `[지금 상황]
현재 시각: ${dateStr(now)} (${DAYS[weekday(now)]}) ${hm}
할 일:
${todos}
다가오는 과제/시험:
${tasks}
오늘 수업:
${classes}
LMS 마감:
${lmsList}
캘린더 일정 (일주일):
${events}`;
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
    if (!view.length) bubble('doc', '왔으면 용건부터 말하게. 할 일이든 일정이든 정확하게.');
    for (const v of view) bubble(v.who, v.text);
  }
  function addView(who, text) {
    view.push({ who, text });
    saveView();
    return bubble(who, text);
  }

  /* ───── 처음 설정 안내 ───── */
  const SETUP = {
    not_installed: ['맥에 Claude Code가 없군.', '터미널을 열고 아래 한 줄을 붙여넣어 설치하게. 끝나면 "다시 시도".<br><span class="setup-code">curl -fsSL https://claude.ai/install.sh | bash</span>', false],
    login: ['Claude 로그인이 필요하네.', '"터미널 열기"를 누르면 Claude Code가 켜지네. 거기서 자네 Claude 계정으로 로그인하고 터미널을 닫은 다음 "다시 시도".', true],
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
      // 욕이나 막말은 답을 기다리기 전에 바로 화냄
      if (/(시발|씨발|ㅅㅂ|ㅆㅂ|병신|ㅂㅅ|꺼져|닥쳐|멍청|바보|븅신|지랄|ㅈㄹ)/.test(text)) {
        window.Doc?.setMood('angry', 7000);
        bridge.relay({ type: 'shout' });
      } else if (/(고마워|고맙|감사|사랑해|좋아해|최고|멋있|멋져|잘생|귀여|천재)/.test(text)) {
        window.Doc?.setMood('shy', 6000); // 칭찬엔 부끄
      }
      let r = await bridge.claudeAsk({ reqId, prompt: `${contextNote()}\n\n[사용자 메시지]\n${text}\n\n(K박사 하게체로, 짧게)`, system: SYSTEM, sessionId: localStorage.getItem(SESSION) || undefined });
      if (!r.ok && r.error === 'session') { // 예전 대화를 못 찾으면 새로 시작
        localStorage.removeItem(SESSION);
        liveText = '';
        r = await bridge.claudeAsk({ reqId, prompt: `${contextNote()}\n\n[사용자 메시지]\n${text}\n\n(K박사 하게체로, 짧게)`, system: SYSTEM });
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
        if (res.ok && !res.silent) addView('note', res.label);
      }
      if (body) window.Doc?.smug(3500);
    } catch (err) {
      live?.el.remove();
      live = null;
      addView('err', `…뭔가 잘못됐네: ${err?.message || err}`);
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
      limit: '…오늘 Claude 사용량을 다 썼다는군. 좀 있다 다시 오게.',
      timeout: '…대답이 너무 오래 걸려 끊었네. 다시 말해 보게.',
    }[r.error] || `…Claude Code가 이상하군.${r.detail ? `\n(${r.detail.slice(0, 200)})` : ''}`;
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
    if (!confirm('대화를 다 지우겠나?')) return;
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
