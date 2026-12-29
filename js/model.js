/* Shared utilities: colors, path helpers, CSS generation, overlay drawing. */
(function () {
  const DH = (window.DH = window.DH || {});

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const round = (v, d = 2) => { const m = Math.pow(10, d); return Math.round((+v || 0) * m) / m; };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---- colors -----------------------------------------------------------------
  function normColor(c) {
    if (!c) return { r: 0, g: 0, b: 0, a: 1 };
    return {
      r: clamp(c.r != null ? c.r : (c.red != null ? c.red : 0), 0, 1),
      g: clamp(c.g != null ? c.g : (c.green != null ? c.green : 0), 0, 1),
      b: clamp(c.b != null ? c.b : (c.blue != null ? c.blue : 0), 0, 1),
      a: clamp(c.a != null ? c.a : (c.alpha != null ? c.alpha : 1), 0, 1),
    };
  }
  const h2 = (v) => clamp(Math.round(v * 255), 0, 255).toString(16).padStart(2, '0').toUpperCase();
  const hexOf = (c) => '#' + h2(c.r) + h2(c.g) + h2(c.b);
  const rgbaStr = (c) => `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${round(c.a, 3)})`;
  function cssColor(hex, alpha) {
    if (alpha == null) alpha = 1;
    if (alpha >= 0.999) return hex;
    const r = parseInt(hex.slice(1, 3), 16) || 0, g = parseInt(hex.slice(3, 5), 16) || 0, b = parseInt(hex.slice(5, 7), 16) || 0;
    return `rgba(${r}, ${g}, ${b}, ${round(alpha, 3)})`;
  }
  function parseCssColor(str) {
    if (!str) return null;
    const s = String(str).trim().toLowerCase();
    if (!s || s === 'none' || s === 'transparent') return null;
    if (s[0] === '#') {
      let h = s.slice(1);
      if (h.length === 3 || h.length === 4) h = h.split('').map((ch) => ch + ch).join('');
      if (h.length !== 6 && h.length !== 8) return null;
      return {
        r: parseInt(h.slice(0, 2), 16) / 255, g: parseInt(h.slice(2, 4), 16) / 255, b: parseInt(h.slice(4, 6), 16) / 255,
        a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
      };
    }
    const m = s.match(/^rgba?\(([^)]+)\)$/);
    if (m) {
      const parts = m[1].split(/[\s,\/]+/).filter(Boolean);
      if (parts.length >= 3) {
        const ch = (x) => x.endsWith('%') ? parseFloat(x) / 100 : parseFloat(x) / 255;
        const a = parts[3] != null ? (parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3])) : 1;
        return { r: clamp(ch(parts[0]), 0, 1), g: clamp(ch(parts[1]), 0, 1), b: clamp(ch(parts[2]), 0, 1), a: clamp(a, 0, 1) };
      }
    }
    return null;
  }

  // ---- shapes -----------------------------------------------------------------
  function adjustRadius(radius, delta) {
    if (Array.isArray(radius)) return radius.map((v) => Math.max(0, (+v || 0) + delta));
    return Math.max(0, (+radius || 0) + delta);
  }
  function rrPath(ctx, x, y, w, h, radius) {
    let r = radius;
    if (!Array.isArray(r)) r = [r, r, r, r];
    const m = Math.max(0, Math.min(Math.abs(w), Math.abs(h)) / 2);
    const [tl0, tr0, br0, bl0] = r.map((v) => clamp(+v || 0, 0, m));
    const tl = tl0, tr = tr0, br = br0, bl = bl0;
    ctx.beginPath();
    ctx.moveTo(x + tl, y);
    ctx.lineTo(x + w - tr, y);
    ctx.arcTo(x + w, y, x + w, y + tr, tr);
    ctx.lineTo(x + w, y + h - br);
    ctx.arcTo(x + w, y + h, x + w - br, y + h, br);
    ctx.lineTo(x + bl, y + h);
    ctx.arcTo(x, y + h, x, y + h - bl, bl);
    ctx.lineTo(x, y + tl);
    ctx.arcTo(x, y, x + tl, y, tl);
    ctx.closePath();
  }

  function parsePoint(str) {
    if (str == null) return [0, 0];
    if (Array.isArray(str)) return [Number(str[0]) || 0, Number(str[1]) || 0];
    if (typeof str === 'object') return [Number(str.x) || 0, Number(str.y) || 0];
    const parts = String(str).replace(/[{}]/g, '').split(/[,\s]+/).map(Number);
    return [parts[0] || 0, parts[1] || 0];
  }

  // Sketch shapePath points -> canvas path. `frame` is {x,y,w,h} in doc space.
  function tracePointsPath(ctx, points, frame, closed) {
    if (!points || !points.length) return;
    const xy = (p) => { const q = parsePoint(p); return [frame.x + q[0] * frame.w, frame.y + q[1] * frame.h]; };
    const start = xy(points[0].point);
    ctx.moveTo(start[0], start[1]);
    const len = points.length;
    const segs = closed ? len : len - 1;
    for (let i = 0; i < segs; i++) {
      const a = points[i], b = points[(i + 1) % len];
      if (a.curveTo || b.curveFrom) {
        const c1 = xy(a.curveTo || a.point), c2 = xy(b.curveFrom || b.point), e = xy(b.point);
        ctx.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], e[0], e[1]);
      } else {
        const e = xy(b.point);
        ctx.lineTo(e[0], e[1]);
      }
    }
    if (closed) ctx.closePath();
  }

  // Build the shape path for an IR node; inset>0 shrinks the shape (for inside strokes)
  function shapePath(ctx, n, inset) {
    inset = inset || 0;
    const x = n.x + inset, y = n.y + inset, w = n.w - inset * 2, h = n.h - inset * 2;
    if (n.type === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, Math.max(w / 2, 0.001), Math.max(h / 2, 0.001), 0, 0, Math.PI * 2);
      return;
    }
    if (n.type === 'path') {
      ctx.beginPath();
      if (n.paths && n.paths.length) {
        for (const sub of n.paths) tracePointsPath(ctx, sub.points, sub.frame, sub.closed);
      }
      return;
    }
    if (n.type === 'line') {
      ctx.beginPath(); ctx.moveTo(x, y + h / 2); ctx.lineTo(x + w, y + h / 2);
      return;
    }
    rrPath(ctx, x, y, w, h, adjustRadius(n.radius, -inset));
  }

  function gradientCss(f) {
    const stops = (f.stops || []).map((s) => `${cssColor(hexOf(s.color), s.color.a)} ${Math.round((s.pos || 0) * 100)}%`).join(', ');
    if (f.grad === 'radial') return `radial-gradient(circle, ${stops})`;
    const fx = (f.from && f.from.x) || 0, fy = (f.from && f.from.y) || 0, tx = (f.to && f.to.x) || 0, ty = (f.to && f.to.y) || 1;
    const deg = Math.round(Math.atan2(tx - fx, -(ty - fy)) * 180 / Math.PI + 360) % 360;
    return `linear-gradient(${deg}deg, ${stops})`;
  }

  const TYPE_LABELS = { frame: '画板', group: '编组', rect: '矩形', ellipse: '椭圆', text: '文本', path: '路径', image: '图片', line: '线条', unknown: '图层' };
  const ALIGN_LABELS = { left: '左对齐', center: '居中', right: '右对齐', justify: '两端对齐' };
  const BORDER_POS_LABELS = { inside: '内描边', center: '居中描边', outside: '外描边' };

  // ---- CSS generator ------------------------------------------------------------
  function buildCss(info) {
    const out = [];
    const b = info.box || { w: 0, h: 0 };
    const num = (v) => String(round(v, 2));
    out.push(`width: ${num(b.w)}px;`, `height: ${num(b.h)}px;`);
    if (info.text) {
      const t = info.text;
      if (t.fontFamily) out.push(`font-family: "${t.fontFamily}", sans-serif;`);
      if (t.fontSize) out.push(`font-size: ${num(t.fontSize)}px;`);
      if (t.fontWeight) out.push(`font-weight: ${t.fontWeight};`);
      if (t.lineHeight) out.push(`line-height: ${num(t.lineHeight)}px;`);
      if (t.letterSpacing) out.push(`letter-spacing: ${num(t.letterSpacing)}px;`);
      if (t.hex) out.push(`color: ${cssColor(t.hex, t.alpha)};`);
      if (t.align) out.push(`text-align: ${t.align};`);
    } else {
      const fills = info.fills || [];
      const grad = fills.find((f) => f.kind === 'gradient');
      const solid = fills.find((f) => f.kind === 'solid');
      if (grad) out.push(`background: ${grad.css};`);
      else if (solid) out.push(`background: ${cssColor(solid.hex, solid.alpha)};`);

      const rad = info.radius;
      if (Array.isArray(rad)) {
        if (rad.some((v) => v > 0)) {
          out.push(rad.every((v) => round(v) === round(rad[0])) ? `border-radius: ${num(rad[0])}px;` : `border-radius: ${rad.map(num).join(' ')}px;`);
        }
      } else if (rad > 0) out.push(`border-radius: ${num(rad)}px;`);

      const borders = info.borders || [];
      if (borders.length) {
        const bd = borders[0];
        out.push(`border: ${num(bd.thickness)}px solid ${cssColor(bd.hex, bd.alpha)};`);
      }
      const shadows = info.shadows || [];
      if (shadows.length) {
        const parts = shadows.map((sh) => `${sh.inner ? 'inset ' : ''}${num(sh.x)}px ${num(sh.y)}px ${num(sh.blur)}px ${num(sh.spread)}px ${cssColor(sh.hex, sh.alpha)}`);
        out.push(`box-shadow: ${parts.join(', ')};`);
      }
    }
    if (b.opacity != null && b.opacity < 0.999) out.push(`opacity: ${num(b.opacity)};`);
    return out.join('\n');
  }

  // ---- overlay (selection box / hover outline / spacing measurement) -----------
  const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  const OV = {
    cyan: '#22D3EE',
    bg: 'rgba(8,12,18,.94)',
    pill(ctx, x, y, text, opts) {
      opts = opts || {};
      ctx.font = `600 11px ${MONO}`;
      const tw = ctx.measureText(text).width;
      const padX = 6, h = 18, w = tw + padX * 2;
      const vw = ctx._vw || 99999;
      const rx = clamp(x - w / 2, 4, Math.max(4, vw - w - 4));
      const ry = y - h / 2;
      ctx.fillStyle = OV.bg;
      rrPath(ctx, rx, ry, w, h, 4); ctx.fill();
      ctx.strokeStyle = opts.border || 'rgba(34,211,238,.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = opts.color || OV.cyan;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, rx + padX, ry + h / 2 + 0.5);
    },
    measure(ctx, x1, y1, x2, y2, value, vertical) {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.beginPath();
      if (vertical) { ctx.moveTo(x1 - 3, y1); ctx.lineTo(x1 + 3, y1); ctx.moveTo(x2 - 3, y2); ctx.lineTo(x2 + 3, y2); }
      else { ctx.moveTo(x1, y1 - 3); ctx.lineTo(x1, y1 + 3); ctx.moveTo(x2, y2 - 3); ctx.lineTo(x2, y2 + 3); }
      ctx.stroke();
      OV.pill(ctx, (x1 + x2) / 2, (y1 + y2) / 2, String(value));
    },
    gaps(ctx, a, b, zoom) {
      const midY = (() => { const top = Math.max(a.y, b.y), bot = Math.min(a.y + a.h, b.y + b.h); return bot > top ? (top + bot) / 2 : b.y + b.h / 2; })();
      const midX = (() => { const l = Math.max(a.x, b.x), r = Math.min(a.x + a.w, b.x + b.w); return r > l ? (l + r) / 2 : b.x + b.w / 2; })();
      ctx.save();
      ctx.strokeStyle = OV.cyan; ctx.fillStyle = OV.cyan; ctx.lineWidth = 1;
      // horizontal gap
      if (b.x >= a.x + a.w - 0.5) {
        const gap = Math.round((b.x - (a.x + a.w)) / zoom);
        if (gap > 0) OV.measure(ctx, a.x + a.w, midY, b.x, midY, gap, false);
      } else if (a.x >= b.x + b.w - 0.5) {
        const gap = Math.round((a.x - (b.x + b.w)) / zoom);
        if (gap > 0) OV.measure(ctx, b.x + b.w, midY, a.x, midY, gap, false);
      }
      // vertical gap
      if (b.y >= a.y + a.h - 0.5) {
        const gap = Math.round((b.y - (a.y + a.h)) / zoom);
        if (gap > 0) OV.measure(ctx, midX, a.y + a.h, midX, b.y, gap, true);
      } else if (a.y >= b.y + b.h - 0.5) {
        const gap = Math.round((a.y - (b.y + b.h)) / zoom);
        if (gap > 0) OV.measure(ctx, midX, b.y + b.h, midX, a.y, gap, true);
      }
      ctx.restore();
    },
    // s: { sel: {id, rect, w, h} | null, hover: {id, rect} | null, zoom }
    draw(ctx, dpr, vw, vh, s) {
      ctx._vw = vw;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { sel, hover, zoom } = s;
      if (hover && (!sel || hover.id !== sel.id)) {
        ctx.save();
        ctx.strokeStyle = 'rgba(203,213,225,.85)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(hover.rect.x + 0.5, hover.rect.y + 0.5, hover.rect.w, hover.rect.h);
        ctx.restore();
      }
      if (sel) {
        const r = sel.rect;
        // subtle outer glow
        ctx.save();
        ctx.strokeStyle = 'rgba(34,211,238,.22)';
        ctx.lineWidth = 4;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        ctx.restore();
        ctx.save();
        ctx.strokeStyle = OV.cyan;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        ctx.fillStyle = '#081018';
        ctx.lineWidth = 1.25;
        for (const [hx, hy] of [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]]) {
          ctx.beginPath(); ctx.rect(hx - 3, hy - 3, 6, 6); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
        const label = `${round(sel.w, sel.w % 1 ? 1 : 0)} × ${round(sel.h, sel.h % 1 ? 1 : 0)}`;
        OV.pill(ctx, r.x + Math.min(r.w / 2, 60), r.y + r.h + 17, label, { border: 'rgba(34,211,238,.7)' });
        if (hover && hover.id !== sel.id) {
          if (sel.w * sel.h < hover.rect.w * hover.rect.h) OV.gaps(ctx, r, hover.rect, zoom);
          else OV.gaps(ctx, hover.rect, r, zoom);
        }
      }
    },
  };

  // ---- misc -------------------------------------------------------------------
  function sanitizeName(name) {
    return String(name || 'slice').replace(/[\\/:*?"<>|\r\n]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'slice';
  }
  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  function mimeOf(format) {
    return format === 'jpg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : format === 'svg' ? 'image/svg+xml' : 'image/png';
  }
  function extOf(format) { return format === 'jpg' ? 'jpg' : format; }

  function walk(node, fn, depth) {
    if (!node) return;
    fn(node, depth || 0);
    if (node.children) for (const c of node.children) walk(c, fn, (depth || 0) + 1);
  }

  DH.util = {
    clamp, round, esc, normColor, hexOf, rgbaStr, cssColor, parseCssColor,
    adjustRadius, rrPath, parsePoint, tracePointsPath, shapePath, gradientCss,
    TYPE_LABELS, ALIGN_LABELS, BORDER_POS_LABELS, buildCss,
    sanitizeName, download, mimeOf, extOf, walk,
  };
  DH.overlay = OV;
})();
