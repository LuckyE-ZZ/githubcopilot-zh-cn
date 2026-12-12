// 界面文案扫描器：用真实鼠标事件点击控件，逐步抓取 DOM 文案
// 用法: node sweep.mjs steps.json out.json
// steps: [{ "do": "click", "sel": "aria:Settings, Ctrl + Comma" },
//         { "do": "snap", "label": "settings" },
//         { "do": "key", "combo": "Escape" }]
const PORT = process.env.CDP_PORT || 9333;
const fs = await import('node:fs');

async function pageWs() {
  const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  const list = await r.json();
  const p = list.find(t => t.type === 'page' && t.url.includes('tauri.localhost'));
  if (!p) throw new Error('no page target');
  return p.webSocketDebuggerUrl;
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0; const pending = new Map();
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const { res, rej } = pending.get(m.id); pending.delete(m.id);
        m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
      }
    };
    ws.onerror = (e) => reject(new Error('ws ' + e.message));
    ws.onopen = () => resolve({
      send(method, params = {}) {
        const mid = ++id;
        return new Promise((res, rej) => {
          pending.set(mid, { res, rej });
          ws.send(JSON.stringify({ id: mid, method, params }));
          setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); rej(new Error('timeout ' + method)); } }, 25000);
        });
      },
      close() { ws.close(); }
    });
  });
}

async function evaluate(c, expression, awaitPromise = false) {
  const r = await c.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise, allowUnsafeEvalBlockedByCSP: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 600));
  return r.result.value;
}

const SNAP = String.raw`
(() => {
  const texts = new Set(), attrs = new Map();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    const t = n.nodeValue.replace(/\s+/g, ' ').trim();
    if (!t || !/[A-Za-z]/.test(t)) continue;
    const el = n.parentElement;
    if (!el) continue;
    if (/^(script|style)$/i.test(el.tagName)) continue;
    texts.add(t);
  }
  for (const el of document.querySelectorAll('*')) {
    for (const a of ['placeholder','title','aria-label','aria-description','alt']) {
      const v = el.getAttribute && el.getAttribute(a);
      if (v && /[A-Za-z]/.test(v)) attrs.set(a + '|' + v, { a, v, tag: el.tagName.toLowerCase() });
    }
  }
  return { texts: [...texts], attrs: [...attrs.values()] };
})()
`;

const FIND = (sel) => {
  // sel 形如 aria:xxx（包含匹配，不区分大小写）/ text:xxx / css:xxx
  const i = sel.indexOf(':');
  const kind = sel.slice(0, i), val = sel.slice(i + 1);
  const J = JSON.stringify(val);
  if (kind === 'aria') {
    return `(() => {
      const v = ${J}.toLowerCase();
      const all = [...document.querySelectorAll('[aria-label]')];
      const exact = all.find(e => (e.getAttribute('aria-label')||'').toLowerCase() === v);
      const el = exact || all.find(e => (e.getAttribute('aria-label')||'').toLowerCase().includes(v));
      return el || null;
    })()`;
  }
  if (kind === 'text') {
    return `(() => {
      const v = ${J}.toLowerCase();
      const all = [...document.querySelectorAll('button,[role=button],[role=menuitem],[role=option],[role=tab],a,li,div,span')];
      const cand = all.filter(e => {
        const t = (e.innerText||'').replace(/\\s+/g,' ').trim().toLowerCase();
        return t === v;
      });
      if (cand.length) return cand[0];
      const loose = all.filter(e => {
        const t = (e.innerText||'').replace(/\\s+/g,' ').trim().toLowerCase();
        return t.includes(v) && t.length < v.length + 40;
      });
      return loose.sort((a,b)=>(a.innerText||'').length-(b.innerText||'').length)[0] || null;
    })()`;
  }
  return `document.querySelector(${J})`;
};

const RECT = `(() => { const el = __EL__; if(!el) return null; el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return { x: r.x + r.width/2, y: r.y + r.height/2, w: r.width, h: r.height, txt: (el.innerText||'').replace(/\\s+/g,' ').trim().slice(0,80), al: el.getAttribute('aria-label') }; })()`;

const [stepsFile, outFile] = process.argv.slice(2);
const steps = JSON.parse(fs.readFileSync(stepsFile, 'utf8'));
const c = await connect(await pageWs());
const out = [];
try {
  for (const st of steps) {
    const rec = { step: st, ok: true };
    try {
      if (st.do === 'click') {
        const expr = RECT.replace('__EL__', FIND(st.sel));
        const rect = await evaluate(c, expr);
        if (!rect || rect.w === 0) { rec.ok = false; rec.err = 'not found: ' + st.sel; out.push(rec); continue; }
        rec.target = { txt: rect.txt, al: rect.al };
        const base = { x: rect.x, y: rect.y, button: 'left', clickCount: 1, buttons: 1 };
        await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: base.x, y: base.y, button: 'none', buttons: 0 });
        await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base, pointerType: 'mouse' });
        await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base, buttons: 0, pointerType: 'mouse' });
      } else if (st.do === 'key') {
        const parts = st.combo.split('+').map(s => s.trim());
        const key = parts.pop();
        const mods = parts.map(p => ({ Control: 2, Ctrl: 2, Alt: 1, Shift: 8, Meta: 4 }[p] || 0)).reduce((a, b) => a | b, 0);
        const vk = { Escape: 27, Enter: 13, Tab: 9 }[key] || key.toUpperCase().charCodeAt(0);
        await c.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, windowsVirtualKeyCode: vk, modifiers: mods });
        await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key, windowsVirtualKeyCode: vk, modifiers: mods });
      } else if (st.do === 'type') {
        await c.send('Input.insertText', { text: st.text });
      }
      if (st.wait !== 0) await new Promise(r => setTimeout(r, st.wait ?? 700));
      if (st.snap || st.do === 'snap') {
        const s = await evaluate(c, SNAP);
        out.push({ label: st.label || st.snap || String(steps.indexOf(st)), ...s });
        continue;
      }
    } catch (e) {
      rec.ok = false; rec.err = String(e).slice(0, 300);
    }
    out.push(rec);
  }
} finally { c.close(); }
fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
console.log('wrote ' + outFile + ' (' + out.length + ' records)');
