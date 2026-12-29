// Headless Chrome end-to-end check via CDP (no Playwright dependency).
// Run: node test/browser.test.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const shotsDir = path.join(here, 'shots');
fs.mkdirSync(shotsDir, { recursive: true });

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9333 + (process.pid % 200);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-chrome-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu-sandbox',
  '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--disable-features=Translate', '--allow-file-access-from-files',
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1440,900', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function endpoint() {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/json/list`); if (r.ok) return await r.json(); } catch (e) { /* retry */ }
    await sleep(150);
  }
  throw new Error('Chrome DevTools endpoint not reachable');
}

let failures = 0;
function check(cond, msg, extra) {
  if (cond) console.log('  ok  ' + msg);
  else { failures++; console.log('FAIL  ' + msg + (extra !== undefined ? '  -> ' + JSON.stringify(extra).slice(0, 400) : '')); }
}

const pages = await endpoint();
let target = pages.find((p) => p.type === 'page');
if (!target) { const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); target = t; }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });

let seq = 0;
const pending = new Map();
const pageErrors = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { const { resolve } = pending.get(msg.id); pending.delete(msg.id); resolve(msg); return; }
  if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails;
    pageErrors.push((d.exception && d.exception.description) || d.text);
  }
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    pageErrors.push('console.error: ' + msg.params.args.map((a) => a.value || a.description || '').join(' '));
  }
});
function send(method, params = {}) {
  return new Promise((resolve) => { const id = ++seq; pending.set(id, { resolve }); ws.send(JSON.stringify({ id, method, params })); });
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result && r.result.exceptionDetails) {
    const d = r.result.exceptionDetails;
    throw new Error('page eval error: ' + ((d.exception && d.exception.description) || d.text));
  }
  return r.result ? r.result.result.value : undefined;
}
async function waitFor(expression, timeout = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { if (await evaluate(expression)) return true; } catch (e) { /* retry */ }
    await sleep(120);
  }
  return false;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const file = path.join(shotsDir, name);
  fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'));
  console.log('  shot ' + name);
}

await send('Runtime.enable');
await send('Page.enable');
await send('DOM.enable');
const fileUrl = 'file://' + path.join(root, 'index.html') + '?demo=1';
await send('Page.navigate', { url: fileUrl });
check(await waitFor('!!(window.__deliver && window.__deliver.view && window.__deliver.tree.length === 2)'), 'demo loads from file:// with 2 artboards');
await sleep(400);

console.log('\n== demo / initial state ==');
{
  const s = await evaluate(`(() => {
    const st = window.__deliver;
    return {
      kind: st.kind, art: st.tree.map(a => a.name), sel: st.sel,
      propName: (document.querySelector('.props-name') || {}).textContent,
      treeItems: document.querySelectorAll('#tree .tree-item').length,
      zoom: document.querySelector('#zoom-val').textContent,
      emptyHidden: document.querySelector('#empty-state').classList.contains('hidden'),
      sliceCount: document.querySelector('#slice-count').textContent,
      meta: document.querySelector('#doc-meta').textContent,
    };
  })()`);
  check(s.kind === 'figma' && s.art.length === 2, 'figma doc mounted', s);
  check(s.emptyHidden === true, 'empty state hidden');
  check(/^\d+%$/.test(s.zoom), 'zoom label shows percent', s.zoom);
  check(s.propName === 'Sign in / 登录', 'artboard root auto-selected, props title matches', s.propName);
  check(s.treeItems >= 10, 'layer tree rendered', s.treeItems);
  check(s.sliceCount === '2', 'slice count = 2 artboards', s.sliceCount);
  await shot('01-demo-login.png');
}

console.log('\n== select + props + css ==');
{
  const s = await evaluate(`(() => {
    const st = window.__deliver; let t = null;
    DH.util.walk(st.tree[0], n => { if (n.name === 'Button / Primary') t = n; });
    const el = document.querySelector('.tree-item[data-id="' + t.id + '"]');
    if (!el) return { err: 'tree item not visible' };
    el.click();
    return {
      sel: st.sel === t.id,
      name: document.querySelector('.props-name').textContent,
      css: document.querySelector('.code').textContent,
      rows: [...document.querySelectorAll('.p-row')].map(r => r.textContent.replace(/\\s+/g, ' ').trim()),
      sliceChecked: document.querySelector('#flag-slice').checked,
    };
  })()`);
  check(s.sel === true && s.name === 'Button / Primary', 'click tree selects node', s);
  check(/background:\s*linear-gradient/.test(s.css), 'css has gradient background', s.css);
  check(/box-shadow: 0px 8px 20px 0px rgba\(34, 211, 238, 0\.35\);/.test(s.css), 'css has box-shadow', s.css);
  check(/border-radius: 12px;/.test(s.css), 'css has radius', s.css);
  check(/width: 311px;/.test(s.css) && /height: 48px;/.test(s.css), 'css has size', s.css);
  await shot('02-selected-button.png');
}

