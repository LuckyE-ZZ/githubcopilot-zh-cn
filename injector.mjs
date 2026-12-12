// GitHub Copilot 中文注入器：常驻，负责启动应用 + 往 WebView2 里灌翻译脚本
// node injector.mjs            启动应用并注入
// node injector.mjs --attach   只注入（应用已在运行）
// node injector.mjs --once     注入一次就退出（调试用）
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { buildScript } from './zh.mjs';
import dict from './dict.mjs';

const PORT = process.env.CDP_PORT || 9333;

// 应用路径：环境变量 COPILOT_APP > 同目录 config.json 的 appPath > 常见安装位置探测
function resolveApp() {
  if (process.env.COPILOT_APP) return process.env.COPILOT_APP;
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'config.json'), 'utf8'));
    if (cfg.appPath) return cfg.appPath;
  } catch { }
  const guesses = [
    'D:\\GITHUB\\GitHub Copilot\\github.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'GitHub Copilot', 'github.exe'),
    'C:\\Program Files\\GitHub Copilot\\github.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'github-copilot', 'github.exe'),
  ];
  for (const g of guesses) { try { if (fs.existsSync(g)) return g; } catch { } }
  return guesses[0];
}

const APP = resolveApp();
const APP_DIR = path.dirname(APP);
const LOG = path.join(import.meta.dirname, 'zh.log');
const args = process.argv.slice(2);
const attachOnly = args.includes('--attach');
const once = args.includes('--once');

function log(msg) {
  const line = `[${new Date().toISOString().slice(11, 19)}] ${msg}`;
  try { fs.appendFileSync(LOG, line + '\n'); } catch { }
  if (process.stdout.isTTY) console.log(line);
}

// 词典拍平
const flat = { ...dict.ui };
const payload = buildScript(flat, {});

async function targets() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(2500) });
    return await r.json();
  } catch { return null; }
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    let closed = false;
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const { res, rej } = pending.get(m.id);
        pending.delete(m.id);
        m.error ? rej(new Error(JSON.stringify(m.error).slice(0, 200))) : res(m.result);
      }
    };
    ws.onclose = () => { closed = true; };
    ws.onerror = () => { closed = true; };
    ws.onopen = () => resolve({
      get closed() { return closed; },
      send(method, params = {}) {
        const mid = ++id;
        return new Promise((res, rej) => {
          if (closed) return rej(new Error('closed'));
          pending.set(mid, { res, rej });
          ws.send(JSON.stringify({ id: mid, method, params }));
          setTimeout(() => {
            if (pending.has(mid)) { pending.delete(mid); rej(new Error('timeout ' + method)); }
          }, 15000);
        });
      },
      close() { try { ws.close(); } catch { } }
    });
  });
}

async function injectInto(target) {
  const c = await connect(target.webSocketDebuggerUrl);
  try {
    await c.send('Page.enable');
    await c.send('Runtime.enable');
    await c.send('Page.addScriptToEvaluateOnNewDocument', { source: payload });
    const r = await c.send('Runtime.evaluate', {
      expression: payload, returnByValue: true, allowUnsafeEvalBlockedByCSP: true
    });
    const v = r.result && r.result.value;
    log('注入结果: ' + JSON.stringify(v) + (r.exceptionDetails ? ' EXC ' + JSON.stringify(r.exceptionDetails).slice(0, 300) : ''));
    return c;
  } catch (e) {
    try { c.close(); } catch { }
    throw e;
  }
}

function launchApp() {
  log('启动应用: ' + APP);
  const child = spawn(APP, [], { cwd: APP_DIR, detached: true, stdio: 'ignore' });
  child.unref();
  return child;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// —— 单实例锁（带心跳）：避免双击多次开出好几个注入器，也避免僵尸实例永久占位 ——
const LOCK = path.join(import.meta.dirname, 'injector.lock');
const STALE_MS = 25000;          // 心跳超过这个时间没更新，视为僵尸
function alive(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }
function lockIsLive() {
  try {
    const st = fs.statSync(LOCK);
    if (Date.now() - st.mtimeMs > STALE_MS) return false;   // 心跳早已停 → 僵尸
    const pid = parseInt(fs.readFileSync(LOCK, 'utf8'), 10);
    return pid > 0 && pid !== process.pid && alive(pid);
  } catch { return false; }
}
function acquireLock() {
  if (lockIsLive()) return false;
  fs.writeFileSync(LOCK, String(process.pid));
  return true;
}
let hb = null;
function startHeartbeat() {
  hb = setInterval(() => {
    try { const now = new Date(); fs.utimesSync(LOCK, now, now); } catch { }
  }, 8000);
  if (hb.unref) hb.unref();
}
function releaseLock() {
  try {
    if (hb) clearInterval(hb);
    if (parseInt(fs.readFileSync(LOCK, 'utf8'), 10) === process.pid) fs.unlinkSync(LOCK);
  } catch { }
}
process.on('exit', releaseLock);
process.on('SIGINT', () => process.exit(0));

async function main() {
  if (!acquireLock()) {
    process.exit(0);
  }
  startHeartbeat();
  fs.writeFileSync(LOG, '');
  log('=== GitHub Copilot 中文注入器启动 ===');
  log('词典条目: ' + Object.keys(flat).length);
  if (!attachOnly && !fs.existsSync(APP)) {
    log('找不到应用: ' + APP);
    log('请在 config.json 里写 {"appPath": "D:\\\\你的路径\\\\GitHub Copilot\\\\github.exe"}，或设环境变量 COPILOT_APP');
    process.exit(1);
  }
  if (!attachOnly) {
    const t = await targets();
    if (t && t.length) {
      log('检测到应用已在运行，直接注入');
    } else {
      launchApp();
    }
  }

  let c = null;
  let currentId = null;
  let fails = 0;

  for (;;) {
    const list = await targets();
    if (!list) {
      fails++;
      if (fails === 3) {
        // 再给一次机会：可能是刚启动
        if (c) { try { c.close(); } catch { } c = null; currentId = null; }
      }
      if (fails > 15) { log('应用已退出，注入器收工'); process.exit(0); }
      await sleep(1000);
      continue;
    }
    fails = 0;
    const page = list.find(t => t.type === 'page' && /tauri\.localhost/.test(t.url || ''));
    if (!page) { await sleep(800); continue; }

    if (!c || page.id !== currentId || c.closed) {
      if (c) { try { c.close(); } catch { } }
      log('连接页面 target ' + page.id.slice(0, 8) + ' ' + page.url);
      try {
        c = await injectInto(page);
        currentId = page.id;
        if (once) { log('--once 完成，退出'); c.close(); process.exit(0); }
      } catch (e) {
        log('注入失败: ' + e.message);
        c = null; currentId = null;
        await sleep(1200);
        continue;
      }
    }
    // 已连上并注入成功 → 低频巡检即可（省 CPU：每 6 秒一次轻量探测）
    await sleep(c && currentId ? 6000 : 2500);
  }
}

main().catch(e => { log('致命错误: ' + (e && e.stack || e)); process.exit(1); });
