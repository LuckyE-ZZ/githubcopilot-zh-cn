// 页面内运行的翻译引擎（构建成字符串注入）
export function buildScript(dict, attrsDict) {
  const DICT = JSON.stringify(dict);
  const ADICT = JSON.stringify(attrsDict || {});
  // 版本指纹：词典/代码一变就换，新引擎会接管并弃用旧引擎
  const VERSION = (DICT.length + 7 * 13 + 31).toString(36) + '.2';
  return String.raw`
(() => {
  const VER = ${JSON.stringify(VERSION)};
  if (window.__GHCN_VER__ === VER) return 'already-active:' + VER;
  try { if (window.__GHCN_DISPOSE__) window.__GHCN_DISPOSE__(); } catch (e) { }
  window.__GHCN_ACTIVE__ = true;
  window.__GHCN_VER__ = VER;
  const DICT = ${DICT};
  const ADICT = ${ADICT};
  const KEYS = Object.keys(DICT).sort((a, b) => b.length - a.length);
  const MAXLEN = 700;

  // —— 快捷键识别 ——
  const SC_TOKEN = /^(?:Ctrl|Shift|Alt|Meta|Cmd|Win|Fn|F\d{1,2}|Enter|Return|Tab|Esc|Escape|Space|Spacebar|Backspace|Del|Delete|Home|End|PageUp|PageDown|Up|Down|Left|Right|Comma|Slash|Period|Minus|Equals|Plus|Bracket|Left\s+bracket|Right\s+bracket|Backtick|[A-Z0-9])$/i;
  function shortcutToks(tail) {
    if (!tail || tail.length > 40) return null;
    const toks = tail.split(/\s*\+\s*/).map(t => t.trim()).filter(Boolean);
    if (!toks.length || toks.length > 5) return null;
    if (!toks.every(t => SC_TOKEN.test(t))) return null;
    if (!toks.some(t => /^(Ctrl|Shift|Alt|Meta|Cmd|Win|Fn|⌘|⌥|⇧|⌃)$/i.test(t) || /^F\d{1,2}$/i.test(t))) {
      // 单字母也算（如 "N"），但只有 1~2 个 token 时才认
      if (!(toks.length <= 2 && /^[A-Z0-9]$/i.test(toks[toks.length - 1]))) return null;
    }
    return tail;
  }

  // —— 数字模板 ——
  const RULES = [
    [/^(\d+)\s+of\s+(\d+)\s+complete$/, (m) => '已完成 ' + m[1] + ' / ' + m[2]],
    [/^Not installed\s*·\s*(.+)$/, (m) => '未安装 · ' + m[1]],
    [/^Chat messages used:\s*(\d+)%$/, (m) => '已用聊天消息：' + m[1] + '%'],
    [/^resets in\s+(\d+)d$/, (m) => m[1] + ' 天后重置'],
    [/^Up to date\. Last checked on (.+)$/, (m) => '已是最新版本。上次检查：' + zhDate(m[1])],
    [/^Released\s+(\d{4}-\d{2}-\d{2})\s*\(UTC\)\.\s*Marked New for seven days after release\.$/, (m) => '发布于 ' + m[1] + '（UTC）。发布后 7 天内标记为「新」。'],
    [/^(\d+)\s+of\s+(\d+)\s+complete$/, (m) => '已完成 ' + m[1] + ' / ' + m[2]],
    [/^Checking installed plugins$/, () => '正在检查已安装插件'],
    [/^Model provider status checked: (\d+) connected\.$/, (m) => '模型提供方状态已检查：已连接 ' + m[1] + ' 个。'],
    [/^(\d+) days? ago$/, (m) => m[1] + ' 天前'],
    [/^(\d+) minutes? ago$/, (m) => m[1] + ' 分钟前'],
    [/^(\d+) hours? ago$/, (m) => m[1] + ' 小时前'],
    [/^(\d+)\s+selected$/, (m) => '已选 ' + m[1] + ' 项'],
    [/^Completed\s*·\s*(\d+)$/, (m) => '已完成 · ' + m[1]],
    [/^Completed\s*[·•]$/, () => '已完成 ·'],
    [/^In progress\s*[·•]$/, () => '进行中 ·'],
    [/^In progress\s*·\s*(\d+)$/, (m) => '进行中 · ' + m[1]],
    [/^(\d+)\s+of\s+(\d+)$/, (m) => m[1] + ' / ' + m[2]],
  ];

  const MONTHS = { January:1,February:2,March:3,April:4,May:5,June:6,July:7,August:8,September:9,October:10,November:11,December:12,
    Jan:1,Feb:2,Mar:3,Apr:4,Jun:6,Jul:7,Aug:8,Sep:9,Oct:10,Nov:11,Dec:12 };
  function zhDate(s) {
    const m = s.match(/^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})(?:,\s*at\s*(\d{1,2}):(\d{2})\s*(AM|PM))?$/);
    if (!m) return s;
    const mo = MONTHS[m[1]] || 0;
    let out = m[3] + '年' + mo + '月' + m[2] + '日';
    if (m[4]) {
      let h = parseInt(m[4], 10);
      const ap = (m[6] || '').toUpperCase();
      if (ap === 'PM' && h < 12) h += 12;
      if (ap === 'AM' && h === 12) h = 0;
      out += ' ' + String(h).padStart(2, '0') + ':' + m[5];
    }
    return out;
  }

  function translate(raw) {
    const s = raw.replace(/\s+/g, ' ').trim();
    if (!s) return null;
    if (Object.prototype.hasOwnProperty.call(DICT, s)) return DICT[s];
    for (const [re, fn] of RULES) {
      const m = s.match(re);
      if (m) return fn(m);
    }
    // 按逗号分段：末段若是快捷键 → 用中文括号包起来；每段单独查词典
    const segs = s.split(/[,，]\s+/);
    if (segs.length >= 2 && segs.length <= 5) {
      const sc = shortcutToks(segs[segs.length - 1]);
      const headSegs = sc ? segs.slice(0, -1) : segs.slice();
      const mapped = headSegs.map(x => Object.prototype.hasOwnProperty.call(DICT, x) ? DICT[x] : x);
      const changed = mapped.some((x, i) => x !== headSegs[i]);
      if (changed) {
        const core = mapped.join('，');
        return sc ? core + '（' + sc + '）' : core;
      }
    }
    return null;
  }

  // —— 是否应跳过该节点 ——
  const SKIP_TAGS = new Set(['SCRIPT','STYLE','TEXTAREA','INPUT','CODE','PRE','KBD','SAMP','SVG','MATH','NOSCRIPT','IFRAME']);
  const SKIP_SEL = '[contenteditable="true"],[contenteditable=""],.monaco-editor,.monaco-scrollable-element,[data-ghcn-skip],.cm-editor,.xterm,.markdown-body,pre,code';
  function skipNode(node) {
    let el = node.nodeType === 1 ? node : node.parentElement;
    let depth = 0;
    while (el && depth < 12) {
      if (el.nodeType === 1) {
        if (SKIP_TAGS.has(el.tagName)) return true;
        if (el.hasAttribute && (el.hasAttribute('contenteditable') && el.getAttribute('contenteditable') !== 'false')) return true;
        const cls = el.className;
        if (typeof cls === 'string' && /monaco|cm-editor|xterm|markdown-body|prose|hljs/.test(cls)) return true;
      }
      el = el.parentElement; depth++;
    }
    return false;
  }

  let hits = 0, applied = 0;
  function doText(node) {
    const raw = node.nodeValue;
    if (!raw || raw.length > MAXLEN) return;
    if (!/[A-Za-z]/.test(raw)) return;
    if (skipNode(node)) return;
    hits++;
    const zh = translate(raw);
    if (!zh) return;
    if (zh === raw) return;
    // 保留原有前后空白
    const lead = raw.match(/^\s*/)[0], trail = raw.match(/\s*$/)[0];
    node.nodeValue = lead + zh + trail;
    applied++;
  }

  function doAttrs(el) {
    for (const a of ['placeholder', 'aria-label', 'title', 'aria-description']) {
      const v = el.getAttribute && el.getAttribute(a);
      if (!v || !/[A-Za-z]/.test(v) || v.length > MAXLEN) continue;
      if (skipNode(el)) continue;
      let zh = Object.prototype.hasOwnProperty.call(ADICT, v) ? ADICT[v] : translate(v);
      if (!zh) continue;
      el.setAttribute(a, zh);
      applied++;
    }
  }

  function sweep(root) {
    const start = root || document.body;
    if (!start) return;
    try {
      const w = document.createTreeWalker(start, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = w.nextNode())) doText(n);
      if (start.querySelectorAll) {
        if (start.nodeType === 1) doAttrs(start);
        for (const el of start.querySelectorAll('[placeholder],[aria-label],[title],[aria-description]')) doAttrs(el);
      }
    } catch (e) { /* 静默 */ }
  }

  // 监听后续变化（observer 先建好，等 documentElement 就绪再挂）
  let timer = null;
  const obs = new MutationObserver((muts) => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      sweep(document.body || document.documentElement);
    }, 120);
  });

  let started = false;
  let bootIv = null;
  function start() {
    if (started) return;
    const root = document.documentElement;
    if (!root) return;            // document 还没解析出 <html>，下一拍再来
    started = true;
    try { sweep(document.body || root); } catch (e) { /* 静默 */ }
    try { obs.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['placeholder','aria-label','title','aria-description'] }); } catch (e) { /* 静默 */ }
    window.__GHCN_STATS = () => ({ hits, applied, dict: Object.keys(DICT).length, started, ver: VER });
    window.__GHCN_DISPOSE__ = () => {
      try { obs.disconnect(); } catch (e) { }
      if (timer) { clearTimeout(timer); timer = null; }
      if (bootIv) { clearInterval(bootIv); bootIv = null; }
      window.__GHCN_ACTIVE__ = false;
    };
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', () => {
        try { sweep(document.body || document.documentElement); } catch (e) { }
      }, { once: true });
    }
    return 'ok:' + applied;
  }

  // 立即试一次；不行就每 30ms 重试，最多 20 秒
  const boot = start();
  if (!started) {
    bootIv = setInterval(() => {
      if (start() !== undefined || started) { clearInterval(bootIv); bootIv = null; }
    }, 30);
    setTimeout(() => { if (bootIv) { clearInterval(bootIv); bootIv = null; } }, 20000);
  }
  return boot === undefined ? 'pending' : boot;
})()
`;
}
