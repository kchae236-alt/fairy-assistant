// 맥에 설치된 Claude Code(claude CLI)를 불러서 대답을 받는다. 사용자의 Claude 구독으로 동작.
const { app } = require('electron');
const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const HOME = os.homedir();
const EXTRA_PATH = [
  path.join(HOME, '.local/bin'),
  path.join(HOME, '.claude/local'),
  '/opt/homebrew/bin',
  '/usr/local/bin',
  path.join(HOME, '.npm-global/bin'),
  path.join(HOME, '.volta/bin'),
  path.join(HOME, '.bun/bin'),
];

let found = null;
// 앱으로 켜면 PATH가 짧아서, 흔한 설치 위치와 로그인 셸에서 claude를 찾는다
function findClaude() {
  if (found && fs.existsSync(found)) return Promise.resolve(found);
  for (const dir of EXTRA_PATH) {
    const p = path.join(dir, 'claude');
    if (fs.existsSync(p)) return Promise.resolve((found = p));
  }
  if (process.platform === 'win32') return Promise.resolve(null);
  const shell = process.env.SHELL || '/bin/zsh';
  return new Promise((resolve) => {
    execFile(shell, ['-lic', 'command -v claude'], { timeout: 8000 }, (err, out) => {
      const p = String(out || '').trim().split('\n').pop();
      resolve(!err && p && p.startsWith('/') && fs.existsSync(p) ? (found = p) : null);
    });
  });
}

function envFor(bin) {
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY; // 구독으로 쓰도록 API 키는 넘기지 않음
  delete env.ANTHROPIC_AUTH_TOKEN;
  env.PATH = [path.dirname(bin), ...EXTRA_PATH, env.PATH || '/usr/bin:/bin'].join(path.delimiter);
  return env;
}

const LOGIN_RE = /log ?in|login|auth|api key|credential|subscription|unauthori[sz]ed|401/i;

// prompt를 보내고 글자가 나올 때마다 onDelta 호출. 결과: { ok, text, sessionId } 또는 { ok:false, error, detail }
async function ask({ prompt, system, sessionId }, onDelta) {
  const bin = await findClaude();
  if (!bin) return { ok: false, error: 'not_installed' };

  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--strict-mcp-config'];
  if (system) args.push('--system-prompt', system);
  if (sessionId) args.push('--resume', sessionId);
  args.push('--tools', ''); // 파일·명령 도구는 하나도 안 씀 (대화만)

  const cwd = path.join(app.getPath('userData'), 'claude-chat');
  fs.mkdirSync(cwd, { recursive: true });

  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(bin, args, { cwd, env: envFor(bin), stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (err) {
      resolve({ ok: false, error: 'spawn', detail: err.message });
      return;
    }
    let buf = '';
    let stderr = '';
    let result = null;
    let sid = null;
    let done = false;
    const finish = (r) => { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
    const timer = setTimeout(() => { child.kill(); finish({ ok: false, error: 'timeout' }); }, 3 * 60 * 1000);

    child.stdout.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let m;
        try { m = JSON.parse(line); } catch { continue; }
        if (m.session_id) sid = m.session_id;
        if (m.type === 'stream_event' && m.event?.type === 'content_block_delta' && m.event.delta?.type === 'text_delta') {
          onDelta(m.event.delta.text);
        } else if (m.type === 'result') {
          result = m;
        }
      }
    });
    child.stderr.on('data', (c) => { stderr += c; if (stderr.length > 8000) stderr = stderr.slice(-8000); });
    child.on('error', (err) => finish({ ok: false, error: err.code === 'ENOENT' ? 'not_installed' : 'spawn', detail: err.message }));
    child.on('close', (code) => {
      if (result && !result.is_error && result.subtype === 'success') {
        finish({ ok: true, text: String(result.result ?? ''), sessionId: result.session_id || sid });
        return;
      }
      const detail = [result?.result, ...(result?.errors || []), stderr].filter(Boolean).join('\n').trim().slice(0, 600);
      let error = 'failed';
      if (LOGIN_RE.test(detail)) error = 'login';
      else if (/limit|quota|usage/i.test(detail)) error = 'limit';
      else if (sessionId && /session|conversation|not found|No conversation/i.test(detail)) error = 'session';
      finish({ ok: false, error, detail: detail || `종료 코드 ${code}` });
    });

    child.stdin.end(prompt);
  });
}

// 맥: 터미널을 열어 claude를 실행 (처음 로그인용)
function openLoginTerminal() {
  if (process.platform !== 'darwin') return false;
  findClaude().then((bin) => {
    const cmd = bin ? `'${bin.replace(/'/g, `'\\''`)}'` : 'claude';
    execFile('osascript', ['-e', `tell application "Terminal" to do script "${cmd.replace(/"/g, '\\"')}"`, '-e', 'tell application "Terminal" to activate']);
  });
  return true;
}

module.exports = { ask, openLoginTerminal, findClaude };
