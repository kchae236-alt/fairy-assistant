const { app, BrowserWindow, ipcMain, Menu, screen, dialog, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const updater = require('./updater');
const claude = require('./claude-bridge');
const calendar = require('./integrations/calendar');
const notion = require('./integrations/notion');
const lms = require('./integrations/lms');
const everytime = require('./integrations/everytime');
const uiFile = (f) => path.join(__dirname, 'src', f);

if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-transparent-visuals');
  app.disableHardwareAcceleration();
}
app.setAppUserModelId('local.fairy.assistant'); // Windows 알림용

// 같은 앱을 두 번 켜면 기존 창을 보여준다
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => openDashboard());

const SMALL = { width: 170, height: 240 };
const LARGE = { width: 360, height: 680 };

let fairyWin, dashWin, chartWin, briefWin;
let expanded = false;
let state = {};

/* ───────── 데이터 저장 ───────── */
const userDir = () => app.getPath('userData');
const dataFile = () => path.join(userDir(), 'fairy-data.json');

function readState() {
  try { return JSON.parse(fs.readFileSync(dataFile(), 'utf8')); } catch { return {}; }
}

let writeTimer;
function writeState(now = false) {
  clearTimeout(writeTimer);
  const doWrite = () => {
    fs.mkdirSync(userDir(), { recursive: true });
    const tmp = dataFile() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 1));
    fs.renameSync(tmp, dataFile()); // 쓰다가 꺼져도 파일이 깨지지 않게
  };
  if (now) doWrite(); else writeTimer = setTimeout(doWrite, 300);
}

