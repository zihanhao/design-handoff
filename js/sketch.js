/* Sketch (.sketch = ZIP of JSON) → normalized document
   { kind:'sketch', name, artboards:[Node], images: Map<ref, Blob> } */
(function () {
  const DH = (window.DH = window.DH || {});
  const U = DH.util;
  const dec = new TextDecoder('utf-8');

  const SKIP_CLASSES = new Set(['slice', 'MSImmutableHotspotLayer', 'MSImmutableSliceLayer', 'hotspot']);

  const FAMILY_FIX = {
    PingFangSC: 'PingFang SC', PingFangTC: 'PingFang TC', PingFangHK: 'PingFang HK',
    HelveticaNeue: 'Helvetica Neue', AvenirNext: 'Avenir Next', AvenirNextCondensed: 'Avenir Next Condensed',
    SFProText: 'SF Pro Text', SFProDisplay: 'SF Pro Display', SFMono: 'SF Mono',
    SourceHanSansCN: 'Source Han Sans CN', SourceHanSansSC: 'Source Han Sans SC',
    DINAlternate: 'DIN Alternate', DINCondensed: 'DIN Condensed', AmericanTypewriter: 'American Typewriter',
    HiraginoSansGB: 'Hiragino Sans GB', STHeitiSC: 'STHeiti SC', STSongtiSC: 'STSongti SC',
    ArialMT: 'Arial', RobotoMono: 'Roboto Mono', NotoSansCJKsc: 'Noto Sans CJK SC',
  };

  function parsePSFont(name) {
    if (!name) return { family: '', weight: 400, italic: false };
    const idx = name.indexOf('-');
    const familyRaw = idx >= 0 ? name.slice(0, idx) : name;
    const style = idx >= 0 ? name.slice(idx + 1) : 'Regular';
    let weight = 400;
    if (/Thin|Hairline/i.test(style)) weight = 100;
    else if (/UltraLight/i.test(style)) weight = 200;
    else if (/Light/i.test(style)) weight = 300;
    else if (/Regular|Book|Normal|Roman/i.test(style)) weight = 400;
    else if (/Medium/i.test(style)) weight = 500;
    else if (/SemiBold|Semibold|Demi/i.test(style)) weight = 600;
    else if (/ExtraBold|Heavy|Black/i.test(style)) weight = 800;
    else if (/Bold/i.test(style)) weight = 700;
    const italic = /Italic|Oblique/i.test(style);
    const family = FAMILY_FIX[familyRaw] || familyRaw.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
    return { family, weight, italic };
  }

  function sketchFills(style) {
    const out = [];
    for (const f of (style && style.fills) || []) {
      if (f.isEnabled === false) continue;
      const t = f.fillType == null ? 0 : f.fillType;
      if (t === 0) { out.push({ type: 'solid', color: U.normColor(f.color) }); }
      else if (t === 1 && f.gradient) {
        const g = f.gradient;
        const from = U.parsePoint(g.from || '{0.5, 0}');
        const to = U.parsePoint(g.to || '{0.5, 1}');
        out.push({
          type: 'gradient', grad: g.gradientType === 1 ? 'radial' : 'linear',
          from: { x: from[0], y: from[1] }, to: { x: to[0], y: to[1] },
          stops: (g.stops || []).map((s) => ({ pos: +s.position || 0, color: U.normColor(s.color) })),
        });
      } else if ((t === 4 || f.image) && f.image && f.image._ref) {
        out.push({ type: 'image', ref: f.image._ref });
      }
    }
    return out;
  }

  function applyStyle(node, style) {
    if (!style) return;
    const cs = style.contextSettings;
    if (cs && cs.opacity != null) node.opacity = cs.opacity;
    const fills = sketchFills(style);
    if (fills.length || (style.fills && style.fills.length)) node.fills = fills;
    const borders = [];
    for (const b of style.borders || []) {
      if (b.isEnabled === false) continue;
      const th = +(b.thickness || 0);
      if (!(th > 0)) continue;
      let col = U.normColor(b.color);
      if ((b.fillType === 1) && b.gradient && b.gradient.stops && b.gradient.stops.length) col = U.normColor(b.gradient.stops[0].color);
      borders.push({ color: col, thickness: th, position: ['center', 'inside', 'outside'][b.position || 0] || 'center' });
    }
    node.borders = borders;
    const shadows = [];
    for (const s of style.shadows || []) {
      if (s.isEnabled === false) continue;
      shadows.push({ x: +s.x || 0, y: +s.y || 0, blur: +s.blur || 0, spread: +s.spread || 0, color: U.normColor(s.color), inner: false });
    }
    for (const s of style.innerShadows || []) {
      if (s.isEnabled === false) continue;
      shadows.push({ x: +s.x || 0, y: +s.y || 0, blur: +s.blur || 0, spread: +s.spread || 0, color: U.normColor(s.color), inner: true });
    }
    node.shadows = shadows;
  }

  // corner radii of a Sketch rectangle/shapeGroup leaf
  function radiiOf(leaf) {
    const r = [0, 0, 0, 0];
    const pts = leaf.points || [];
    let any = false;
    for (const p of pts) {
      if (p.cornerRadius) any = true;
      const [px, py] = U.parsePoint(p.point);
      const idx = py < 0.5 ? (px < 0.5 ? 0 : 1) : (px < 0.5 ? 3 : 2); // tl tr br bl
      r[idx] = Math.abs(+p.cornerRadius || 0);
    }
    if (any) return r;
    const fr = Math.abs(+(leaf.fixedRadius || leaf.cornerRadius || 0));
    return [fr, fr, fr, fr];
  }

  function pathsOf(leaves, absX, absY, ox, oy) {
    const paths = [];
    for (const leaf of leaves) {
      if (leaf._class !== 'shapePath' && leaf._class !== 'rectangle' && leaf._class !== 'oval' && leaf._class !== 'shapeGroup') continue;
      const lf = leaf.frame || { x: 0, y: 0, width: 0, height: 0 };
      paths.push({
        points: leaf.points || [],
        closed: leaf.isClosed !== false,
        frame: { x: absX + lf.x - ox, y: absY + lf.y - oy, w: lf.width || 0, h: lf.height || 0 },
      });
    }
    return paths;
  }

  function textOf(layer) {
    const att = layer.attributedString || {};
    const runs = att.attributes || [];
    const first = (runs[0] && runs[0].attributes) || {};
    const enc = (layer.style && layer.style.textStyle && layer.style.textStyle.encodedAttributes) || {};
    const get = (k) => (first[k] !== undefined ? first[k] : enc[k]);
    const fontAttr = (get('MSAttributedStringFontAttribute') || {}).attributes || {};
    const pf = parsePSFont(fontAttr.name || '');
    const para = get('paragraphStyle') || {};
    const alignRaw = para.alignment != null ? para.alignment : 0;
    const align = alignRaw === 2 ? 'center' : alignRaw === 1 ? 'right' : alignRaw === 3 ? 'justify' : 'left';
    const color = get('MSAttributedStringColorAttribute');
    const lh = +(para.maximumLineHeight || para.minimumLineHeight || 0);
    return {
      content: att.string != null ? String(att.string) : '',
      fontFamily: pf.family || 'PingFang SC',
      fontWeight: pf.weight,
      italic: pf.italic,
      fontSize: +(fontAttr.size || 12),
      lineHeight: lh > 0 ? lh : 0,
      letterSpacing: +get('kerning') || 0,
      align,
      color: U.normColor(color),
    };
  }

  async function parseSketch(buffer, fileName) {
    let files;
    try { files = await DH.zip.readZip(buffer); } catch (e) { throw new Error('无法读取文件：不是有效的 .sketch（ZIP）文件'); }
    const readJSON = (name) => {
      const d = files.get(name);
      if (!d) return null;
      try { return JSON.parse(dec.decode(d)); } catch (e) { return null; }
    };
    const doc = readJSON('document.json');
    if (!doc) throw new Error('不是有效的 Sketch 文件（缺少 document.json）。若这是 .fig 文件，请使用 Figma API 或导出 SVG 后导入。');

    const images = new Map();
    for (const [k, v] of files) {
      if (k.startsWith('images/') && v.length) images.set(k.slice(7), new Blob([v]));
    }

    let counter = 0;
    const nextId = () => 's' + (++counter);

    function convert(layer, pAbsX, pAbsY, ox, oy) {
      if (!layer || SKIP_CLASSES.has(layer._class)) return null;
      const f = layer.frame || { x: 0, y: 0, width: 0, height: 0 };
      const absX = pAbsX + (f.x || 0);
      const absY = pAbsY + (f.y || 0);
      const node = {
        id: nextId(),
        name: layer.name || layer._class || '图层',
        type: 'group',
        x: absX - ox, y: absY - oy, w: +(f.width || 0), h: +(f.height || 0),
        rotation: +(layer.rotation || 0),
        opacity: 1, visible: layer.isVisible !== false,
        radius: [0, 0, 0, 0], fills: [], borders: [], shadows: [],
        text: null, children: [], slice: false, paths: null,
      };
      applyStyle(node, layer.style);
      if (layer.exportOptions && layer.exportOptions.exportFormats && layer.exportOptions.exportFormats.length) node.slice = true;

      switch (layer._class) {
        case 'artboard':
        case 'symbolMaster':
          node.type = 'frame';
          node.isArtboard = true;
          if (layer.hasBackgroundColor !== false && layer.backgroundColor) {
            const bg = U.normColor(layer.backgroundColor);
            if (bg.a > 0) node.fills = [{ type: 'solid', color: bg }];
          }
          break;
        case 'group':
          node.type = 'group';
          break;
        case 'shapeGroup': {
          const leaves = (layer.layers || []).filter((c) => c && ['rectangle', 'oval', 'shapePath'].includes(c._class));
          const leaf = leaves[0] || (layer.layers || [])[0];
          if (!leaf) { node.type = 'group'; break; }
          if (leaf._class === 'rectangle') { node.type = 'rect'; node.radius = radiiOf(leaf); }
          else if (leaf._class === 'oval') { node.type = 'ellipse'; }
          else { node.type = 'path'; node.paths = pathsOf(leaves, absX, absY, ox, oy); }
          break;
        }
        case 'rectangle':
          node.type = 'rect'; node.radius = radiiOf(layer);
          break;
        case 'oval':
          node.type = 'ellipse';
          break;
        case 'shapePath':
          node.type = 'path';
          node.paths = pathsOf([layer], absX, absY, ox, oy);
          break;
        case 'text':
          node.type = 'text';
          node.text = textOf(layer);
          node.fills = [];
          break;
        case 'bitmap':
          node.type = 'image';
          node.fills = [];
          if (layer.image && layer.image._ref) node.fills.push({ type: 'image', ref: layer.image._ref });
          break;
        default:
          node.type = (layer.layers && layer.layers.length) ? 'group' : 'unknown';
      }

      if (layer._class !== 'shapeGroup' && layer.layers) {
        const kids = [];
        for (const c of layer.layers) {
          const cn = convert(c, absX, absY, ox, oy);
          if (cn) kids.push(cn);
        }
        node.children = kids;
      }
      if (['rect', 'ellipse', 'path', 'text', 'image', 'line'].includes(node.type)) node.children = [];
      return node;
    }

    const artboards = [];
    for (const ref of doc.pages || []) {
      let p = String(ref._ref || '');
      if (!p) continue;
      let page = readJSON(p.endsWith('.json') ? p : p + '.json');
      if (!page) page = readJSON('pages/' + p.replace(/^pages\//, '').replace(/\.json$/, '') + '.json');
      if (!page) continue;
      const layers = page.layers || [];
      const loose = [];
      for (const l of layers) {
        if (!l || SKIP_CLASSES.has(l._class)) continue;
        if (l._class === 'artboard' || l._class === 'symbolMaster') {
          const f = l.frame || { x: 0, y: 0, width: 0, height: 0 };
          const ab = convert(l, 0, 0, f.x || 0, f.y || 0);
          if (ab) { ab.x = 0; ab.y = 0; artboards.push(ab); }
        } else if (l._class === 'group' && (l.layers || []).some((c) => c && (c._class === 'artboard' || c._class === 'symbolMaster'))) {
          for (const c of l.layers) {
            if (c && (c._class === 'artboard' || c._class === 'symbolMaster')) {
              const f = c.frame || { x: 0, y: 0, width: 0, height: 0 };
              const ab = convert(c, 0, 0, f.x || 0, f.y || 0);
              if (ab) { ab.x = 0; ab.y = 0; artboards.push(ab); }
            }
          }
        } else {
          loose.push(l);
        }
      }
      if (loose.length) {
        // loose layers directly on the page: wrap them in a synthetic artboard
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const l of loose) {
          const f = l.frame || { x: 0, y: 0, width: 0, height: 0 };
          minX = Math.min(minX, f.x || 0); minY = Math.min(minY, f.y || 0);
          maxX = Math.max(maxX, (f.x || 0) + (f.width || 0)); maxY = Math.max(maxY, (f.y || 0) + (f.height || 0));
        }
        const frame = {
          id: nextId(), name: (page.name || 'Page') + '（散落图层）', type: 'frame', isArtboard: true,
          x: 0, y: 0, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY),
          rotation: 0, opacity: 1, visible: true, radius: [0, 0, 0, 0],
          fills: [{ type: 'solid', color: { r: 1, g: 1, b: 1, a: 0 } }], borders: [], shadows: [],
          text: null, paths: null, children: [], slice: false,
        };
        for (const l of loose) {
          const cn = convert(l, 0, 0, minX, minY);
          if (cn) frame.children.push(cn);
        }
        artboards.push(frame);
      }
    }

    if (!artboards.length) throw new Error('该 Sketch 文件中没有找到任何画板或图层');
    return { kind: 'sketch', name: fileName || 'Sketch 文件', artboards, images };
  }

  DH.parseSketch = parseSketch;
})();
