/* Figma REST `files` JSON (or a single node JSON) → normalized document
   { kind:'figma', name, artboards:[Node], images: Map } */
(function () {
  const DH = (window.DH = window.DH || {});
  const U = DH.util;

  function figmaFills(fills) {
    const out = [];
    for (const f of fills || []) {
      if (!f || f.visible === false) continue;
      const op = f.opacity == null ? 1 : f.opacity;
      if (f.type === 'SOLID' && f.color) {
        const c = U.normColor(f.color);
        out.push({ type: 'solid', color: { r: c.r, g: c.g, b: c.b, a: c.a * op } });
      } else if (f.type === 'GRADIENT_LINEAR' || f.type === 'GRADIENT_RADIAL' || f.type === 'GRADIENT_ANGULAR' || f.type === 'GRADIENT_DIAMOND') {
        const h = f.gradientHandlePositions || [{ x: 0.5, y: 0 }, { x: 0.5, y: 1 }];
        const from = h[0] ? { x: h[0].x, y: h[0].y } : { x: 0.5, y: 0 };
        const to = h[1] ? { x: h[1].x, y: h[1].y } : { x: 0.5, y: 1 };
        out.push({
          type: 'gradient', grad: f.type === 'GRADIENT_RADIAL' ? 'radial' : 'linear',
          from, to,
          stops: (f.gradientStops || []).map((s) => { const c = U.normColor(s.color); return { pos: +s.position || 0, color: { r: c.r, g: c.g, b: c.b, a: c.a * op } }; }),
        });
      } else if (f.type === 'IMAGE') {
        out.push({ type: 'image', ref: f.imageRef || null });
      }
    }
    return out;
  }

  function figmaStrokes(strokes, weight, align) {
    const out = [];
    const th = +(weight || 0);
    if (!(th > 0)) return out;
    for (const s of strokes || []) {
      if (!s || s.visible === false) continue;
      if (s.type === 'SOLID' && s.color) {
        const c = U.normColor(s.color);
        out.push({ color: { r: c.r, g: c.g, b: c.b, a: c.a * (s.opacity == null ? 1 : s.opacity) }, thickness: th, position: String(align || 'INSIDE').toLowerCase() });
      }
    }
    return out;
  }

  function figmaShadows(effects) {
    const out = [];
    for (const e of effects || []) {
      if (!e || e.visible === false) continue;
      if (e.type === 'DROP_SHADOW' || e.type === 'INNER_SHADOW') {
        out.push({
          x: (e.offset && e.offset.x) || 0, y: (e.offset && e.offset.y) || 0,
          blur: e.radius || 0, spread: e.spread || 0,
          color: U.normColor(e.color), inner: e.type === 'INNER_SHADOW',
        });
      }
    }
    return out;
  }

  function figmaText(n) {
    const st = n.style || {};
    const alignRaw = String(st.textAlignHorizontal || 'LEFT').toLowerCase();
    const align = alignRaw === 'center' ? 'center' : alignRaw === 'right' ? 'right' : alignRaw === 'justified' ? 'justify' : 'left';
    const ls = st.letterSpacing && typeof st.letterSpacing === 'object' ? (+st.letterSpacing.value || 0) : (+st.letterSpacing || 0);
    return {
      content: n.characters != null ? String(n.characters) : '',
      fontFamily: st.fontFamily || 'Inter',
      fontWeight: st.fontWeight || 400,
      italic: !!st.italic,
      fontSize: +(st.fontSize || 12),
      lineHeight: +(st.lineHeightPx || 0),
      letterSpacing: ls,
      align,
      color: U.normColor({ r: 1, g: 1, b: 1, a: 1 }),
    };
  }

  function parseFigmaJson(json) {
    if (!json || typeof json !== 'object') throw new Error('JSON 内容为空或格式不正确');
    let counter = 0;
    const nextId = () => 'f' + (++counter);

    function conv(n, ox, oy, isTop) {
      if (!n || typeof n !== 'object' || n.visible === false) return null;
      const bb = n.absoluteBoundingBox || n.absoluteRenderBounds || { x: 0, y: 0, width: 0, height: 0 };
      const node = {
        id: nextId(),
        name: n.name || n.type || '图层',
        type: 'group',
        x: (+bb.x || 0) - ox, y: (+bb.y || 0) - oy, w: +bb.width || 0, h: +bb.height || 0,
        rotation: -(+(n.rotation || 0)) * 180 / Math.PI,
        opacity: n.opacity == null ? 1 : n.opacity,
        visible: true,
        radius: Array.isArray(n.rectangleCornerRadii) ? n.rectangleCornerRadii.slice(0, 4).map((v) => +v || 0) : (() => { const r = +(n.cornerRadius || 0); return [r, r, r, r]; })(),
        fills: figmaFills(n.fills), borders: figmaStrokes(n.strokes, n.strokeWeight, n.strokeAlign),
        shadows: figmaShadows(n.effects),
        text: null, paths: null, children: [], slice: false,
        clip: !!n.clipsContent,
      };
      if (n.exportSettings && n.exportSettings.length) node.slice = true;

      const t = n.type || '';
      if (t === 'RECTANGLE') node.type = 'rect';
      else if (t === 'ELLIPSE') node.type = 'ellipse';
      else if (t === 'LINE') node.type = 'line';
      else if (t === 'TEXT') { node.type = 'text'; node.text = figmaText(n); if (node.fills.length && node.fills[0].type === 'solid') node.text.color = node.fills[0].color; node.fills = []; node.radius = [0, 0, 0, 0]; }
      else if (['VECTOR', 'STAR', 'POLYGON', 'REGULAR_POLYGON', 'BOOLEAN_OPERATION'].includes(t)) node.type = 'path';
      else if (['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'SECTION'].includes(t)) node.type = 'frame';
      else if (t === 'GROUP') node.type = 'group';
      else node.type = (n.children && n.children.length) ? 'group' : 'unknown';

      if (isTop) { node.isArtboard = true; node.x = 0; node.y = 0; node.clip = true; }
      if (n.children && n.children.length) {
        for (const c of n.children) {
          const cn = conv(c, ox, oy, false);
          if (cn) node.children.push(cn);
        }
      }
      return node;
    }

    const artboards = [];
    let name = json.name || 'Figma 文件';
    if (json.document && Array.isArray(json.document.children)) {
      for (const cv of json.document.children) {
        if (!cv || cv.type !== 'CANVAS') continue;
        for (const n of cv.children || []) {
          if (!n || n.visible === false) continue;
          if (!n.absoluteBoundingBox && !n.absoluteRenderBounds) continue;
          const node = conv(n, (+n.absoluteBoundingBox.x) || 0, (+n.absoluteBoundingBox.y) || 0, true);
          if (node) artboards.push(node);
        }
      }
    } else if (json.type === 'CANVAS' && Array.isArray(json.children)) {
      for (const n of json.children) {
        if (!n || n.visible === false || !n.absoluteBoundingBox) continue;
        const node = conv(n, +n.absoluteBoundingBox.x || 0, +n.absoluteBoundingBox.y || 0, true);
        if (node) artboards.push(node);
      }
    } else if (Array.isArray(json)) {
      for (const n of json) {
        if (!n || !n.absoluteBoundingBox) continue;
        const node = conv(n, +n.absoluteBoundingBox.x || 0, +n.absoluteBoundingBox.y || 0, true);
        if (node) artboards.push(node);
      }
    } else if (json.absoluteBoundingBox) {
      const node = conv(json, +json.absoluteBoundingBox.x || 0, +json.absoluteBoundingBox.y || 0, true);
      if (node) artboards.push(node);
    } else if (json.nodes && typeof json.nodes === 'object') {
      for (const k of Object.keys(json.nodes)) {
        const nd = json.nodes[k] && json.nodes[k].document;
        if (nd && nd.absoluteBoundingBox) {
          const node = conv(nd, +nd.absoluteBoundingBox.x || 0, +nd.absoluteBoundingBox.y || 0, true);
          if (node) artboards.push(node);
        }
      }
    }
    if (!artboards.length) {
      throw new Error('未能识别的 JSON 结构：需要 Figma REST API 的 files 响应（含 document.children），或带 absoluteBoundingBox 的单个节点 JSON');
    }
    return { kind: 'figma', name: name + '.json', artboards, images: new Map() };
  }

  async function fetchFigmaFile(fileKey, token) {
    let res;
    try {
      res = await fetch('https://api.figma.com/v1/files/' + encodeURIComponent(fileKey), {
        headers: { 'X-Figma-Token': token },
      });
    } catch (e) {
      throw new Error('请求 Figma API 失败（网络或跨域被拦截）：' + (e.message || e));
    }
    if (!res.ok) {
      if (res.status === 403) throw new Error('Figma 返回 403：Token 无效或没有该文件的访问权限');
      if (res.status === 404) throw new Error('Figma 返回 404：找不到该文件，请检查链接或 File Key');
      const body = await res.text().catch(() => '');
      throw new Error(`Figma 返回 ${res.status}：${body.slice(0, 140)}`);
    }
    return res.json();
  }

  DH.parseFigmaJson = parseFigmaJson;
  DH.fetchFigmaFile = fetchFigmaFile;
})();
