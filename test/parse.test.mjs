// Node test harness: parses the demo Figma JSON and a synthetic .sketch archive.
// Run: node test/parse.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

globalThis.window = globalThis;
for (const f of ['js/zip.js', 'js/model.js', 'js/sketch.js', 'js/figma.js', 'js/demo.js']) {
  const code = fs.readFileSync(path.join(root, f), 'utf8');
  (0, eval)(code);
}
const DH = globalThis.DH;

let failures = 0;
function check(cond, msg, extra) {
  if (cond) { console.log('  ok  ' + msg); }
  else { failures++; console.log('FAIL  ' + msg, extra !== undefined ? JSON.stringify(extra) : ''); }
}

function summarize(node, depth = 0) {
  const pad = '  '.repeat(depth + 1);
  console.log(`${pad}- ${node.name} [${node.type}] (${Math.round(node.x)},${Math.round(node.y)} ${Math.round(node.w)}x${Math.round(node.h)})` +
    (node.fills.length ? ` fills=${node.fills.length}` : '') +
    (node.borders.length ? ` borders=${node.borders.length}` : '') +
    (node.shadows.length ? ` shadows=${node.shadows.length}` : '') +
    (node.slice ? ' SLICE' : ''));
  for (const c of node.children || []) summarize(c, depth + 1);
}

console.log('\n== zip round-trip ==');
{
  const enc = new TextEncoder();
  const files = [{ name: 'hello/世界.txt', data: enc.encode('design handoff ✓') }, { name: 'b.bin', data: new Uint8Array([1, 2, 3, 255]) }];
  const blob = DH.zip.writeZip(files);
  const buf = await blob.arrayBuffer();
  const back = await DH.zip.readZip(buf);
  check(back.has('hello/世界.txt'), 'zip: unicode name present');
  check(new TextDecoder().decode(back.get('hello/世界.txt')) === 'design handoff ✓', 'zip: text content round-trip');
  check(back.get('b.bin').length === 4 && back.get('b.bin')[3] === 255, 'zip: binary content round-trip');
}

console.log('\n== figma demo json ==');
{
  const json = DH.demoData();
  const doc = DH.parseFigmaJson(json);
  check(doc.artboards.length === 2, 'demo: 2 artboards', doc.artboards.length);
  const [login, card] = doc.artboards;
  check(login.name === 'Sign in / 登录' && login.w === 375 && login.h === 720, 'demo: login frame size', [login.name, login.w, login.h]);
  check(login.fills[0] && login.fills[0].type === 'gradient', 'demo: login gradient fill', login.fills);
  const form = login.children.find((c) => c.name === 'Form');
  check(!!form && form.children.length === 7, 'demo: Form has 7 children', form && form.children.length);
  const btn = form.children.find((c) => c.name === 'Button / Primary');
  check(btn && btn.radius[0] === 12 && btn.shadows.length === 1, 'demo: button radius + shadow', btn && { r: btn.radius, s: btn.shadows.length });
  check(btn.x === 32 && btn.y === 260 + 136, 'demo: absolute coordinates', btn && [btn.x, btn.y]);
  check(card.slice === true, 'demo: card exportSettings -> slice flag');
  const val = card.children.find((c) => c.name === 'Value');
  check(val && val.text && val.text.content === '12,480' && val.text.fontSize === 34 && val.text.fontWeight === 700, 'demo: text parsing', val && val.text);
  const info = (() => {
    // minimal info check via buildCss on a hand-built info
    const css = DH.util.buildCss({
      box: { x: 0, y: 0, w: 311, h: 48, opacity: 1 },
      radius: [12, 12, 12, 12], fills: [{ kind: 'solid', hex: '#22D3EE', alpha: 1 }], borders: [], shadows: [{ x: 0, y: 8, blur: 20, spread: 0, hex: '#22D3EE', alpha: 0.35, inner: false }],
      text: null,
    });
    return css;
  })();
  check(info.includes('width: 311px;') && info.includes('background: #22D3EE;') && info.includes('border-radius: 12px;') && info.includes('box-shadow: 0px 8px 20px 0px rgba(34, 211, 238, 0.35);'), 'css: builder output', info);
  console.log('  tree:');
  for (const ab of doc.artboards) summarize(ab);
}

