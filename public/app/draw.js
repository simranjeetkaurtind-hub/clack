/* Clack drawing: each block becomes a list of shapes. The screen (SVG) and the PDF both draw from that same list. */
(function (G) {
  const C = G.Clack, W = 1040, S = 18, LH = 1.25;
  /* Radix Colors: background, border, text and solid for each branch */
  const HUES = C.HUES = [['#edf2fe', '#abbdf9', '#1f2d5c', '#3e63dd'], ['#e0f8f3', '#83cdc1', '#0d3d38', '#12a594'], ['#ffefd6', '#f5ae73', '#582d1d', '#f76b15'], ['#fee9f5', '#e7acd0', '#651249', '#d6409f'], ['#def7f9', '#7dcedc', '#0d3c48', '#00a2c7']];
  const ctx = G.document ? document.createElement('canvas').getContext('2d') : null;
  const tw = (s, size, bold) => { if (!ctx) return s.length * size * 0.56; ctx.font = `${bold ? 600 : 400} 100px Geist, sans-serif`; return ctx.measureText(s).width * size / 100; };
  function wrap(s, w, size, bold) {
    const fit = t => tw(t, size, bold) <= w + 0.5, out = []; let line = '';
    for (let word of String(s).split(' ')) {
      while (!fit(word) && word.length > 2) { if (line) { out.push(line); line = ''; } let n = word.length - 1; while (n > 1 && !fit(word.slice(0, n) + '-')) n--; out.push(word.slice(0, n) + '-'); word = word.slice(n); }
      if (!line) line = word; else if (fit(line + ' ' + word)) line += ' ' + word; else { out.push(line); line = word; }
    }
    if (line) out.push(line); return out.length ? out : [''];
  }
  const text = (k, x, y, s, o = {}) => { const size = o.size || S, lines = o.w ? wrap(s, o.w, size, o.bold) : [String(s)]; return { k, kind: 'text', x, y, lines, size, bold: !!o.bold, align: o.align || 'left', color: o.color || 'ink', edit: o.edit, h: lines.length * size * LH, bw: Math.max(...lines.map(l => tw(l, size, o.bold))) , hue: o.hue }; };
  const PAD = 16, NW = 220, EW = 128, MINH = 44;
  function box(k, x, y, s, o) {
    const size = o.size || S, inner = (o.w || NW) - PAD * 2, lines = s == null ? [] : wrap(s, inner, size, o.bold);
    const w = o.fixed ? o.w : Math.max(EW, Math.min(o.w || NW, Math.max(0, ...lines.map(l => tw(l, size, o.bold))) + PAD * 2 + 2)), h = Math.max(MINH, lines.length * size * LH + 20);
    return { k, kind: 'box', x, y, w, h, lines, size, empty: s == null, solid: !!o.solid, bold: !!o.bold, edit: o.edit, hue: o.hue };
  }
  const path = (k, seg, o = {}) => ({ k, kind: 'path', seg, dash: !!o.dash, color: o.color || 'ink', width: o.width || 2, hue: o.hue });
  const head = (k, x, y, dir) => ({ k, kind: 'head', x, y, dir });

  /* "Week 1, Week 2" is an axis of weeks */
  const MON = /^(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)$/i;
  function axis(b) {
    const l = b.rows.map(r => r.label || ''); if (b.x || b.head) return b.x || b.head; if (l.length < 2) return null; const w = l[0].split(' ')[0];
    if (/^(?:week|month|quarter|day|sprint|phase|year)$/i.test(w) && l.every(x => new RegExp(`^${w} \\d+$`, 'i').test(x))) return w; if (l.every(x => MON.test(x))) return 'Month'; if (l.every(x => /^Q[1-4]$/.test(x))) return 'Quarter'; return l.every(x => /^(?:19|20)\d\d$/.test(x)) ? 'Year' : null;
  }

  const LAY = {
    heading(b, out) { const t = text(b.id + '.t', 0, 0, b.text, { size: [40, 27, 21][b.level - 1], w: 960, bold: true }); out.push(t); return [960, t.h]; },
    para(b, out) { const t = text(b.id + '.t', 0, 0, b.text, { w: 900 }); out.push(t); return [960, t.h]; },
    list(b, out) {
      let y = 0; if (b.title) { out.push(text(b.id + '.t', 0, 0, b.title, { bold: true })); y = 34; }
      b.items.forEach((i, n) => { const t = text(i.id, 32, y, i.text, { w: 868 }); out.push(b.ordered ? text(i.id + '.n', 0, y, n + 1 + '.', {}) : { k: i.id + '.o', kind: 'dot', x: 9, y: y + 11, r: 3 }, t); y += t.h + 9; }); return [960, y];
    },
    notes(b, out) {
      out.push(text(b.id + '.t', 0, 0, 'Key points', { size: 24, bold: true })); let y = 44;
      b.items.forEach(i => { const t = text(i.id, 26, y, i.text, { w: 900 }); out.push({ k: i.id + '.o', kind: 'dot', x: 7, y: y + 11, r: 4 }, t); y += t.h + 12; }); return [960, y];
    },
    text(b, out) { const t = text(b.id + '.t', 0, 0, b.text, { size: 22, w: 860, edit: ['text'] }); out.push(t); return [Math.max(t.bw, 200), t.h]; },

    web(b, out) {
      const cols = []; /* the widest box in each level sets where the next level starts */
      const make = (n, d, hue) => { const x = box(n.id, 0, 0, n.label, { solid: d === 0, bold: d < 2, hue, edit: ['node', n.id], w: n.note ? 250 : NW, fixed: !!n.note }); if (n.note) { x.top = true; x.note = text(n.id + '.d', 0, 0, n.note, { size: 15, w: 250 - PAD * 2, hue, edit: ['note', n.id] }); x.h = x.lines.length * S * LH + x.note.h + 30; } cols[d] = Math.max(cols[d] || 0, x.w); return { n, x, d, kids: n.children.map((c, i) => make(c, d + 1, d ? hue : i % HUES.length)) }; };
      const root = make(b.root, 0), GAP = 64, V = 16; const colX = [0]; cols.forEach((w, i) => { colX[i + 1] = colX[i] + w + GAP; });
      const span = t => t.span = Math.max(t.x.h, t.kids.length ? t.kids.reduce((a, k) => a + span(k), 0) + V * (t.kids.length - 1) : 0);
      span(root); let right = 0;
      const place = (t, top) => {
        t.x.x = colX[t.d]; let y = top + (t.span - (t.kids.reduce((a, k) => a + k.span, 0) + V * Math.max(0, t.kids.length - 1))) / 2;
        t.kids.forEach(k => { place(k, y); y += k.span + V; });
        t.x.y = t.kids.length ? (t.kids[0].x.y + t.kids[0].x.h / 2 + t.kids[t.kids.length - 1].x.y + t.kids[t.kids.length - 1].x.h / 2) / 2 - t.x.h / 2 : top + (t.span - t.x.h) / 2;
        right = Math.max(right, t.x.x + t.x.w);
        t.kids.forEach(k => { const x1 = t.x.x + t.x.w, y1 = t.x.y + t.x.h / 2, x2 = k.x.x, y2 = k.x.y + k.x.h / 2, m = x2 - GAP / 2; out.push(path(k.n.id + '.l', [['M', x1, y1], ['C', m, y1, m, y2, x2, y2]], { dash: k.n.label == null, color: 'edge', hue: k.x.hue })); });
      };
      place(root, 0); const all = []; (function go(t) { all.push(t.x); t.kids.forEach(go); })(root);
      const min = Math.min(...all.map(x => x.y)); if (min < 0) { all.forEach(x => x.y -= min); out.forEach(p => p.seg.forEach(s => { for (let i = 2; i < s.length; i += 2) s[i] -= min; })); }
      out.push(...all); all.forEach(x => { if (x.note) { x.note.x = x.x + PAD; x.note.y = x.y + x.lines.length * S * LH + 18; out.push(x.note); } }); return [right, Math.max(...all.map(x => x.y + x.h))];
    },

    cards(b, out) {
      let y = 0; if (b.title) { out.push(text(b.id + '.t', 0, 0, b.title, { size: 24, bold: true, edit: ['title'] })); y = 44; }
      const per = Math.min(4, Math.max(1, b.items.length)), w = 245, g = 20; let row = 0, right = 0;
      for (let i = 0; i < b.items.length; i += per) {
        const line = b.items.slice(i, i + per).map((it, j) => { const x = box(it.id, j * (w + g), y, it.label, { w, fixed: true, bold: true, hue: (i + j) % HUES.length, edit: ['item', it.id] }); let d = null; if (it.detail) { d = text(it.id + '.d', x.x + PAD, y + x.lines.length * S * LH + 20, it.detail, { size: 16, w: w - PAD * 2, hue: x.hue, edit: ['detail', it.id] }); x.h = x.lines.length * S * LH + d.h + 32; } x.top = !!d; right = Math.max(right, x.x + w); return [x, d]; });
        const h = Math.max(72, ...line.map(([x]) => x.h)); line.forEach(([x, d]) => { x.h = h; out.push(x); if (d) out.push(d); }); y += h + g; row++;
      }
      return [Math.max(right, b.title ? tw(b.title, 24, true) : 0), Math.max(y - g, 40)];
    },

    table(b, out) {
      const P = 16, max = b.columns.length > 4 ? 150 : 260;
      const isNum = b.columns.map((_, k) => b.rows.some(r => r.cells[k] != null) && b.rows.every(r => r.cells[k] == null || /^[^a-z]*\d/i.test(r.cells[k]) && r.cells[k].length < 16));
      const width = (vals, bold) => Math.max(96, Math.min(max, Math.max(0, ...vals.filter(v => v != null).map(v => tw(v, S, bold))) + P * 2));
      const w0 = width([b.head, ...b.rows.map(r => r.label)], true), ws = b.columns.map((c, k) => width([c.label, ...b.rows.map(r => r.cells[k])], true)), xs = [w0]; ws.forEach((w, i) => { xs[i + 1] = xs[i] + w; });
      const total = xs[xs.length - 1]; let y = 0;
      if (b.title) { out.push(text(b.id + '.t', 0, 0, b.title, { size: 24, bold: true, edit: ['title'] })); y = 42; }
      const put = (k, x, w, v, o) => { const num = o.num; if (v == null) { if (o.gap) out.push({ k: k + '.e', kind: 'gap', x: num ? x + w - P - 44 : x + P, y: y + 13, w: 44, h: 18, edit: o.edit }); return MINH; } const t = text(k, num ? x + w - P : x + P, y + 11, v, { w: w - P * 2, bold: o.bold, align: num ? 'right' : 'left', edit: o.edit }); out.push(t); return t.h + 22; };
      if (b.head || b.columns.length) {
        let h = MINH; if (b.head) h = Math.max(h, put(b.id + '.h', 0, w0, b.head, { bold: true }));
        b.columns.forEach((c, k) => { h = Math.max(h, put(c.id, xs[k], ws[k], c.label, { bold: true, num: isNum[k], edit: ['col', c.id] })); });
        y += h; out.push(path(b.id + '.r0', [['M', 0, y], ['L', total, y]], { width: 2, color: 'edge' }));
      }
      b.rows.forEach(r => {
        let h = put(r.id, 0, w0, r.label, { bold: true, gap: true, edit: ['row', r.id] });
        r.cells.forEach((v, k) => { h = Math.max(h, put(r.id + '.' + b.columns[k].id, xs[k], ws[k], v, { num: isNum[k], gap: true, edit: ['cell', r.id, k] })); });
        y += h; out.push(path(r.id + '.r', [['M', 0, y], ['L', total, y]], { width: 1, color: 'rule' }));
      });
      return [Math.max(total, b.title ? tw(b.title, 24, true) : 0), y + 2];
    },

    chart(b, out) {
      const col = b.columns[b.measure] || { label: '' }, vals = b.rows.map(r => C.num(r.cells[b.measure])), n = b.rows.length;
      const title = b.title || (b.bare ? '' : col.label) || '', ya = b.y || (b.bare || !C.same(col.label, title) ? col.label : null), xa = axis(b);
      if (title) out.push(text(b.id + '.t', 0, 0, title, { size: 24, bold: true })); if (ya) out.push(text(b.id + '.ya', 0, title ? 38 : 0, ya, { size: 16, color: 'soft' }));
      const step = Math.min(160, Math.max(64, Math.floor(W / Math.max(1, n)))), bw = Math.min(88, step * 0.62), top = title ? (ya ? 104 : 78) : ya ? 62 : 34, H = 220, base = top + H;
      const hi = Math.max(0, ...vals.filter(v => v != null)), lo = Math.min(0, ...vals.filter(v => v != null)), rng = hi - lo || 1, Y = v => top + (hi - v) / rng * H, zero = Y(0), total = Math.max(step * n, 240), pts = [];
      let foot = 0;
      b.rows.forEach((r, i) => {
        const cx = step * i + step / 2, v = vals[i], raw = r.cells[b.measure];
        if (v == null) out.push({ k: r.id + '.b', kind: 'gap', x: cx - bw / 2, y: zero - 40, w: bw, h: 38, edit: ['cell', r.id, b.measure] });
        else {
          if (b.kind === 'bar') out.push({ k: r.id + '.b', kind: 'bar', x: cx - bw / 2, y: Math.min(Y(v), zero), w: bw, h: Math.max(2, Math.abs(Y(v) - zero)) }); else { pts.push([cx, Y(v)]); out.push({ k: r.id + '.b', kind: 'dot', x: cx, y: Y(v), r: 6 }); }
          out.push(text(r.id + '.v', cx, (v < 0 && b.kind === 'bar' ? Y(v) + 6 : Y(v) - 30), raw, { bold: true, align: 'center', edit: ['cell', r.id, b.measure] }));
        }
        const l = text(r.id + '.x', cx, base + 12 + (lo < 0 ? 24 : 0), r.label || '', { size: 16, w: step - 8, align: 'center', edit: ['row', r.id] }); foot = Math.max(foot, l.y + l.h); out.push(l);
      });
      if (pts.length > 1) out.unshift(path(b.id + '.ln', pts.map((p, i) => [i ? 'L' : 'M', ...p]), { width: 3, color: 'mark' }));
      out.push(path(b.id + '.ax', [['M', 0, zero], ['L', total, zero]], { color: 'edge' }));
      if (xa) { const t = text(b.id + '.xa', total / 2, foot + 8, xa, { size: 16, align: 'center', color: 'soft' }); out.push(t); foot = t.y + t.h; }
      return [Math.max(total, tw(title, 24, true)), foot];
    },

    flow(b, out) {
      const NWF = 188, GX = 96, PER = 4, V = 20, rank = {}, by = i => b.nodes.find(n => n.id === i), order = {}; b.nodes.forEach((n, i) => { order[n.id] = i; });
      const fwd = b.edges.filter(e => order[e.from] < order[e.to]), back = b.edges.filter(e => order[e.from] >= order[e.to]);
      b.nodes.forEach(n => { const ins = fwd.filter(e => e.to === n.id); rank[n.id] = ins.length ? Math.max(...ins.map(e => rank[e.from])) + 1 : 0; });
      /* a step nobody links to sits after the one before it, not on top of the start */
      let y0 = 0; if (b.title) { out.push(text(b.id + '.t', 0, 0, b.title, { size: 24, bold: true, edit: ['title'] })); y0 = 44; }
      const rows = {}, B = {}; let right = 0;
      /* A long flow wraps onto a new row, but never between a question and its answers. */
      const top = Math.max(0, ...Object.values(rank)), wide = r => b.nodes.filter(n => rank[n.id] === r).length > 1, spot = []; for (let r = 0, row = 0, from = 0; r <= top; r++) { if (r - from >= PER) { let cut = r; while (cut > from + 1 && wide(cut)) cut--; if (wide(cut)) cut = r; row++; for (let q = cut; q < r; q++) spot[q] = [row, q - cut]; from = cut; } spot[r] = [row, r - from]; }
      b.nodes.forEach(n => { const x = box(n.id, 0, 0, n.label, { w: NWF, fixed: true, edit: ['step', n.id] }), [r, c] = spot[rank[n.id]]; x.x = c * (NWF + GX); x.round = !/\?$/.test(n.label || ''); if (!x.round) x.hue = 2; B[n.id] = { x, r, c }; const R = rows[r] = rows[r] || { cols: {} }; (R.cols[c] = R.cols[c] || []).push(x); right = Math.max(right, x.x + NWF); });
      const lanes = {}; [...back, ...fwd.filter(e => rank[e.to] - rank[e.from] > 1)].forEach(e => { const r = B[e.from].r; (lanes[r] = lanes[r] || []).push(e.id); });
      let y = y0; Object.keys(rows).map(Number).sort((a, c) => a - c).forEach(r => { const R = rows[r], hs = Object.values(R.cols).map(l => l.reduce((a, x) => a + x.h, 0) + V * (l.length - 1)), h = Math.max(...hs); Object.values(R.cols).forEach(l => { let yy = y + (h - (l.reduce((a, x) => a + x.h, 0) + V * (l.length - 1))) / 2; l.forEach(x => { x.y = yy; yy += x.h + V; }); }); R.top = y; R.bottom = y + h; y += h + 34 + (lanes[r] ? lanes[r].length * 34 : 0); });
      let bottom = 0; const shapes = [];
      b.edges.forEach(e => {
        const f = B[e.from], t = B[e.to], a = f.x, z = t.x, direct = order[e.from] < order[e.to] && rank[e.to] - rank[e.from] === 1;
        if (direct && f.r === t.r) {
          const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = z.x, y2 = z.y + z.h / 2, m = (x1 + x2) / 2;
          shapes.push(path(e.id, [['M', x1, y1], ['C', m, y1, m, y2, x2 - 9, y2]], { color: 'edge' }), head(e.id + '.h', x2, y2, 'r'));
          if (e.label) { const l = text(e.id + '.t', m - 4, 0, e.label, { size: 14, w: GX - 6, align: 'center', color: 'mark', edit: ['edge', e.id] }); l.y = Math.min((y1 + y2) / 2 - l.h - 4, 1e9) ; if (y1 !== y2) { l.plate = true; l.y = (y1 + y2) / 2 - l.h / 2; } shapes.push(l); }
        } else {
          const k = lanes[f.r] ? lanes[f.r].indexOf(e.id) : -1;
          if (direct) { const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = z.x + z.w / 2, y2 = z.y, m = rows[t.r].top - 17; shapes.push(path(e.id, [['M', x1, y1], ['L', x1, m], ['L', x2, m], ['L', x2, y2 - 9]], { color: 'edge' }), head(e.id + '.h', x2, y2, 'd')); if (e.label) shapes.push(text(e.id + '.t', (x1 + x2) / 2, m - 20, e.label, { size: 14, align: 'center', color: 'mark', edit: ['edge', e.id] })); return; }
          const lane = rows[f.r].bottom + 26 + k * 34, self = e.from === e.to, x1 = a.x + a.w * (self ? 0.75 : 0.6) + k * 6, x2 = z.x + z.w * (self ? 0.25 : 0.4) - k * 6;
          const up = f.r === t.r, y2 = up ? z.y + z.h : z.y, dir = up || t.r < f.r ? 'u' : 'd';
          if (up) shapes.push(path(e.id, [['M', x1, a.y + a.h], ['L', x1, lane], ['L', x2, lane], ['L', x2, z.y + z.h + 9]], { color: 'edge' }), head(e.id + '.h', x2, z.y + z.h, 'u'));
          else if (dir === 'd') shapes.push(path(e.id, [['M', x1, a.y + a.h], ['L', x1, lane], ['L', x2, lane], ['L', x2, y2 - 9]], { color: 'edge' }), head(e.id + '.h', x2, y2, 'd'));
          else { const gx = right + 22 + k * 10, ly = rows[t.r].bottom + 14; right = Math.max(right, right); shapes.push(path(e.id, [['M', x1, a.y + a.h], ['L', x1, lane], ['L', gx, lane], ['L', gx, ly], ['L', x2, ly], ['L', x2, z.y + z.h + 9]], { color: 'edge' }), head(e.id + '.h', x2, z.y + z.h, 'u')); }
          bottom = Math.max(bottom, lane + 6);
          if (e.label) shapes.push({ ...text(e.id + '.t', (x1 + x2) / 2, lane - 9, e.label, { size: 14, align: 'center', color: 'mark', edit: ['edge', e.id] }), plate: true });
        }
      });
      out.push(...shapes, ...b.nodes.map(n => B[n.id].x)); let x2 = right; out.forEach(o => o.kind === 'path' && o.seg.forEach(s => { x2 = Math.max(x2, s[s.length - 2] + 4); }));
      return [x2, Math.max(bottom, ...b.nodes.map(n => B[n.id].x.y + B[n.id].x.h))];
    }
  };
  C.layout = b => { const out = [], [w, h] = LAY[b.type](b, out); return { w: Math.ceil(w) + 4, h: Math.ceil(h) + 4, items: out }; };
  /* Under a heading that already says it, a drawing does not repeat its title. */
  C.shown = page => { let h = null; return page.blocks.map(b => { if (b.type === 'heading') { h = b.text; return b; } return h && (b.title ? C.same(b.title, h) : b.type === 'chart') ? { ...b, title: null, bare: true } : b; }); };
  C.describe = b => { const l = x => x || 'empty'; if (b.type === 'heading' || b.type === 'para') return b.text; if (b.type === 'list') return 'List: ' + b.items.map(i => i.text).join('; '); if (b.type === 'text') return b.text; if (b.type === 'notes') return 'Key points: ' + b.items.map(i => i.text).join('; '); if (b.type === 'web') { const f = n => l(n.label) + (n.note ? ' (' + n.note + ')' : '') + (n.children.length ? ', made up of ' + n.children.map(f).join('; ') : ''); return 'Web: ' + f(b.root); } if (b.type === 'cards') return `Cards${b.title ? ', ' + b.title : ''}: ` + b.items.map(i => l(i.label)).join(', '); if (b.type === 'flow') return 'Flowchart: ' + b.edges.map(e => `${b.nodes.find(n => n.id === e.from).label} to ${b.nodes.find(n => n.id === e.to).label}${e.label ? ' if ' + e.label : ''}`).join(', '); return `${b.type === 'table' ? 'Table' : 'Chart'}: ` + b.rows.map(r => `${l(r.label)} ${r.cells.map((v, k) => `${b.columns[k].label || ''} ${l(v)}`).join(', ')}`).join('; '); };

  /* ---- screen ---- */
  const NS = 'http://www.w3.org/2000/svg', el = (t, a = {}) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
  const dOf = seg => seg.map(s => s[0] + s.slice(1).map(n => Math.round(n * 10) / 10).join(' ')).join(' ');
  function lines(g, it, x, y, anchor, cls) {
    const key = JSON.stringify([it.lines, it.size, it.bold, anchor, it.kind === 'box' ? [x, y] : 0]); if (g._t === key) return false; const had = g._t; g._t = key;
    let t = g.querySelector('text'); if (!t) { t = el('text'); g.append(t); } t.replaceChildren(); t.setAttribute('class', cls); t.setAttribute('font-size', it.size); t.setAttribute('font-weight', it.bold ? 700 : 400); t.setAttribute('text-anchor', anchor);
    it.lines.forEach((l, i) => { const s = el('tspan', { x, y: y + it.size * 0.95 + i * it.size * LH }); s.textContent = l; t.append(s); });
    return had ? JSON.parse(had)[0].join() !== it.lines.join() : true;
  }
  C.paint = function (svg, lay, quiet) {
    const map = svg._m = svg._m || new Map(), live = new Set(); svg.setAttribute('viewBox', `-2 -2 ${lay.w} ${lay.h}`); svg.style.width = lay.w + 'px'; svg.style.height = 'auto'; svg.style.aspectRatio = lay.w + '/' + lay.h;
    let prev = null;
    for (const it of lay.items) {
      live.add(it.k); let g = map.get(it.k), born = false; if (g && g._kind !== it.kind) { g.remove(); map.delete(it.k); g = null; }
      if (!g) { g = el('g'); g._kind = it.kind; map.set(it.k, g); born = true; }
      if (prev ? prev.nextSibling !== g : svg.firstChild !== g) svg.insertBefore(g, prev ? prev.nextSibling : svg.firstChild); prev = g;
      let changed = born; g._it = it; g.setAttribute('class', it.kind + (it.empty ? ' empty' : '') + (it.solid ? ' solid' : '') + (it.dash ? ' dash' : '') + ' c-' + (it.color || 'ink') + (it.edit ? ' can' : '') + (it.hue != null && !it.solid ? ' h' + it.hue : ''));
      if (it.kind !== 'path') g.style.transform = `translate(${it.x}px,${it.y}px)`;
      const shape = (t) => { let s = g.querySelector(t); if (!s) { s = el(t); g.prepend(s); } return s; };
      if (it.kind === 'box' || it.kind === 'gap' || it.kind === 'bar') { const r = shape('rect'); r.style.width = it.w + 'px'; r.style.height = it.h + 'px'; r.setAttribute('rx', it.round ? Math.min(22, it.h / 2) : it.kind === 'bar' ? 6 : 10); if (it.kind === 'bar' && !born && g._h !== it.h) changed = true; g._h = it.h; }
      if (it.kind === 'box') { const c = lines(g, it, it.top ? PAD : it.w / 2, it.top ? 12 : (it.h - it.lines.length * it.size * LH) / 2, it.top ? 'start' : 'middle', 't'); changed = changed || c; }
      if (it.kind === 'text') { const a = { left: 'start', right: 'end', center: 'middle' }[it.align]; if (it.plate) { const r = shape('rect'), w = it.bw + 10; r.setAttribute('class', 'plate'); r.setAttribute('x', -w / 2); r.setAttribute('y', 0); r.style.width = w + 'px'; r.style.height = it.h + 'px'; } changed = lines(g, it, 0, 0, a, 't') || changed; }
      if (it.kind === 'dot') { const c = shape('circle'); c.setAttribute('r', it.r); }
      if (it.kind === 'path') { const p = shape('path'); p.style.d = `path("${dOf(it.seg)}")`; p.setAttribute('stroke-width', it.width); }
      if (it.kind === 'head') { const p = shape('path'); p.setAttribute('d', { r: 'M0 0L-11 -6L-11 6Z', d: 'M0 0L-6 -11L6 -11Z', u: 'M0 0L-6 11L6 11Z' }[it.dir]); }
      if (changed && !quiet) { g.classList.remove('fresh'); void g.getBoundingClientRect(); g.classList.add('fresh'); if (born) g.classList.add('born'); }
    }
    for (const [k, g] of map) if (!live.has(k)) { g.remove(); map.delete(k); }
  };

  /* ---- PDF ---- */
  const COL = { ink: [28, 32, 36], mark: [62, 99, 221], rule: [224, 225, 230], soft: [96, 100, 108], edge: [139, 141, 152] }, rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  C.pdf = function (JsPDF, fonts, page, title) {
    const written = page.blocks.some(b => b.type === 'heading'), doc = new JsPDF({ unit: 'pt', format: 'a4', orientation: written ? 'portrait' : 'landscape', compress: true });
    let face = 'helvetica'; if (fonts) { doc.addFileToVFS('r.ttf', fonts[0]); doc.addFont('r.ttf', 'CP', 'normal'); doc.addFileToVFS('b.ttf', fonts[1]); doc.addFont('b.ttf', 'CP', 'bold'); face = 'CP'; }
    const PW = doc.internal.pageSize.getWidth(), PH = doc.internal.pageSize.getHeight(), M = 40, safe = s => fonts ? s : s.replace(/₹\s?/g, 'Rs ').replace(/[→]/g, '>');
    let y = M; const parts = [];
    [...C.shown(page).filter(b => b.type !== 'notes'), ...page.blocks.filter(b => b.type === 'notes')].forEach(b => { if (b.type === 'table' && b.rows.length > 14) for (let i = 0; i < b.rows.length; i += 14) parts.push({ ...b, rows: b.rows.slice(i, i + 14) }); else parts.push(b); });
    /* A page with headings prints as an upright document. Page breaks are chosen for the whole document at once: as few pages as possible, sections kept
       whole, the space spread evenly. Drawings may shrink a little to stay with their section. */
    const W = PW - 2 * M, H = PH - 2 * M, base = written ? W / 960 : 0.74, SHRINK = written ? 0.78 : 0.9;
    const it = parts.map((b, i) => { const L = C.layout(b), k = Math.min(base, W / L.w, H / L.h), next = parts[i + 1], head = b.type === 'heading'; return { b, L, k, h: L.h * k, text: C.DOC.includes(b.type), head, gap: head ? 10 : next && next.type === 'heading' ? (next.level === 3 ? 18 : 26) : C.DOC.includes(b.type) ? 13 : 22 }; });
    const fit = (i, j) => { let t = 0, d = 0; for (let n = i; n < j; n++) { if (it[n].text) t += it[n].h; else d += it[n].h; if (n < j - 1) t += it[n].gap; } const s = d && t + d > H ? (H - t) / d : 1; return t > H || s < SHRINK ? null : { s, left: H - t - d * s }; };
    const best = [{ cost: 0 }], N = it.length;
    for (let j = 1; j <= N; j++) for (let i = j - 1; i >= 0; i--) {
      const f = fit(i, j) || (j === i + 1 ? { s: 1, left: 0 } : null); if (!f) break; if (!best[i]) continue;
      const apart = written && j < N && !it[j].head, cut = j < N && it[j - 1].head ? 1e7 : apart ? 1e5 : 0;
      const cost = best[i].cost + 1e6 + f.left * f.left + ((1 - f.s) * 500) ** 2 + cut; if (!best[j] || cost < best[j].cost) best[j] = { cost, i, s: f.s };
    }
    const starts = new Map(); for (let j = N; j > 0; j = best[j].i) starts.set(best[j].i, best[j].s); let shrink = 1;
    it.forEach(({ b, L, k: k0, text: words, gap }, i) => {
      if (starts.has(i)) { shrink = starts.get(i); if (i) { doc.addPage(); y = M; } } const k = words ? k0 : k0 * shrink;
      const X = v => M + v * k, Y = v => y + v * k, col = c => COL[c] || COL.ink;
      const put = (it, x, y0, align) => { doc.setFont(face, it.bold ? 'bold' : 'normal'); doc.setFontSize(it.size * k); it.lines.forEach((l, i) => doc.text(safe(l), X(x), Y(y0 + it.size * 0.95 + i * it.size * LH), { align })); };
      L.items.forEach(it => {
        doc.setLineDashPattern(it.dash || it.empty || it.kind === 'gap' ? [4 * k, 4 * k] : [], 0); doc.setLineWidth((it.width || 2) * k); doc.setDrawColor(...col(it.color)); doc.setTextColor(...col(it.color)); const H = it.hue != null && !it.solid ? HUES[it.hue].map(rgb) : null; if (H) { doc.setTextColor(...H[2]); if (it.kind === 'path') doc.setDrawColor(...H[1]); }
        if (it.kind === 'box') { const r = (it.round ? Math.min(22, it.h / 2) : 10) * k; doc.setDrawColor(...(it.empty ? COL.edge : H ? H[1] : it.solid ? COL.ink : COL.edge)); if (it.solid && !it.empty) doc.setFillColor(...COL.ink); else if (H && !it.empty) doc.setFillColor(...H[0]); else doc.setFillColor(255, 255, 255); doc.roundedRect(X(it.x), Y(it.y), it.w * k, it.h * k, r, r, 'FD'); if (it.solid) doc.setTextColor(255, 255, 255); put(it, it.x + (it.top ? PAD : it.w / 2), it.y + (it.top ? 12 : (it.h - it.lines.length * it.size * LH) / 2), it.top ? 'left' : 'center'); }
        else if (it.kind === 'gap') { doc.setDrawColor(...COL.rule); doc.roundedRect(X(it.x), Y(it.y), it.w * k, it.h * k, 3 * k, 3 * k, 'S'); }
        else if (it.kind === 'bar') { doc.setFillColor(...COL.mark); doc.roundedRect(X(it.x), Y(it.y), it.w * k, it.h * k, 4 * k, 4 * k, 'F'); }
        else if (it.kind === 'dot') { doc.setFillColor(...COL.mark); doc.circle(X(it.x), Y(it.y), it.r * k, 'F'); }
        else if (it.kind === 'text') { if (it.plate) { doc.setFillColor(255, 255, 255); doc.rect(X(it.x - it.bw / 2 - 5), Y(it.y), (it.bw + 10) * k, it.h * k, 'F'); } put(it, it.x, it.y, it.align); }
        else if (it.kind === 'head') { doc.setFillColor(...COL.edge); const p = { r: [[0, 0], [-11, -6], [-11, 6]], d: [[0, 0], [-6, -11], [6, -11]], u: [[0, 0], [-6, 11], [6, 11]] }[it.dir].map(([a, c]) => [X(it.x + a), Y(it.y + c)]); doc.triangle(...p[0], ...p[1], ...p[2], 'F'); }
        else if (it.kind === 'path') { let c = null; it.seg.forEach(s => { if (s[0] === 'M') c = [s[1], s[2]]; else if (s[0] === 'L') { doc.line(X(c[0]), Y(c[1]), X(s[1]), Y(s[2])); c = [s[1], s[2]]; } else { doc.lines([[(s[1] - c[0]) * k, (s[2] - c[1]) * k, (s[3] - c[0]) * k, (s[4] - c[1]) * k, (s[5] - c[0]) * k, (s[6] - c[1]) * k]], X(c[0]), Y(c[1])); c = [s[5], s[6]]; } }); }
      });
      y += L.h * k + gap;
    });
    doc.setProperties({ title: title || 'Clack page' }); return doc;
  };
})(globalThis);