console.log('\n== spacing measure overlay ==');
{
  const s = await evaluate(`(() => {
    const st = window.__deliver; let a = null, b = null;
    DH.util.walk(st.tree[0], n => { if (n.name === 'Button / Primary') a = n; if (n.name === 'Link / Forgot') b = n; });
    st.view.setHover(b.id);
    return { hoverId: st.view.hoverId === b.id, gap: Math.round(b.y - (a.y + a.h)) };
  })()`);
  check(s.hoverId === true, 'hover set on sibling', s);
  await sleep(120);
  await shot('03-measure-gap.png');
}

console.log('\n== PNG export (canvas engine) ==');
{
  const s = await evaluate(`(async () => {
    const st = window.__deliver; let t = null;
    DH.util.walk(st.tree[0], n => { if (n.name === 'Button / Primary') t = n; });
    const r = await st.view.exportNode(t.id, { scale: 2, format: 'png' });
    const buf = new Uint8Array(await r.blob.arrayBuffer());
    const j = await st.view.exportNode(t.id, { scale: 1, format: 'jpg' });
    return { w: r.width, h: r.height, ext: r.ext, size: r.blob.size, sig: Array.from(buf.slice(0, 4)), jext: j.ext, jw: j.width, jh: j.height, jsize: j.blob.size };
  })()`);
  check(s.w === 622 && s.h === 96, '2x export is 622x96', s);
  check(s.sig.join(',') === '137,80,78,71', 'png signature present', s.sig);
  check(s.size > 800, 'png blob has content', s.size);
  check(s.jext === 'jpg' && s.jw === 311 && s.jsize > 500, 'jpg export works', s);
}