console.log('\n== synthetic sketch ==');
{
  const buf = fs.readFileSync(path.join(here, 'sample.sketch'));
  const doc = await DH.parseSketch(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), 'sample.sketch');
  check(doc.artboards.length === 1, 'sketch: 1 artboard', doc.artboards.length);
  const ab = doc.artboards[0];
  check(ab.name === 'Home' && ab.w === 320 && ab.h === 480 && ab.type === 'frame', 'sketch: artboard frame');
  check(ab.fills.length === 1 && ab.fills[0].color.a === 1, 'sketch: artboard background');
  const card = ab.children.find((c) => c.name === 'Card');
  check(card && card.type === 'rect' && card.radius.join() === '12,12,12,12', 'sketch: card rect radius', card && card.radius);
  check(card && card.opacity === 0.9 && card.fills.length === 1 && card.borders.length === 1 && card.shadows.length === 1 && card.shadows[0].blur === 8, 'sketch: card style', card && { o: card.opacity, f: card.fills.length, b: card.borders.length, s: card.shadows });
  check(card.x === 20 && card.y === 20 && card.w === 200 && card.h === 100, 'sketch: card frame', card && [card.x, card.y, card.w, card.h]);
  const dot = ab.children.find((c) => c.name === 'Dot');
  check(dot && dot.type === 'ellipse' && dot.fills[0].color.g === 0.7, 'sketch: oval');
  const title = ab.children.find((c) => c.name === 'Title');
  check(title && title.type === 'text' && title.text.content === 'Hello 世界' && title.text.fontFamily === 'PingFang SC' && title.text.fontWeight === 600 && title.text.fontSize === 18 && title.text.lineHeight === 24, 'sketch: text style', title && title.text);
  const tri = ab.children.find((c) => c.name === 'Triangle');
  check(tri && tri.type === 'path' && tri.paths.length === 1 && tri.paths[0].closed === true && tri.paths[0].points.length === 3, 'sketch: triangle path');
  const footer = ab.children.find((c) => c.name === 'Footer');
  const divider = footer && footer.children.find((c) => c.name === 'Divider');
  check(divider && divider.x === 20 && divider.y === 400 && divider.w === 280 && divider.slice === true, 'sketch: nested group child abs coords + slice flag', divider && [divider.x, divider.y, divider.w, divider.slice]);
  const logo = ab.children.find((c) => c.name === 'Logo');
  check(logo && logo.type === 'image' && logo.fills[0].type === 'image' && logo.fills[0].ref === 'img1.png' && doc.images.has('img1.png'), 'sketch: bitmap + embedded image');
  const tile = ab.children.find((c) => c.name === 'GradientTile');
  check(tile && tile.fills[0].type === 'gradient' && tile.fills[0].stops.length === 2 && tile.radius[0] === 6, 'sketch: gradient fill + fixedRadius', tile && tile.fills[0]);
  console.log('  tree:');
  summarize(ab);
}

console.log('\n== invalid input handling ==');
{
  let threw = false;
  try { DH.parseFigmaJson({ foo: 1 }); } catch (e) { threw = /未能识别/.test(e.message); }
  check(threw, 'figma: rejects unknown json with helpful error');
  let threw2 = false;
  try { await DH.parseSketch(new Uint8Array([1, 2, 3]).buffer, 'x.sketch'); } catch (e) { threw2 = true; }
  check(threw2, 'sketch: rejects non-zip');
}

if (failures) { console.log(`\n${failures} check(s) failed`); process.exit(1); }
console.log('\nAll checks passed.');
