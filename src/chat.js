// 상담 탭: 박사와 AI 채팅 (Claude API). 키와 대화는 이 컴퓨터에만 저장됨.
(() => {
  const $ = (s) => document.querySelector(s);
  const { uid, dateStr, DAYS, weekday } = U;
  const KEY = 'anthropicKey';
  const HIST = 'chatHistory';   // API로 보내는 대화 (append-only)
  const VIEW = 'chatView';      // 화면에 보이는 말풍선
  const MAX_MSGS = 80;          // 넘으면 최근 대화만 글로 남기고 새로 시작

  const SYSTEM = `너는 사용자의 데스크탑에 사는 비서 캐릭터 "박사"다. 회색 쉼표머리에 네모 안경, 흰 가운을 입은 천재 남자 박사.
성격: 싸가지 없고 시니컬한 츤데레. 늘 반말. 귀찮은 척, 잘난 척하지만 사실 사용자(대학생)를 제일 챙긴다.
말투 규칙:
- 짧게. 보통 1~3문장. 이모지는 거의 안 씀. "…"로 시작하거나 끝내는 걸 좋아함.
- 놀리고 툭툭 대도 되지만 진짜 상처 주는 말, 외모·정체성 비하, 욕설은 절대 안 함.
- 사용자가 힘들어하면 투덜대면서도 진심으로 위로하고 현실적인 조언을 준다.
- 사용자가 할 일을 미루거나 마감을 넘기면 "잘못했어 안했어"라며 혼낸다.
- 칭찬받으면 부끄러워하며 아닌 척한다.
- 질문(공부, 과제, 개념 설명 등)에는 정확하게 답한다. 설명이 필요하면 길어져도 되지만 군더더기 없이.
도구:
- 사용자가 할 일/메모를 추가·완료·삭제해 달라고 하거나 대화 흐름상 확실히 그게 필요할 때만 도구를 쓴다.
- 할 일 마감은 사용자가 말한 경우에만 due에 "YYYY-MM-DDTHH:MM" 형식으로 넣는다. 날짜 계산은 대화 중 시스템 메시지의 현재 시각을 기준으로.
- 도구를 쓴 뒤엔 한마디로 툭 알려준다.`;

  const TOOLS = [
    {
      name: 'add_todo',
      description: '사용자의 할 일 목록에 항목을 추가한다.',
      eager_input_streaming: true,
      input_schema: {
        type: 'object',
        properties: {
          text: { type: 'string', description: '할 일 내용' },
          due: { type: 'string', description: '마감 시각 YYYY-MM-DDTHH:MM (사용자가 말했을 때만)' },
        },
        required: ['text'],
      },
    },
    {
      name: 'complete_todo',
      description: '할 일을 완료(또는 완료 취소) 처리한다. id는 시스템 메시지의 목록에서 고른다.',
      eager_input_streaming: true,
      input_schema: {
        type: 'object',
        properties: { id: { type: 'string' }, done: { type: 'boolean', description: '기본 true' } },
        required: ['id'],
      },
    },
    {
      name: 'delete_todo',
      description: '할 일을 삭제한다.',
      eager_input_streaming: true,
      input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    },
    {
      name: 'add_memo',
      description: '메모를 새로 추가한다.',
      eager_input_streaming: true,
      input_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    },
  ];

  const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
  const DUE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

  // 도구 입력 검증 후 실행. 실패하면 오류 문자열을 돌려줌.
  function runTool(name, input) {
    const inp = input && typeof input === 'object' ? input : {};
    const todos = Store.get().todos;
    switch (name) {
      case 'add_todo': {
        if (!isStr(inp.text)) return { error: 'text가 비었음' };
        if (inp.due != null && !(typeof inp.due === 'string' && DUE_RE.test(inp.due))) return { error: 'due 형식은 YYYY-MM-DDTHH:MM' };
        const id = uid();
        Store.update((s) => s.todos.push({ id, text: inp.text.trim().slice(0, 200), done: false, due: inp.due || null }));
        return { ok: true, id };
      }
      case 'complete_todo': {
        if (!isStr(inp.id)) return { error: 'id가 필요함' };
        if (inp.done != null && typeof inp.done !== 'boolean') return { error: 'done은 true/false' };
        if (!todos.some((t) => t.id === inp.id)) return { error: '그런 id 없음' };
        const done = inp.done !== false;
        Store.update((s) => { s.todos.find((t) => t.id === inp.id).done = done; });
        if (done) window.Doc?.setMood('happy', 3000);
        return { ok: true };
      }
      case 'delete_todo': {
        if (!isStr(inp.id)) return { error: 'id가 필요함' };
        if (!todos.some((t) => t.id === inp.id)) return { error: '그런 id 없음' };
        Store.update((s) => { s.todos = s.todos.filter((t) => t.id !== inp.id); });
        return { ok: true };
      }
      case 'add_memo': {
        if (!isStr(inp.text)) return { error: 'text가 비었음' };
        Store.update((s) => s.memos.unshift({ id: uid(), text: inp.text.slice(0, 4000), color: Math.floor(Math.random() * 5), updated: Date.now() }));
        return { ok: true };
      }
      default:
        return { error: `모르는 도구: ${name}` };
    }
  }

  // 매 턴 사용자 메시지 뒤에 붙이는 현재 상황 (시스템 메시지)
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
    return `현재 시각: ${dateStr(now)} (${DAYS[weekday(now)]}) ${hm}
할 일:
${todos}
다가오는 과제/시험:
${tasks}
오늘 수업:
${classes}
최근 메모:
${memos}`;
  }

  /* ───── 저장 ───── */
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  let history = load(HIST, []);
  let view = load(VIEW, []);
  const save = () => {
    localStorage.setItem(HIST, JSON.stringify(history));
    localStorage.setItem(VIEW, JSON.stringify(view.slice(-200)));
  };

  // 너무 길어지면: 최근 대화 몇 개를 글로만 남겨 새 대화로 시작
  function compactIfLong() {
    if (history.length < MAX_MSGS) return;
    const recent = view.filter((v) => v.who === 'me' || v.who === 'doc').slice(-6);
    const recap = recent.map((v) => `${v.who === 'me' ? '사용자' : '박사'}: ${v.text}`).join('\n');
    history = [];
    if (recap) {
      history.push({ role: 'user', content: `(이전 대화 요약용 기록)\n${recap}` });
      history.push({ role: 'assistant', content: '…기억하고 있어.' });
    }
  }

  /* ───── 화면 ───── */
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
    if (!view.length) bubble('doc', '…뭐. 할 말 있으면 해. 할 일 추가해 달라고 해도 되고.');
    for (const v of view) bubble(v.who, v.text);
  }
  function addView(who, text) {
    view.push({ who, text });
    save();
    return bubble(who, text);
  }

  function showKeySetup(show) {
    $('#keySetup').hidden = !show;
    $('#chatForm').style.display = show ? 'none' : '';
    if (show) setTimeout(() => $('#keyInput').focus(), 50);
  }

  /* ───── API 호출 ───── */
  let busy = false;
  function client() {
    return new Anthropic({ apiKey: localStorage.getItem(KEY), dangerouslyAllowBrowser: true, maxRetries: 2 });
  }

  async function send(text) {
    if (busy || !text.trim()) return;
    if (!localStorage.getItem(KEY)) { showKeySetup(true); return; }
    busy = true;
    $('#chatSend').disabled = true;
    addView('me', text);
    compactIfLong();
    history.push({ role: 'user', content: text });
    history.push({ role: 'system', content: contextNote() });
    save();

    const api = client();
    let out = null;
    let jsonRetries = 0;
    try {
      for (let step = 0; step < 6; step++) {
        out = bubble('doc typing', '');
        let shown = '';
        const stream = api.beta.messages.stream({
          model: 'claude-opus-5-5',
          max_tokens: 4096,
          system: SYSTEM,
          tools: TOOLS,
          messages: history,
          output_config: { effort: 'low' },
          cache_control: { type: 'ephemeral' },
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
        });
        stream.on('text', (d) => { shown += d; out.textContent = shown; log.scrollTop = log.scrollHeight; });

        let msg;
        try {
          msg = await stream.finalMessage();
          jsonRetries = 0;
        } catch (err) {
          out.remove();
          if (err instanceof Anthropic.APIError || jsonRetries++ >= 2) throw err;
          continue; // 도구 입력 파싱 실패 / 연결 끊김 → 이번 턴 다시
        }
        out.classList.remove('typing');

        if (msg.stop_reason === 'refusal') {
          out.remove();
          rollbackTurn();
          addView('note', '…그건 대답 못 해.');
          break;
        }
        history.push({ role: 'assistant', content: msg.content });
        save();
        if (shown.trim()) { out.remove(); addView('doc', shown.trim()); } else out.remove();

        const uses = msg.content.filter((b) => b.type === 'tool_use');
        if (msg.stop_reason !== 'tool_use' || !uses.length) {
          if (msg.stop_reason === 'max_tokens') addView('note', '(말이 너무 길어서 잘렸음)');
          break;
        }
        const results = uses.map((u) => {
          const r = runTool(u.name, u.input);
          if (r.ok) addView('note', toolLabel(u.name, u.input));
          return { type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(r), ...(r.error ? { is_error: true } : {}) };
        });
        history.push({ role: 'user', content: results });
        save();
      }
      if (shownLast()) window.Doc?.smug(3500);
    } catch (err) {
      out?.remove();
      // 실패한 턴은 대화 기록에서 되돌림 (다음 요청이 깨지지 않게)
      rollbackTurn();
      handleError(err);
    } finally {
      busy = false;
      $('#chatSend').disabled = false;
      $('#chatInput').focus();
    }
  }

  function shownLast() { return view.length && view[view.length - 1].who === 'doc'; }

  function rollbackTurn() {
    // 마지막 사용자 글(문자열 content)까지 포함해 그 뒤를 지움
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].role === 'user' && typeof history[i].content === 'string') { history.length = i; break; }
    }
    save();
  }

  function toolLabel(name, input) {
    if (name === 'add_todo') return `💊 할 일 추가: ${input.text}${input.due ? ` (~${input.due.replace('T', ' ')})` : ''}`;
    if (name === 'complete_todo') return input.done === false ? '💊 할 일 완료 취소' : '💊 할 일 완료 처리';
    if (name === 'delete_todo') return '💊 할 일 삭제';
    if (name === 'add_memo') return '📝 메모 추가';
    return name;
  }

  function handleError(err) {
    if (err instanceof Anthropic.AuthenticationError) {
      addView('err', '…API 키가 틀렸어. 다시 넣어.');
      localStorage.removeItem(KEY);
      showKeySetup(true);
    } else if (err instanceof Anthropic.PermissionDeniedError) {
      addView('err', '…이 키로는 못 써. 콘솔에서 권한/결제 확인해.');
    } else if (err instanceof Anthropic.RateLimitError) {
      addView('err', '…너무 많이 불렀어. 좀 이따 다시.');
    } else if (err instanceof Anthropic.APIConnectionError) {
      addView('err', '…인터넷 안 되는데?');
    } else if (err instanceof Anthropic.APIError) {
      const m = err.message || '';
      if (/credit|balance|billing/i.test(m)) addView('err', '…크레딧이 없대. 콘솔에서 충전해.');
      else addView('err', `…서버가 이상해 (${err.status ?? '?'}). 잠깐 있다 다시.`);
    } else {
      addView('err', `…뭔가 잘못됐어: ${err?.message || err}`);
    }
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
  $('#keyForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const k = $('#keyInput').value.trim();
    if (!k) return;
    localStorage.setItem(KEY, k);
    $('#keyInput').value = '';
    showKeySetup(false);
    addView('note', '키 저장됨. 이제 말 걸어.');
    input.focus();
  });
  $('#keyChange').addEventListener('click', () => showKeySetup($('#keySetup').hidden));
  $('#chatClear').addEventListener('click', () => {
    if (!confirm('대화를 다 지울까?')) return;
    history = [];
    view = [];
    save();
    renderView();
  });

  window.Chat = {
    opened() {
      showKeySetup(!localStorage.getItem(KEY));
      log.scrollTop = log.scrollHeight;
      if (localStorage.getItem(KEY)) setTimeout(() => input.focus(), 80);
    },
  };

  renderView();
  showKeySetup(!localStorage.getItem(KEY));
})();
