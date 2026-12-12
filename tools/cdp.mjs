// 极简 CDP 客户端：连 GitHub Copilot 的 WebView2 页面
// 用法: node cdp.mjs eval "<js表达式>"
//       node cdp.mjs dom            -> 抓全部可见文本 + 可翻译属性
//       node cdp.mjs shot <文件>     -> 截图
//       node cdp.mjs inject <文件js> -> Page.addScriptToEvaluateOnNewDocument 并立即执行
const PORT = process.env.CDP_PORT || 9333;

async function getPageWs() {
  const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  const list = await r.json();
  const page = list.find(t => t.type === 'page' && t.url.includes('tauri.localhost'));
  if (!page) throw new Error('没找到页面 target');
  return page.webSocketDebuggerUrl;
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
      }
    };
    ws.onerror = (e) => reject(new Error('ws error ' + e.message));
    ws.onopen = () => resolve({
      send(method, params = {}) {
        const mid = ++id;
        return new Promise((res, rej) => {
          pending.set(mid, { res, rej });
          ws.send(JSON.stringify({ id: mid, method, params }));
          setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); rej(new Error('timeout ' + method)); } }, 20000);
        });
      },
      close() { ws.close(); }
    });
  });
}

async function evaluate(c, expression, awaitPromise = false) {
  const r = await c.send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise, allowUnsafeEvalBlockedByCSP: true
  });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
}

const DOM_PROBE = String.raw`
(() => {
  const out = { texts: [], attrs: [] };
  const seenText = new Set(), seenAttr = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const t = n.nodeValue.replace(/\s+/g, ' ').trim();
    if (!t || !/[A-Za-z]/.test(t)) continue;
    if (seenText.has(t)) continue;
    seenText.add(t);
    const el = n.parentElement;
    out.texts.push({ t, tag: el ? el.tagName.toLowerCase() : '', cls: el ? (el.className || '').toString().slice(0, 60) : '' });
  }
  const ATTRS = ['placeholder','title','aria-label','aria-description','alt','value','data-placeholder'];
  for (const el of document.querySelectorAll('*')) {
    for (const a of ATTRS) {
      const v = el.getAttribute && el.getAttribute(a);
      if (v && /[A-Za-z]/.test(v)) {
        const key = a + '=' + v;
        if (seenAttr.has(key)) continue;
        seenAttr.add(key);
        out.attrs.push({ a, v, tag: el.tagName.toLowerCase() });
      }
    }
  }
  out.title = document.title;
  out.url = location.href;
  out.htmlLen = document.documentElement.outerHTML.length;
  return out;
})()
`;

const [cmd, ...rest] = process.argv.slice(2);
const ws = await getPageWs();
const c = await connect(ws);
try {
  if (cmd === 'eval') {
    const v = await evaluate(c, rest.join(' '), true);
    console.log(typeof v === 'string' ? v : JSON.stringify(v, null, 2));
  } else if (cmd === 'dom') {
    const v = await evaluate(c, DOM_PROBE);
    console.log(JSON.stringify(v, null, 1));
  } else if (cmd === 'shot') {
    const r = await c.send('Page.captureScreenshot', { format: 'png' });
    const fs = await import('node:fs');
    fs.writeFileSync(rest[0] || 'shot.png', Buffer.from(r.data, 'base64'));
    console.log('saved ' + (rest[0] || 'shot.png'));
  } else if (cmd === 'inject') {
    const fs = await import('node:fs');
    const src = fs.readFileSync(rest[0], 'utf8');
    await c.send('Page.addScriptToEvaluateOnNewDocument', { source: src });
    const v = await evaluate(c, src, true);
    console.log('injected; result=' + JSON.stringify(v));
  } else {
    console.log('usage: node cdp.mjs eval|dom|shot|inject ...');
  }
} finally {
  c.close();
}