console.log('\n== second artboard, text props, flag slice ==');
{
  const s = await evaluate(`(async () => {
    document.querySelectorAll('.ab-btn')[1].click();
    const st = window.__deliver;
    let v = null; DH.util.walk(st.tree[1], n => { if (n.name === 'Value') v = n; });
    document.querySelector('.tree-item[data-id="' + v.id + '"]').click();
    const css = document.querySelector('.code').textContent;
    // flag another child as slice
    const flag = document.querySelector('#flag-slice');
    flag.click();
    const list = [...document.querySelectorAll('.slice-item .slice-name')].map(e => e.textContent);
    const tag = document.querySelector('.badge-slice') ? true : false;
    return { art: st.artIndex, rootName: st.tree[st.artIndex].name, css, list, tag, count: document.querySelector('#slice-count').textContent };
  })()`);
  check(s.art === 1 && s.rootName === 'Card / 数据概览', 'switched to artboard 2', s);
  check(/font-size: 34px;/.test(s.css) && /font-weight: 700;/.test(s.css) && /color: #F8FAFC;/.test(s.css), 'text css fields', s.css);
  check(s.list.includes('Value') && s.count === '3', 'user-flagged slice appears in list', { list: s.list, count: s.count });
  check(s.tag === true, 'slice badge in tree');
  await shot('04-card-text.png');
}

console.log('\n== slices tab: cross-artboard focus ==');
{
  const s = await evaluate(`(() => {
    const tabBtn = document.querySelector('#left-tabs .tab[data-tab="slices"]');
    tabBtn.click();
    const items = [...document.querySelectorAll('.slice-item .slice-name')];
    const names = items.map(e => e.textContent);
    const target = items.find(e => e.textContent === 'Sign in / 登录');
    if (target) target.click();
    const st = window.__deliver;
    return { names, art: st.artIndex, selName: (document.querySelector('.props-name') || {}).textContent, tab: st.tab };
  })()`);
  check(s.names.includes('Value') && s.names.includes('Sign in / 登录'), 'slice list contains all slices', s.names);
  check(s.art === 0 && s.selName === 'Sign in / 登录', 'clicking slice name jumps artboard and selects', s);
  await evaluate(`document.querySelector('#left-tabs .tab[data-tab="layers"]').click()`);
}

console.log('\n== SVG engine ==');
{
  const s = await evaluate(`(async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120" viewBox="0 0 240 120"><defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0ea5e9"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs><g id="icon-wrap"><rect id="bg" x="10" y="10" width="80" height="80" rx="16" fill="url(#g1)"/><circle id="dot" cx="50" cy="50" r="14" fill="#06121e"/></g><g id="label-wrap"><text id="t1" x="110" y="48" font-family="PingFang SC" font-size="20" font-weight="600" fill="#f8fafc">交付台</text><text id="t2" x="110" y="76" font-family="PingFang SC" font-size="14" fill="#8fa1bd">SVG 切片</text></g></svg>';
    await window.__deliverApi.loadSvgText(svg, 'demo.svg');
    const st = window.__deliver;
    const icon = st.tree[0], label = st.tree[1];
    const bgNode = icon.children[0];
    const icEl = document.querySelector('.tree-item[data-id="' + icon.id + '"]');
    if (icEl) icEl.click();
    const iIcon = st.view.getInfo(icon.id);
    const iBg = st.view.getInfo(bgNode.id);
    const lbEl = document.querySelector('.tree-item[data-id="' + label.id + '"]');
    if (lbEl) lbEl.click();
    const iText = st.view.getInfo(label.children[0].id);
    const svgRes = await st.view.exportNode(label.id, { scale: 1, format: 'svg' });
    const svgTxt = await svgRes.blob.text();
    const pngRes = await st.view.exportNode(label.id, { scale: 2, format: 'png' });
    const buf = new Uint8Array(await pngRes.blob.arrayBuffer());
    // re-select icon group for screenshot
    const bgEl = document.querySelector('.tree-item[data-id="' + bgNode.id + '"]');
    if (bgEl) bgEl.click();
    return {
      kind: st.kind, n: st.tree.length, names: st.tree.map(t => t.name),
      iconKids: icon.children.length, labelKids: label.children.length,
      iconBox: [iIcon.box.w, iIcon.box.h],
      bgFill: iBg.fills[0] && iBg.fills[0].kind, bgCss: iBg.fills[0] && iBg.fills[0].css, bgRadius: iBg.radius, bgCssCode: iBg.css,
      text: iText.text, textCss: iText.css,
      svgHasViewBox: /viewBox="[^"]+"/.test(svgTxt), svgHasText: svgTxt.includes('t1'), svgLen: svgTxt.length,
      pngW: pngRes.width, pngH: pngRes.height, pngSig: Array.from(buf.slice(0, 4)), pngSize: pngRes.blob.size,
    };
  })()`);
  check(s.kind === 'svg' && s.n === 2, 'svg loaded with 2 top-level slices', { kind: s.kind, names: s.names, dbg: s.dbg });
  check(s.iconKids === 2 && s.labelKids === 2, 'children indexed', s);
  check(s.bgFill === 'gradient' && /linear-gradient/.test(s.bgCss || ''), 'svg gradient fill resolved', { fill: s.bgFill, css: s.bgCss });
  check(s.bgRadius === 16, 'rect rx -> radius', s.bgRadius);
  check(/border-radius: 16px;/.test(s.bgCssCode) && /background: linear-gradient/.test(s.bgCssCode), 'svg css built', s.bgCssCode);
  check(s.text && s.text.content === '交付台' && s.text.fontWeight === 600 && /font-size: 20px/.test(s.textCss), 'svg text info', s.text);
  check(s.svgHasViewBox && s.svgHasText, 'svg export serialized', { len: s.svgLen });
  check(s.pngSig.join(',') === '137,80,78,71' && s.pngSize > 400, 'svg -> png rasterized', { w: s.pngW, h: s.pngH, size: s.pngSize });
  await sleep(200);
  await shot('05-svg.png');
}

console.log('\n== sketch upload (file input) ==');
{
  const doc = await send('DOM.getDocument', { depth: 2 });
  const q = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#file-input' });
  const r = await send('DOM.setFileInputFiles', { nodeId: q.result.nodeId, files: [path.join(here, 'sample.sketch')] });
  const ok = !r.error;
  await evaluate(`document.querySelector('#file-input').dispatchEvent(new Event('change'))`);
  const loaded = await waitFor('window.__deliver.kind === "sketch" && window.__deliver.tree.length === 1', 6000);
  check(ok && loaded, 'sketch file loaded via input', { ok, err: r.error && r.error.message });
  await sleep(500);
  const s = await evaluate(`(() => {
    const st = window.__deliver;
    let t = null; DH.util.walk(st.tree[0], n => { if (n.name === 'Title') t = n; });
    const el = document.querySelector('.tree-item[data-id="' + t.id + '"]');
    if (el) el.click();
    return {
      art: st.tree[0].name, artSize: [st.tree[0].w, st.tree[0].h],
      names: st.tree[0].children.map(c => c.name),
      propName: (document.querySelector('.props-name') || {}).textContent,
      css: (document.querySelector('.code') || {}).textContent || '',
      sliceCount: document.querySelector('#slice-count').textContent,
      hasText: (document.querySelector('.text-content') || {}).textContent || '',
    };
  })()`);
  check(s.art === 'Home' && s.artSize.join('x') === '320x480', 'sketch artboard mounted', s);
  check(s.names.includes('Card') && s.names.includes('Triangle') && s.names.includes('Logo'), 'sketch children parsed', s.names);
  check(s.propName === 'Title', 'sketch text selected', s.propName);
  check(/font-size: 18px;/.test(s.css) && /font-weight: 600;/.test(s.css) && /line-height: 24px;/.test(s.css), 'sketch text css', s.css);
  check(s.hasText === 'Hello 世界', 'sketch text content', s.hasText);
  check(s.sliceCount === '2', 'sketch slices: artboard + flagged Divider', s.sliceCount);
  await shot('06-sketch.png');
}

console.log('\n== page errors ==');
check(pageErrors.length === 0, 'no uncaught page errors', pageErrors.slice(0, 5));

ws.close();
try { chrome.kill('SIGKILL'); } catch (e) { /* noop */ }
try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* noop */ }

if (failures) { console.log(`\n${failures} check(s) failed`); process.exit(1); }
console.log('\nAll browser checks passed.');
process.exit(0);
