/* Built-in demo design (Figma REST `files` response shape) so the app can be tried offline. */
(function () {
  const DH = (window.DH = window.DH || {});

  function rgb(hex, a) {
    return {
      r: parseInt(hex.slice(1, 3), 16) / 255, g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5, 7), 16) / 255,
      a: a == null ? 1 : a,
    };
  }
  const solid = (hex, opacity) => ({ type: 'SOLID', color: rgb(hex), opacity: opacity == null ? 1 : opacity, visible: true });
  const solidA = (hex, alpha) => ({ type: 'SOLID', color: rgb(hex, alpha), visible: true });
  const grad = (type, stops, from, to) => ({
    type, visible: true,
    gradientStops: stops.map(([pos, hex, a]) => ({ position: pos, color: rgb(hex, a == null ? 1 : a) })),
    gradientHandlePositions: [
      { x: from[0], y: from[1] }, { x: to[0], y: to[1] },
      { x: (from[0] + to[0]) / 2 + 0.12, y: (from[1] + to[1]) / 2 + 0.12 },
    ],
  });
  const shadow = (hex, a, x, y, radius) => ({ type: 'DROP_SHADOW', color: rgb(hex, a), offset: { x, y }, radius, spread: 0, visible: true });

  let seq = 0;
  function N(type, name, rel, props, children) {
    return { __t: type, id: 'demo-' + (++seq), name, __rel: rel, props: props || {}, __children: children || [] };
  }
  function finalize(n, ox, oy) {
    const x = ox + n.__rel[0], y = oy + n.__rel[1], w = n.__rel[2], h = n.__rel[3];
    const out = Object.assign({ id: n.id, name: n.name, type: n.__t, absoluteBoundingBox: { x, y, width: w, height: h }, visible: true }, n.props);
    if (n.__children.length) out.children = n.__children.map((c) => finalize(c, x, y));
    return out;
  }

  const R = (name, rel, props) => N('RECTANGLE', name, rel, props);
  const E = (name, rel, props) => N('ELLIPSE', name, rel, props);
  const F = (name, rel, props, children) => N('FRAME', name, rel, props, children);
  const T = (name, chars, rel, o) => {
    o = o || {};
    const size = o.size || 14, lh = o.lh || Math.round(size * 1.4);
    return N('TEXT', name, rel, {
      characters: chars,
      fills: [solid(o.color || '#F8FAFC')],
      style: {
        fontFamily: o.font || 'PingFang SC', fontSize: size, fontWeight: o.weight || 400,
        lineHeightPx: lh, letterSpacing: o.ls || 0, textAlignHorizontal: o.align || 'LEFT',
      },
    });
  };

  function build() {
    seq = 0;
    const bars = [
      ['Bar 01', 30, 0.22], ['Bar 02', 44, 0.3], ['Bar 03', 38, 0.26], ['Bar 04', 56, 0.38],
      ['Bar 05', 48, 0.32], ['Bar 06', 66, 0.46], ['Bar 07', 58, 0.4], ['Bar 08', 78, 0.56],
      ['Bar 09', 64, 0.48], ['Bar 10', 88, 0.68], ['Bar 11', 76, 0.6], ['Bar 12', 98, 1],
    ];
    const cardChildren = [
      T('Label', '今日处理订单', [24, 22, 160, 18], { size: 13, color: '#8FA3BD', lh: 18 }),
      T('Value', '12,480', [24, 44, 170, 42], { size: 34, weight: 700, lh: 42 }),
      R('Trend Badge', [256, 24, 60, 26], { cornerRadius: 13, fills: [solidA('#34D399', 0.16)] }),
      T('Trend Text', '+12.4%', [256, 29, 60, 16], { size: 12, weight: 600, color: '#34D399', lh: 16, align: 'CENTER' }),
    ];
    bars.forEach((b, i) => {
      const x = 24 + i * 24.34;
      cardChildren.push(R(b[0], [x, 148 - b[1], 14, b[1]], { cornerRadius: 4, fills: [solid('#22D3EE', b[2])] }));
    });

    const login = F('Sign in / 登录', [0, 0, 375, 720], {
      clipsContent: true,
      fills: [grad('GRADIENT_LINEAR', [[0, '#0B1220'], [1, '#13273F']], [0, 0], [0.35, 1])],
    }, [
      E('Glow', [-80, -90, 290, 290], { fills: [grad('GRADIENT_RADIAL', [[0, '#22D3EE', 0.3], [1, '#22D3EE', 0]], [0.5, 0.5], [1, 0.5])] }),
      R('Logo Mark', [32, 88, 52, 52], { cornerRadius: 16, fills: [solid('#22D3EE')] }),
      E('Logo Dot', [50, 106, 16, 16], { fills: [solid('#06121E')] }),
      T('Title', '欢迎回来', [32, 164, 311, 40], { size: 28, weight: 600, lh: 40 }),
      T('Subtitle', '登录以继续使用 Deliver 设计交付台', [32, 210, 311, 22], { size: 14, color: '#8FA3BD', lh: 22 }),
      F('Form', [32, 260, 311, 236], {}, [
        R('Input / Email', [0, 0, 311, 48], { cornerRadius: 12, fills: [solidA('#FFFFFF', 0.05)], strokes: [solidA('#FFFFFF', 0.14)], strokeWeight: 1, strokeAlign: 'INSIDE' }),
        T('Placeholder / Email', 'name@company.com', [16, 13, 240, 22], { size: 14, color: '#64748B', lh: 22 }),
        R('Input / Password', [0, 64, 311, 48], { cornerRadius: 12, fills: [solidA('#FFFFFF', 0.05)], strokes: [solidA('#FFFFFF', 0.14)], strokeWeight: 1, strokeAlign: 'INSIDE' }),
        T('Placeholder / Password', '••••••••••', [16, 77, 200, 22], { size: 14, color: '#64748B', lh: 22 }),
        R('Button / Primary', [0, 136, 311, 48], {
          cornerRadius: 12,
          fills: [grad('GRADIENT_LINEAR', [[0, '#67E8F9'], [1, '#22D3EE']], [0, 0], [1, 1])],
          effects: [shadow('#22D3EE', 0.35, 0, 8, 20)],
        }),
        T('Button Label', '登 录', [0, 148, 311, 24], { size: 15, weight: 600, color: '#06121E', lh: 24, align: 'CENTER' }),
        T('Link / Forgot', '忘记密码？', [0, 208, 311, 20], { size: 13, color: '#22D3EE', lh: 20, align: 'RIGHT' }),
      ]),
      T('Footer', 'v3.2 · Design Handoff · 纯前端交付', [32, 672, 311, 18], { size: 12, color: '#4B5F76', lh: 18, align: 'CENTER' }),
    ]);

    const card = F('Card / 数据概览', [455, 0, 340, 168], {
      cornerRadius: 20,
      fills: [solid('#101A2A')],
      strokes: [solidA('#FFFFFF', 0.08)], strokeWeight: 1, strokeAlign: 'INSIDE',
      effects: [shadow('#000000', 0.45, 0, 16, 32)],
      exportSettings: [{ format: 'PNG', constraint: { type: 'SCALE', value: 2 } }],
      clipsContent: true,
    }, cardChildren);

    return {
      name: 'Deliver Demo',
      document: {
        id: '0:0', name: 'Document', type: 'DOCUMENT',
        children: [
          {
            id: '0:1', name: 'Page 1', type: 'CANVAS',
            children: [finalize(login, 0, 0), finalize(card, 0, 0)],
          },
        ],
      },
    };
  }

  DH.demoData = build;
})();