// 하루 한 번 자동 백업, 최근 30개 보관
function dailyBackup() {
  if (!fs.existsSync(dataFile())) return;
  const dir = path.join(userDir(), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const name = `fairy-${new Date().toISOString().slice(0, 10)}.json`;
  if (!fs.existsSync(path.join(dir, name))) fs.copyFileSync(dataFile(), path.join(dir, name));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  for (const f of files.slice(0, Math.max(0, files.length - 30))) fs.unlinkSync(path.join(dir, f));
}

function broadcast(exceptSender) {
  for (const w of [fairyWin, dashWin, chartWin, briefWin]) {
    if (w && !w.isDestroyed() && w.webContents !== exceptSender) w.webContents.send('data:changed', state);
  }
}

ipcMain.handle('data:load', () => state);
ipcMain.on('data:save', (e, incoming) => {
  const todosChanged = JSON.stringify(incoming.todos) !== JSON.stringify(state.todos);
  state = { ...incoming, pos: state.pos, chartPos: state.chartPos };
  writeState();
  broadcast(e.sender);
  if (todosChanged) scheduleNotionSync();
});

ipcMain.on('data:export', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'K박사 데이터 백업',
    defaultPath: `K박사-백업-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (!canceled) fs.writeFileSync(filePath, JSON.stringify(state, null, 1));
});

ipcMain.on('data:import', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: '백업 파일 불러오기',
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile'],
  });
  if (canceled) return;
  try {
    const data = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
    const ok = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['불러오기', '취소'], defaultId: 1,
      message: '지금 데이터를 백업 파일 내용으로 바꿀까요?',
      detail: '현재 데이터는 자동 백업 폴더에 한 번 더 저장해 둘게요.',
    });
    if (ok.response !== 0) return;
    const dir = path.join(userDir(), 'backups');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `before-import-${Date.now()}.json`), JSON.stringify(state));
    state = { ...data, pos: state.pos };
    writeState(true);
    broadcast(null);
  } catch (err) {
    dialog.showErrorBox('불러오기 실패', '올바른 K박사 백업 파일이 아니에요.\n' + err.message);
  }
});

/* ───────── 요정 창 ───────── */
function clampToScreen(b) {
  const wa = screen.getDisplayMatching(b).workArea;
  b.x = Math.min(Math.max(b.x, wa.x), wa.x + wa.width - b.width);
  b.y = Math.min(Math.max(b.y, wa.y), wa.y + wa.height - b.height);
  return b;
}

// 다른 앱(전체화면 포함) 위에 항상 떠 있게
function pinOnTop(win, level = 'screen-saver') {
  win.setAlwaysOnTop(true, level);
  try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch { win.setVisibleOnAllWorkspaces(true); }
}

function createFairy() {
  const wa = screen.getPrimaryDisplay().workArea;
  const saved = state.pos;
  const start = clampToScreen({
    x: saved ? saved.x : wa.x + wa.width - SMALL.width - 40,
    y: saved ? saved.y : wa.y + wa.height - SMALL.height - 40,
    ...SMALL,
  });
  fairyWin = new BrowserWindow({
    ...start,
    transparent: true, frame: false, resizable: false, hasShadow: false,
    acceptFirstMouse: true, // 맥: 앱이 비활성이어도 첫 클릭부터 받기
    alwaysOnTop: true, skipTaskbar: true, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  pinOnTop(fairyWin);
  fairyWin.loadFile(uiFile('index.html'));
}

function setExpanded(next) {
  if (next === expanded) return;
  const b = fairyWin.getBounds();
  const size = next ? LARGE : SMALL;
  expanded = next;
  // resizable:false 창은 맥에서 크기 변경이 무시될 때가 있어 잠깐 풀었다가 다시 잠근다
  fairyWin.setResizable(true);
  fairyWin.setBounds(clampToScreen({
    x: Math.round(b.x + b.width / 2 - size.width / 2),
    y: b.y + b.height - size.height,
    ...size,
  }));
  fairyWin.setResizable(false);
  if (next) { app.focus({ steal: true }); fairyWin.focus(); }
}

ipcMain.on('panel:set', (_e, open) => setExpanded(open));

/* ───────── 진료 차트 창 (캐릭터와 따로 움직임) ───────── */
const CHART = { width: 370, height: 640 };
function chartBounds() {
  const fb = fairyWin.getBounds();
  const wa = screen.getDisplayMatching(fb).workArea;
  const h = Math.min(CHART.height, wa.height - 8);
  if (state.chartPos) return clampToScreen({ ...state.chartPos, width: CHART.width, height: h });
  // 처음엔 캐릭터 옆 (공간이 있는 쪽)
  const left = fb.x - CHART.width - 4 >= wa.x;
  return clampToScreen({
    x: left ? fb.x - CHART.width - 4 : fb.x + fb.width + 4,
    y: fb.y + fb.height - h,
    width: CHART.width, height: h,
  });
}
function showChart(tab) {
  if (!chartWin || chartWin.isDestroyed()) {
    chartWin = new BrowserWindow({
      ...chartBounds(),
      show: false, transparent: true, frame: false, resizable: false, hasShadow: false,
      alwaysOnTop: true, skipTaskbar: true, backgroundColor: '#00000000', acceptFirstMouse: true,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
    });
    pinOnTop(chartWin, 'floating');
    chartWin.on('moved', () => {
      const b = chartWin.getBounds();
      state.chartPos = { x: b.x, y: b.y };
      writeState();
    });
    chartWin.on('closed', () => { chartWin = null; });
    chartWin.loadFile(uiFile('chart.html'), tab ? { hash: tab } : undefined);
    chartWin.once('ready-to-show', () => { chartWin.show(); app.focus({ steal: true }); chartWin.focus(); goBesideChart(); });
    chartWin.on('hide', () => { fly.besideChart = false; fly.rest = 30 * 3; sendFly(); });
    return;
  }
  chartWin.setBounds(clampToScreen(chartWin.getBounds()));
  chartWin.show();
  app.focus({ steal: true });
  chartWin.focus();
  chartWin.webContents.send('chart:shown', tab || null);
  goBesideChart();
}
// 차트 옆 빈 쪽으로 날아가서 대기
function goBesideChart() {
  if (!chartOpen() || !fairyWin || fairyWin.isDestroyed()) return;
  const c = chartWin.getBounds();
  const wa = screen.getDisplayMatching(c).workArea;
  const right = c.x + c.width + SMALL.width + 4 <= wa.x + wa.width;
  const t = clampToScreen({ x: right ? c.x + c.width - 6 : c.x - SMALL.width + 6, y: c.y + c.height - SMALL.height - 10, ...SMALL });
  fly.target = { x: t.x, y: t.y };
  fly.besideChart = true;
  fly.urgent = false;
  fly.rest = 0;
  fly.walk = false;
}
const chartOpen = () => !!(chartWin && !chartWin.isDestroyed() && chartWin.isVisible());
ipcMain.on('chart:toggle', (_e, tab) => { hideBrief(); if (chartOpen() && !tab) chartWin.hide(); else showChart(tab); });
ipcMain.on('chart:hide', () => { if (chartOpen()) chartWin.hide(); });
// 창끼리 메시지 전달 (차트 → 캐릭터 표정 등)
ipcMain.on('relay', (e, msg) => {
  for (const w of [fairyWin, chartWin, dashWin, briefWin]) {
    if (w && !w.isDestroyed() && w.webContents !== e.sender) w.webContents.send('relay', msg);
  }
});

/* ───────── 한 번 클릭: 오늘 브리핑 (작은 창) ───────── */
const BRIEF = { width: 290, height: 250 };
function showBrief() {
  if (!fairyWin || fairyWin.isDestroyed()) return;
  const fb = fairyWin.getBounds();
  const wa = screen.getDisplayMatching(fb).workArea;
  const left = fb.x - BRIEF.width + 20 >= wa.x;
  const b = clampToScreen({ x: left ? fb.x - BRIEF.width + 20 : fb.x + fb.width - 20, y: fb.y + 10, ...BRIEF });
  if (briefWin && !briefWin.isDestroyed()) {
    briefWin.setBounds(b);
    briefWin.webContents.send('brief:refresh');
    briefWin.showInactive();
    return;
  }
  briefWin = new BrowserWindow({
    ...b, show: false, transparent: true, frame: false, resizable: false, hasShadow: false, focusable: false,
    alwaysOnTop: true, skipTaskbar: true, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  pinOnTop(briefWin);
  briefWin.on('closed', () => { briefWin = null; });
  briefWin.loadFile(uiFile('brief.html'));
  briefWin.once('ready-to-show', () => briefWin.showInactive());
}
const hideBrief = () => { if (briefWin && !briefWin.isDestroyed()) briefWin.hide(); };
ipcMain.on('brief:show', showBrief);
ipcMain.on('brief:hide', hideBrief);
ipcMain.on('brief:resize', (_e, h) => {
  if (!briefWin || briefWin.isDestroyed()) return;
  const b = briefWin.getBounds();
  briefWin.setBounds(clampToScreen({ ...b, height: Math.max(120, Math.min(420, Math.round(h))) }));
});

/* ───────── 화면 돌아다니기: 날기 / 걷기 / 작업 중엔 아래에서 연구 ───────── */
const fly = { target: null, rest: 60, dragging: false, hold: false, urgent: false, vx: 0, vy: 0, walk: false, besideChart: false, mode: '' };
const wanderOn = () => state.wander !== false;
const workArea = () => screen.getDisplayMatching(fairyWin.getBounds()).workArea;
const floorY = () => { const wa = workArea(); return wa.y + wa.height - SMALL.height + 18; }; // 발이 화면 아래에 닿게

function randomTarget() {
  const wa = workArea();
  const [x, y] = fairyWin.getPosition();
  // 3번 중 1번은 바닥을 걸어다님
  if (Math.random() < 0.4) {
    if (Math.abs(y - floorY()) > 4) return { x, y: floorY() }; // 먼저 바닥으로 내려감
    fly.walk = true;
    return { x: wa.x + Math.random() * (wa.width - SMALL.width), y: floorY() };
  }
  return { x: wa.x + Math.random() * (wa.width - SMALL.width), y: wa.y + Math.random() * (wa.height - SMALL.height) };
}

// 사용자가 작업 중인지: 최근 20초 중 대부분 키보드/마우스를 쓰고 있으면 작업 중
const activity = [];
let working = false;
function checkWorking() {
  let idle = 0;
  try { idle = powerMonitor.getSystemIdleTime(); } catch { return; }
  activity.push(idle <= 2);
  if (activity.length > 10) activity.shift();
  const busy = activity.filter(Boolean).length;
  const next = working ? idle < 45 : busy >= 8;
  if (next === working) return;
  working = next;
  if (working) { fly.target = null; fly.walk = false; fly.rest = 0; }
  else fly.rest = 30 * 2;
  sendFly();
}
setInterval(checkWorking, 2000);

function sendFly(extra = {}) {
  if (!fairyWin || fairyWin.isDestroyed()) return;
  fairyWin.webContents.send('fly:state', { flying: false, walking: false, dir: 0, researching: researching(), ...extra });
}
const researching = () => working && !fly.urgent && !fly.besideChart && !expanded && state.research !== false;

function flyTick() {
  if (!fairyWin || fairyWin.isDestroyed() || expanded || fly.dragging || fly.menu) return;
  // 작업 중: 화면 오른쪽 아래로 가서 앉아서 연구
  if (researching() && !fly.target) {
    const wa = workArea();
    const [x, y] = fairyWin.getPosition();
    const spot = { x: wa.x + wa.width - SMALL.width - 24, y: floorY() };
    if (Math.hypot(spot.x - x, spot.y - y) > 3) fly.target = spot;
    else return;
  }
  if (fly.hold && !fly.urgent && !fly.besideChart) return;
  if (!fly.target && (fly.besideChart || (!wanderOn() && !fly.urgent))) return;
  if (fly.rest > 0) { fly.rest--; return; }
  if (!fly.target) fly.target = randomTarget();

  const [x, y] = fairyWin.getPosition();
  const dx = fly.target.x - x, dy = fly.target.y - y;
  const dist = Math.hypot(dx, dy);
  if (dist < 3) {
    fairyWin.setPosition(Math.round(fly.target.x), Math.round(fly.target.y));
    fly.target = null;
    fly.vx = fly.vy = 0;
    fly.rest = 30 * (fly.urgent ? 10 : 4 + Math.random() * 14); // 혼낼 땐 10초, 평소엔 4~18초 쉬기
    fly.urgent = false;
    fly.walk = false;
    sendFly();
    return;
  }
  if (fly.walk) { // 바닥 걷기: 천천히, 좌우로만
    const step = Math.sign(dx) * Math.min(1.6, Math.abs(dx));
    fairyWin.setPosition(Math.round(x + step), Math.round(fly.target.y));
    sendFly({ walking: true, dir: Math.sign(dx) });
    return;
  }
  const max = fly.urgent ? 14 : fly.besideChart || researching() ? 9 : 3.2;
  const speed = Math.min(max, dist / 12 + 0.8);
  fly.vx += (dx / dist * speed - fly.vx) * 0.12;
  fly.vy += (dy / dist * speed - fly.vy) * 0.12;
  fairyWin.setPosition(Math.round(x + fly.vx), Math.round(y + fly.vy));
  sendFly({ flying: true, dir: Math.sign(fly.vx) });
}
setInterval(flyTick, 33);

// 혼낼 때: 화면 한가운데로 날아온다
ipcMain.on('fly:come', () => {
  if (expanded) return;
  const wa = screen.getDisplayMatching(fairyWin.getBounds()).workArea;
  fly.target = { x: wa.x + wa.width / 2 - SMALL.width / 2, y: wa.y + wa.height / 2 - SMALL.height / 2 };
  fly.urgent = true;
  fly.walk = false;
  fly.rest = 0;
});
// 마우스를 올리면 멈춰서 누르기 쉽게
ipcMain.on('fly:hold', (_e, on) => { fly.hold = on; if (on && !fly.besideChart) sendFly(); });

// 드래그: 실제 커서 위치로 판정 (창이 움직이는 중에도 정확)
let drag = null;
ipcMain.on('drag:start', () => {
  if (drag) clearInterval(drag.timer);
  const c = screen.getCursorScreenPoint();
  const [x, y] = fairyWin.getPosition();
  fly.dragging = true;
  fly.target = null;
  drag = { cx: c.x, cy: c.y, x, y, moved: false };
  drag.timer = setInterval(() => {
    const p = screen.getCursorScreenPoint();
    const dx = p.x - drag.cx, dy = p.y - drag.cy;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    fairyWin.setPosition(Math.round(drag.x + dx), Math.round(drag.y + dy));
  }, 16);
});
ipcMain.handle('drag:end', () => {
  fly.dragging = false;
  if (!drag) return false;
  clearInterval(drag.timer);
  const moved = drag.moved;
  drag = null;
  if (moved) {
    fly.rest = 30 * 20; // 옮겨주면 20초는 그 자리에 있기
    fly.besideChart = false;
    const b = clampToScreen(fairyWin.getBounds());
    fairyWin.setBounds(b);
    const p = expanded
      ? { x: b.x + b.width / 2 - SMALL.width / 2, y: b.y + b.height - SMALL.height }
      : { x: b.x, y: b.y };
    state.pos = { x: Math.round(p.x), y: Math.round(p.y) };
    writeState();
  }
  return moved;
});

/* ───────── 대학생활 수첩 창 ───────── */
function openDashboard(page) {
  // 수첩 창은 아직 만드는 중
  if (!fs.existsSync(uiFile('dashboard.js'))) return;
  if (dashWin && !dashWin.isDestroyed()) {
    if (dashWin.isMinimized()) dashWin.restore();
    dashWin.show();
    dashWin.focus();
    if (page) dashWin.webContents.send('dash:goto', page);
    return;
  }
  dashWin = new BrowserWindow({
    width: 1180, height: 780, minWidth: 900, minHeight: 600,
    title: 'K박사의 대학생활 수첩',
    backgroundColor: '#fffaf7',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  dashWin.loadFile(uiFile('dashboard.html'), page ? { hash: page } : undefined);
}
ipcMain.on('dash:open', (_e, page) => openDashboard(page));

function setHair(v) {
  state = { ...state, hair: v };
  writeState();
  broadcast(null);
}
function setOutfit(o) {
  state = { ...state, outfit: o };
  writeState();
  broadcast(null);
}
ipcMain.on('menu:show', () => {
  const login = app.getLoginItemSettings().openAtLogin;
  const feed = (k) => { if (fairyWin && !fairyWin.isDestroyed()) fairyWin.webContents.send('gyul:feed', k); };
  const integ = [
    notion.status().connected
      ? { label: '노션', submenu: [
          { label: `"${notion.status().dbTitle}" 연결됨`, enabled: false },
          { label: '지금 동기화', click: () => runNotionSync() },
          { label: '연결 끊기', click: () => { notion.disconnect(); pushStatus(); } },
        ] }
      : { label: '노션 연결하기…', click: () => showChart('link') },
    lms.status().connected
      ? { label: 'LMS', submenu: [
          { label: `과제·시험 ${lms.status().items.length}개 연결됨`, enabled: false },
          { label: '지금 새로고침', click: () => lms.refresh().then(pushStatus) },
          { label: '연결 끊기', click: () => { lms.disconnect(); pushStatus(); } },
        ] }
      : { label: 'LMS 연결하기…', click: () => showChart('link') },
    everytime.status().connected
      ? { label: '에브리타임', submenu: [
          { label: `시간표 수업 ${everytime.status().subjects.length}개 연결됨`, enabled: false },
          { label: '지금 새로고침', click: () => refreshEverytime() },
          { label: '연결 끊기', click: () => ipcMain.emit('et:disconnect-menu') },
        ] }
      : { label: '에브리타임 연결하기…', click: () => showChart('link') },
    { label: '캘린더 연동', type: 'checkbox', checked: cal.on, click: () => { cal.on = !cal.on; fs.writeFileSync(calFile(), JSON.stringify({ on: cal.on })); if (cal.on) refreshCalendar(); else { cal.events = []; pushStatus(); } } },
  ];
  const menu = Menu.buildFromTemplate([
    { label: chartOpen() ? '진료 차트 닫기' : '진료 차트 열기', click: () => (chartOpen() ? chartWin.hide() : showChart()) },
    { type: 'separator' },
    { label: '간식 주기', submenu: [
      { label: '귤 🍊', click: () => feed('gyul') },
      { label: '햄버거 🍔', click: () => feed('burger') },
      { label: '커피 ☕', click: () => feed('coffee') },
    ] },
    { label: '중계 시키기 🎙️', click: () => feed('cast') },
    { label: '꾸미기', submenu: [
      { label: '옷 갈아입기', submenu: [
        { label: '흰 가운', type: 'radio', checked: !['santa', 'kutv', 'kutvb', 'suit', 'gesa', 'winter', 'wcoat', 'wknit'].includes(state.outfit), click: () => setOutfit('coat') },
        { label: 'KUTV 바람막이', type: 'radio', checked: state.outfit === 'kutv', click: () => setOutfit('kutv') },
        { label: 'KUTV 후리스 (검정)', type: 'radio', checked: state.outfit === 'kutvb', click: () => setOutfit('kutvb') },
        { label: '겨울 패딩 + 목도리 🧣', type: 'radio', checked: state.outfit === 'winter', click: () => setOutfit('winter') },
        { label: '겨울 코트 + 목도리 🧥', type: 'radio', checked: state.outfit === 'wcoat', click: () => setOutfit('wcoat') },
        { label: '겨울 니트 + 목도리 🧶', type: 'radio', checked: state.outfit === 'wknit', click: () => setOutfit('wknit') },
        { label: '정장', type: 'radio', checked: state.outfit === 'suit', click: () => setOutfit('suit') },
        { label: '게사펠슈타인 모드 🖤', type: 'radio', checked: state.outfit === 'gesa', click: () => setOutfit('gesa') },
        { label: '산타 바니 🎄', type: 'radio', checked: state.outfit === 'santa', click: () => setOutfit('santa') },
      ] },
      { label: '머리 바꾸기', submenu: [
        { label: '쉼표 머리', type: 'radio', checked: state.hair !== 'kkachi', click: () => setHair('comma') },
        { label: '까치집', type: 'radio', checked: state.hair === 'kkachi', click: () => setHair('kkachi') },
      ] },
      { type: 'separator' },
      { label: '마스크 (게사펠슈타인 모드)', type: 'checkbox', checked: !!state.mask, enabled: state.outfit === 'gesa', click: () => { state = { ...state, mask: !state.mask }; writeState(); broadcast(null); } },
      { label: '붐마이크 + 인터컴 (KUTV 옷)', type: 'checkbox', checked: !!state.boom, enabled: state.outfit === 'kutv' || state.outfit === 'kutvb', click: () => { state = { ...state, boom: !state.boom }; writeState(); broadcast(null); } },
    ] },
    { label: '움직임', submenu: [
      { label: '화면 돌아다니기', type: 'checkbox', checked: wanderOn(), click: () => { state.wander = !wanderOn(); writeState(); } },
      { label: '작업 중엔 아래에서 연구하기', type: 'checkbox', checked: state.research !== false, click: () => { state.research = state.research === false; writeState(); sendFly(); } },
    ] },
    { label: '연동', submenu: integ },
    { label: '설정', submenu: [
      { label: '컴퓨터 켤 때 같이 실행', type: 'checkbox', checked: login, click: () => app.setLoginItemSettings({ openAtLogin: !login }) },
      { label: '백업 폴더 열기', click: () => require('electron').shell.openPath(path.join(userDir(), 'backups')) },
    ] },
    { label: `업데이트 확인 (v${updater.version()})`, click: () => checkUpdate(true) },
    { type: 'separator' },
    { label: 'K박사 퇴근시키기 (종료)', click: () => app.quit() },
  ]);
  // 메뉴가 떠 있는 동안엔 박사가 제자리에 멈춤 (혹시 시작된 드래그도 끊기)
  if (drag) { clearInterval(drag.timer); drag = null; }
  fly.dragging = false;
  fly.menu = true;
  sendFly();
  menu.popup({ window: fairyWin, callback: () => { fly.menu = false; } });
});

/* ───────── Claude Code로 상담 ───────── */
ipcMain.handle('claude:ask', (e, { reqId, prompt, system, sessionId }) => {
  if (typeof prompt !== 'string' || !prompt.trim()) return { ok: false, error: 'empty' };
  return claude.ask(
    { prompt: prompt.slice(0, 20000), system: typeof system === 'string' ? system.slice(0, 8000) : undefined, sessionId: typeof sessionId === 'string' && /^[\w-]{8,80}$/.test(sessionId) ? sessionId : undefined },
    (text) => { if (!e.sender.isDestroyed()) e.sender.send('claude:delta', { reqId, text }); }
  );
});
ipcMain.handle('claude:login', () => claude.openLoginTerminal());

/* ───────── 연동: 맥 캘린더 · 노션 ───────── */
const calFile = () => path.join(userDir(), 'calendar.json');
const cal = { on: true, events: [], error: null, updated: null, loading: false };
try { cal.on = JSON.parse(fs.readFileSync(calFile(), 'utf8')).on !== false; } catch {} // 기본으로 켜짐

function sendAll(ch, data) {
  for (const w of [fairyWin, dashWin, chartWin, briefWin]) if (w && !w.isDestroyed()) w.webContents.send(ch, data);
}
const calStatus = () => ({ denyKind: calendar.lastDenied(), on: cal.on, events: cal.events, error: cal.error, updated: cal.updated, loading: cal.loading, mac: process.platform === 'darwin' });
const integrationStatus = () => ({ calendar: calStatus(), notion: notion.status(), lms: lms.status(), everytime: everytime.status() });

async function refreshEverytime() { const st = await everytime.refresh(); pushStatus(); return st; }

const pushStatus = () => sendAll('integrations:changed', integrationStatus());

async function refreshCalendar() {
  if (!cal.on || cal.loading) return calStatus();
  cal.loading = true; pushStatus();
  const from = new Date(); from.setHours(0, 0, 0, 0);
  const r = await calendar.list(from.getTime(), from.getTime() + 8 * 86400000); // 오늘부터 일주일
  cal.loading = false;
  if (r.events) { cal.events = r.events.slice(0, 300); cal.error = null; cal.updated = Date.now(); } else cal.error = r.error;
  pushStatus();
  return calStatus();
}

ipcMain.handle('int:status', () => integrationStatus());
ipcMain.handle('cal:enable', async (_e, on) => {
  cal.on = !!on;
  fs.writeFileSync(calFile(), JSON.stringify({ on: cal.on }));
  if (!cal.on) { cal.events = []; cal.error = null; pushStatus(); return calStatus(); }
  return refreshCalendar();
});
ipcMain.handle('cal:refresh', () => refreshCalendar());
ipcMain.on('cal:settings', () => require('electron').shell.openExternal('x-apple.systempreferences:com.apple.preference.security?' + (calendar.lastDenied() === 'automation' ? 'Privacy_Automation' : 'Privacy_Calendars')));
ipcMain.handle('cal:add', async (_e, a) => {
  if (!cal.on) return { error: 'off' };
  const start = Number(a?.start), end = Number(a?.end) || start + 3600000;
  if (typeof a?.title !== 'string' || !a.title.trim() || !Number.isFinite(start) || end < start) return { error: 'bad' };
  const r = await calendar.add({ title: a.title.trim().slice(0, 200), start, end, allDay: !!a.allDay });
  if (r.ok) refreshCalendar();
  return r;
});

let notionTimer;
function scheduleNotionSync(ms = 8000) {
  if (!notion.status().connected) return;
  clearTimeout(notionTimer);
  notionTimer = setTimeout(runNotionSync, ms);
}
async function runNotionSync() {
  const r = await notion.sync(() => state.todos || [], (todos) => {
    if (JSON.stringify(todos) === JSON.stringify(state.todos)) return;
    state = { ...state, todos };
    writeState();
    broadcast(null);
  });
  pushStatus();
  return r;
}
ipcMain.handle('notion:connect', async (_e, { token, link } = {}) => {
  const r = await notion.connect(token, link);
  if (r.ok) await runNotionSync();
  pushStatus();
  return { ...r, status: notion.status() };
});
ipcMain.handle('notion:disconnect', () => { const st = notion.disconnect(); pushStatus(); return st; });
ipcMain.handle('notion:sync', () => runNotionSync());
ipcMain.handle('lms:connect', async (_e, url) => { const r = await lms.connect(url); pushStatus(); return r; });
ipcMain.handle('lms:disconnect', () => { const st = lms.disconnect(); pushStatus(); return st; });
ipcMain.handle('et:connect', async (_e, url) => { const r = await everytime.connect(url); pushStatus(); return r; });
ipcMain.handle('et:disconnect', () => {
  const st = everytime.disconnect();
  if (state && Array.isArray(state.courses)) { state.courses = state.courses.filter((c) => c.source !== 'everytime'); writeState(); broadcast(); }
  pushStatus(); return st;
});
ipcMain.handle('et:refresh', () => refreshEverytime());
ipcMain.on('et:disconnect-menu', () => {
  everytime.disconnect();
  if (state && Array.isArray(state.courses)) { state.courses = state.courses.filter((c) => c.source !== 'everytime'); writeState(); broadcast(); }
  pushStatus();
});
ipcMain.handle('lms:refresh', async () => { const st = await lms.refresh(); pushStatus(); return st; });

/* ───────── 자동 업데이트 ───────── */
// 새 버전을 받으면 앱을 다시 켜서 적용한다 (로더가 새 버전을 골라 실행)
function restartApp() {
  app.relaunch();
  app.quit(); // before-quit에서 상태 저장
}

async function checkUpdate(manual = false) {
  let r;
  try {
    r = await updater.check();
  } catch (err) {
    if (manual) dialog.showErrorBox('업데이트 확인 실패', `인터넷 연결을 확인해 줘.\n${err.message}`);
    return;
  }
  if (r.status === 'updated' || r.status === 'ready') {
    if (!manual) {
      if (expanded || chartOpen()) return; // 차트 쓰는 중이면 다음 확인 때 적용
      return restartApp();
    }
    const { response } = await dialog.showMessageBox({
      message: `새 버전 v${r.version} 받았어.`, detail: r.notes || '', buttons: ['지금 다시 켜기', '나중에'], defaultId: 0,
    });
    if (response === 0) restartApp();
  } else if (manual) {
    const msg = {
      latest: `이미 최신이야 (v${r.version})`,
      reinstall: '이번 업데이트는 앱을 새로 받아서 설치해야 해.',
      off: '업데이트 받을 저장소가 아직 설정 안 됐어.',
    }[r.status];
    dialog.showMessageBox({ message: msg });
  }
}

app.whenReady().then(async () => {
  // Dock 아이콘: K박사 안경 반짝 (자동 업데이트로 바뀜)
  try { if (app.dock) app.dock.setIcon(path.join(__dirname, 'src', 'icon.png')); } catch {}
  state = readState();
  try { dailyBackup(); } catch (err) { console.error('backup failed', err); }
  // 켤 때 최대 4초 동안 업데이트 확인 후 창 띄우기 (인터넷 없으면 그냥 켜짐)
  const first = await Promise.race([updater.check().catch((e) => { console.error('update', e.message); return null; }), new Promise((r) => setTimeout(() => r(null), 4000))]);
  if (first && first.status === 'updated') return restartApp(); // 켜자마자 새 버전이면 바로 적용
  setTimeout(createFairy, process.platform === 'linux' ? 300 : 0);
  setTimeout(() => updater.healthy(), 20000);
  refreshCalendar();
  setInterval(refreshCalendar, 10 * 60 * 1000); // 10분마다 일정 새로고침
  scheduleNotionSync(3000);
  lms.refresh().then(pushStatus);
  setInterval(() => lms.refresh().then(pushStatus), 30 * 60 * 1000); // 30분마다 LMS 마감 새로고침
  refreshEverytime();
  setInterval(refreshEverytime, 6 * 60 * 60 * 1000); // 6시간마다 시간표 새로고침
  setInterval(() => scheduleNotionSync(0), 5 * 60 * 1000); // 5분마다 노션 동기화 // 20초 무사히 버티면 이 버전은 정상
  // 예전 방식 업데이트 폴더 정리
  try { fs.rmSync(path.join(app.getPath('userData'), 'ui-updates'), { recursive: true, force: true }); } catch {}
  setInterval(() => checkUpdate(false), 3 * 60 * 60 * 1000); // 3시간마다
});
// 수첩 창을 닫아도 요정은 남아 있다
app.on('window-all-closed', () => {});
app.on('before-quit', () => {
  updater.healthy(); // 정상 종료 = 이 버전은 문제없음
  if (fairyWin && !fairyWin.isDestroyed() && !expanded) {
    const b = fairyWin.getBounds();
    state.pos = { x: b.x, y: b.y };
  }
  writeState(true);
});
