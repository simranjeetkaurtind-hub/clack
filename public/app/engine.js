/* Clack engine: holds the page, applies commands, undoes them. No DOM in here.
   Commands: add_block, update_block, convert_block, delete_block, undo, no_change. */
(function (G) {
  const C = G.Clack = G.Clack || {};
  const TYPES = ['heading', 'para', 'list', 'notes', 'text', 'cards', 'web', 'table', 'chart', 'flow'];
  const MAX_DEPTH = 3; // levels below the parent

  const clone = o => JSON.parse(JSON.stringify(o));
  const WORDNUM = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
  const norm = s => String(s == null ? '' : s).toLowerCase().replace(/[’]/g, "'").replace(/[^\p{L}\p{N}%.' ]+/gu, ' ').replace(/\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
  const same = (a, b) => norm(a) === norm(b) && norm(a) !== '';
  const cap = s => { s = String(s).trim(); return s ? s[0].toUpperCase() + s.slice(1).replace(/ [b-z]$/, m => m.toUpperCase()).replace(/^(\w+) a$/, '$1 A') : s; };
  const label = v => { if (v == null) return null; const s = String(v).replace(/\s+/g, ' ').trim(); return s ? cap(s).slice(0, 160) : null; };

  /* Written text keeps its full length. Names and labels stay short. */
  const prose = (v, max = 1500) => { if (v == null) return null; const s = String(v).replace(/\s+/g, ' ').trim(); return s ? (s[0].toUpperCase() + s.slice(1)).slice(0, max) : null; };
  const DOC = ['heading', 'para', 'list'];

  const newPage = () => ({ seq: 0, focus: null, blocks: [] });
  const nid = (p, k) => k + (++p.seq);

  const walk = (n, fn, parent = null, depth = 0) => { fn(n, parent, depth); n.children.forEach(c => walk(c, fn, n, depth + 1)); };
  const findNode = (b, name) => { let hit = null; walk(b.root, (n, parent, depth) => { if (!hit && same(n.label, name)) hit = { n, parent, depth }; }); return hit; };
  /* "Department A" means the item A when the page is about a department, or its parts are departments. "Feature A" does not. */
  const GROUP = /^(?:the )?(?:department|team|vertical|squad|group|division|unit|pod|branch)s?$/;
  const one1 = s => norm(s).replace(/s$/, '');
  function resolve(b, name) {
    if (name == null) return null;
    const hit = findNode(b, name); if (hit) return hit;
    const w = norm(name).replace(/^(?:the|our|this|that) /, '').split(' '), short = (head, rest) => rest.length && (GROUP.test(head) || same(head, b.root.label) || (b.noun && one1(head) === one1(b.noun))) ? findNode(b, rest.join(' ')) : null;
    return findNode(b, w.join(' ')) || short(w[0], w.slice(1)) || short(w[w.length - 1], w.slice(0, -1));
  }
  const height = n => n.children.length ? 1 + Math.max(...n.children.map(height)) : 0;

  /* Every named thing in a block, for matching speech against the page. */
  function names(b) {
    const out = [];
    if (b.type === 'web') walk(b.root, n => n.label && out.push(n.label));
    if (b.type === 'cards') b.items.forEach(i => i.label && out.push(i.label));
    if (b.type === 'table' || b.type === 'chart') { b.rows.forEach(r => r.label && out.push(r.label)); }
    if (b.type === 'flow') b.nodes.forEach(n => n.label && out.push(n.label));
    return out;
  }
  const allNames = p => { const s = new Map(); [...p.blocks].reverse().forEach(b => names(b).forEach(n => s.has(norm(n)) || s.set(norm(n), n))); return [...s.values()]; };

  const getBlock = (p, id) => {
    if (id == null || id === 'that' || id === 'last') id = p.focus;
    return p.blocks.find(b => b.id === id) || null;
  };

  function mkNode(p, x, depth = 0) {
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      const kids = depth < MAX_DEPTH && Array.isArray(x.children) ? x.children.slice(0, 12).map(c => mkNode(p, c, depth + 1)) : [];
      const n = { id: nid(p, 'n'), label: label(x.label), children: kids }; if (x.detail && depth) n.note = label(x.detail); return n;
    }
    return { id: nid(p, 'n'), label: label(x), children: [] };
  }
  const colIndex = (b, name) => b.columns.findIndex(c => same(c.label, name));
  const rowOf = (b, name) => b.rows.find(r => same(r.label, name));

  function build(p, c) {
    const id = nid(p, 'b'), type = c.type;
    if (type === 'heading') { const t = prose(c.text || c.title, 160); return t && { id, type, level: Math.min(3, Math.max(1, +c.level || 2)), text: t }; }
    if (type === 'para') { const t = prose(c.text); return t && { id, type, text: t }; }
    if (type === 'list') { const items = points(p, c, []); return items.length ? { id, type, ordered: !!c.ordered, title: label(c.title), items } : null; }
    if (type === 'notes') { const items = points(p, c, []); return items.length ? { id, type, items } : null; }
    if (type === 'text') { const t = label(c.text); return t && { id, type, text: t }; }
    if (type === 'web') {
      const root = mkNode(p, { label: c.root && typeof c.root === 'object' ? c.root.label : c.root, children: c.children || (c.root && c.root.children) || [] });
      if (!root.label && !root.children.length) return null;
      return { id, type, noun: c.noun || null, root };
    }
    if (type === 'cards') {
      const items = (c.items || []).slice(0, 12).map(i => i && typeof i === 'object' ? { id: nid(p, 'i'), label: label(i.label), detail: label(i.detail) } : { id: nid(p, 'i'), label: label(i), detail: null });
      return items.length || c.title ? { id, type, title: label(c.title), noun: c.noun || null, items } : null;
    }
    if (type === 'table' || type === 'chart') {
      const columns = (c.columns || []).slice(0, 8).map(l => ({ id: nid(p, 'c'), label: label(l) }));
      const rows = (c.rows || []).slice(0, 30).map(r => {
        const lab = Array.isArray(r) ? r[0] : r.label, vals = Array.isArray(r) ? r.slice(1) : (r.cells || r.values || []);
        return { id: nid(p, 'r'), label: label(lab), cells: columns.map((_, k) => cell(vals[k])) };
      });
      if (!rows.length && !columns.length) return null;
      const b = { id, type, title: label(c.title), columns, rows };
      if (c.head) b.head = label(c.head); if (c.x) b.x = label(c.x); if (c.y) b.y = label(c.y);
      if (type === 'chart') { b.kind = c.kind === 'line' ? 'line' : 'bar'; b.measure = 0; }
      return b;
    }
    if (type === 'flow') {
      const b = { id, type, title: label(c.title), nodes: [], edges: [] };
      (c.steps || []).slice(0, 20).forEach(s => step(p, b, s));
      const links = Array.isArray(c.links) ? c.links : b.nodes.slice(1).map((n, i) => ({ from: b.nodes[i].label, to: n.label }));
      links.forEach(l => link(p, b, l));
      return b.nodes.length ? b : null;
    }
    return null;
  }
  /* Key points: short bullets for what matters but has no shape. One list per page. */
  function points(p, c, have) { const l = c.items || [c.text]; return (Array.isArray(l) ? l : [l]).map(x => prose(x && typeof x === 'object' ? x.text || x.label : x, 400)).filter((t, i, a) => t && a.indexOf(t) === i && !have.some(h => same(h.text, t))).slice(0, 20).map(text => ({ id: nid(p, 'p'), text })); }

  /* ---- where a block goes. Headings divide the page into sections. ---- */
  const content = b => { const n = new Map((b.nodes || []).map((x, i) => [x.id, i])); return JSON.stringify(b, (k, v) => k === 'id' ? undefined : (k === 'from' || k === 'to') && n.has(v) ? n.get(v) : v); };
  const bare = s => norm(s).replace(/^\d+ (?=\D)/, ''); /* "1. The problem" is the section "The problem" */
  const headingAt = (p, name) => { const q = bare(name); return p.blocks.findIndex(b => b.type === 'heading' && (b.id === name || bare(b.text) === q)); };
  /* A section moves as a whole: its heading and everything under it. */
  function move(p, b, c) {
    if (b.type !== 'heading' || b.level === 1) return place(p, b, c);
    const i = p.blocks.indexOf(b), was = p.blocks.map(x => x.id).join(); let end = i + 1; while (end < p.blocks.length && !(p.blocks[end].type === 'heading' && p.blocks[end].level <= b.level)) end++;
    const rest = p.blocks.splice(i + 1, end - i - 1); if ([c.before, c.after, c.section].some(r => r != null && rest.some(x => x.id === r))) return false;
    if (c.after != null) { const h = headingAt(p, c.after), a = h >= 0 ? h : -1; if (a >= 0) { let z = a + 1; while (z < p.blocks.length && !(p.blocks[z].type === 'heading' && p.blocks[z].level <= p.blocks[a].level)) z++; c = { after: p.blocks[p.blocks[z - 1] === b ? z - 2 : z - 1].id }; if (c.after === b.id) c = {}; } }
    place(p, b, c); p.blocks.splice(p.blocks.indexOf(b) + 1, 0, ...rest); return p.blocks.map(x => x.id).join() !== was;
  }
  /* The same words changed everywhere on the page, such as a product name. */
  function replaceText(p, from, to) {
    from = String(from || '').trim(); to = String(to || '').trim(); if (!from || !to || from === to) return false;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu'); let hit = false;
    const go = o => { for (const k in o) { if (k === 'id' || k === 'type' || k === 'from' || k === 'to' || k === 'kind') continue; if (typeof o[k] === 'string') { const v = o[k].replace(re, () => to); if (v !== o[k]) { o[k] = v; hit = true; } } else if (o[k] && typeof o[k] === 'object') go(o[k]); } };
    p.blocks.forEach(go); return hit;
  }
  /* What is wrong with a page as a document, in words. */
  function lint(p) {
    const out = [], heads = p.blocks.some(b => b.type === 'heading');
    p.blocks.forEach((b, i) => {
      const next = p.blocks[i + 1];
      if (b.type === 'heading' && b.level > 1 && (!next || (next.type === 'heading' && next.level <= b.level))) out.push(`${b.id}: the heading "${b.text}" has nothing under it`);
      if (heads && b.type !== 'heading' && b.type !== 'notes' && !p.blocks.slice(0, i).some(x => x.type === 'heading' && x.level > 1) && !(b.type === 'para' && i === 1)) out.push(`${b.id}: this ${b.type} is not under a section heading`);
      if (b.type === 'flow') b.nodes.forEach((n, k) => {
        const outs = b.edges.filter(e => e.from === n.id), ins = b.edges.filter(e => e.to === n.id);
        if (b.nodes.length > 1 && !outs.length && !ins.length) out.push(`${b.id}: the step "${n.label}" is not linked to anything`); else if (k && !ins.length) out.push(`${b.id}: nothing leads to the step "${n.label}"`);
        if (/\?$/.test(n.label || '') && (outs.length < 2 || outs.some(e => !e.label))) out.push(`${b.id}: the decision "${n.label}" needs a labelled link for each answer`);
      });
    });
    return out;
  }
  function place(p, b, c) {
    const l = p.blocks.filter(x => x !== b), q = { blocks: l }, at = r => { const i = l.findIndex(x => x.id === r); return i >= 0 ? i : headingAt(q, r); }; let i = l.length;
    if (b.type === 'heading' && b.level === 1) i = 0;
    else if (c.before != null && at(c.before) >= 0) i = at(c.before);
    else if (c.after != null && at(c.after) >= 0) i = at(c.after) + 1;
    else if (c.section != null && headingAt(q, c.section) >= 0) {
      const h = headingAt(q, c.section), lv = l[h].level === 1 ? 3 : l[h].level; let end = h + 1; while (end < l.length && !(l[end].type === 'heading' && l[end].level <= lv)) end++;
      /* Text comes first in a section, then its drawings. */
      i = end; if (b.type === 'para' || b.type === 'list') { i = h + 1; while (i < end && (l[i].type === 'para' || l[i].type === 'list')) i++; }
    }
    const was = p.blocks.indexOf(b); l.splice(i, 0, b); p.blocks = l; return was !== i;
  }
  const cell = v => v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, 80);

  function step(p, b, s) {
    const l = label(s && typeof s === 'object' ? s.label : s);
    if (!l) return null;
    const have = b.nodes.find(n => same(n.label, l));
    if (have) return have;
    const n = { id: nid(p, 's'), label: l }; b.nodes.push(n); return n;
  }
  function link(p, b, l) {
    const [f, t, w] = Array.isArray(l) ? l : [l && l.from, l && l.to, l && l.label];
    if (f == null || t == null) return false;
    const pick = x => Number.isInteger(x) || (/^\d+$/.test(x) && !findStep(b, x)) ? b.nodes[x - 1] : findStep(b, x) || step(p, b, x);
    const from = pick(f), to = pick(t); if (!from || !to) return false;
    const e = b.edges.find(e => e.from === from.id && e.to === to.id);
    if (e) { if (w != null && e.label !== label(w)) { e.label = label(w); return true; } return false; }
    b.edges.push({ id: nid(p, 'e'), from: from.id, to: to.id, label: label(w) }); return true;
  }
  /* "B" should find the step "B reviews". */
  function findStep(b, name) {
    const q = norm(name); if (!q) return null;
    return b.nodes.find(n => norm(n.label) === q)
      || b.nodes.find(n => norm(n.label).split(' ')[0] === q)
      || (q.length > 2 && b.nodes.find(n => (' ' + norm(n.label) + ' ').includes(' ' + q + ' '))) || null;
  }

  /* ---- update ---- */
  function update(p, b, c) {
    const items = c.items == null ? [] : Array.isArray(c.items) ? c.items : [c.items];
    if (b.type === 'heading' || b.type === 'para') { const t = prose(c.to || c.text, b.type === 'para' ? 1500 : 160), lv = +c.level; let ch = false; if (t && t !== b.text) { b.text = t; ch = true; } if (b.type === 'heading' && lv >= 1 && lv <= 3 && lv !== b.level) { b.level = lv; ch = true; } return ch; }
    if (b.type === 'list' && c.do === 'title') { const t = label(c.to || c.text); if (t === b.title) return false; b.title = t; return true; }
    if (b.type === 'notes' || b.type === 'list') {
      const at = c.item === 'last' ? b.items.length - 1 : Number.isInteger(c.index) ? c.index - 1 : c.item || c.from ? b.items.findIndex(i => same(i.text, c.item || c.from) || norm(i.text).includes(norm(c.item || c.from))) : -1;
      if (c.do === 'add' || c.do === 'fill') { const n = points(p, c, b.items); if (!n.length || b.items.length >= 40) return false; b.items.push(...n); return true; }
      if (c.do === 'remove') { if (at < 0 || !b.items[at]) return false; b.items.splice(at, 1); return true; }
      const t = prose(c.to || c.text, 400); if (at < 0 || !b.items[at] || !t || b.items[at].text === t) return false; b.items[at].text = t; return true;
    }
    if (b.type === 'text') {
      const t = label(c.text || c.to); if (!t || t === b.text) return false; b.text = t; return true;
    }
    if (c.do === 'title') { const t = label(c.to || c.text); if (!t) return false; if (b.type === 'web') { if (b.root.label === t) return false; b.root.label = t; } else { if (b.title === t) return false; b.title = t; } return true; }

    if (b.type === 'web') {
      if (c.do === 'fill') {
        const at = c.under ? resolve(b, c.under) : null;
        const empties = []; walk(at ? at.n : b.root, (n, par) => { if (n.label == null && par) empties.push(n); });
        let n = 0;
        if (Number.isInteger(c.index)) { const e = (at ? at.n : emptyParent(b)).children[c.index - 1]; if (!e || !items.length) return false; e.label = label(items[0]); return true; }
        const home = at ? at.n : emptyParent(b);
        items.forEach(x => { const l = label(x); if (!l || findNode(b, l)) return; const e = empties.shift(); if (e) e.label = l; else home.children.push(mkNode(p, l)); n++; });
        return n > 0;
      }
      if (c.do === 'add') {
        const at = c.under ? resolve(b, c.under) : { n: b.root, depth: 0 };
        if (!at || at.depth >= MAX_DEPTH) return false;
        let n = 0;
        items.forEach(x => {
          const l = label(x && typeof x === 'object' ? x.label : x);
          if (l && at.n.children.some(k => same(k.label, l))) return;
          const e = l && at.n.children.find(k => k.label == null);
          if (e) e.label = l; else at.n.children.push(mkNode(p, x, at.depth + 1));
          n++;
        });
        return n > 0;
      }
      if (c.do === 'detail') { const h = resolve(b, c.item), t = label(c.text || c.to); if (!h || !h.parent || !t || h.n.note === t) return false; h.n.note = t; return true; }
      if (c.do === 'rename') { const h = resolve(b, c.from); const l = label(c.to); if (!h || !l || h.n.label === l) return false; h.n.label = l; return true; }
      if (c.do === 'remove') { const h = resolve(b, c.item); if (!h || !h.parent) return false; h.parent.children = h.parent.children.filter(k => k !== h.n); return true; }
      if (c.do === 'move') {
        const h = resolve(b, c.item), t = resolve(b, c.under);
        if (!h || !t || !h.parent || h.parent === t.n) return false;
        let inside = false; walk(h.n, n => { if (n === t.n) inside = true; });
        if (inside || t.depth + 1 + height(h.n) > MAX_DEPTH) return false;
        h.parent.children = h.parent.children.filter(k => k !== h.n);
        const e = t.n.children.findIndex(k => k.label == null);
        if (e >= 0) t.n.children.splice(e, 1, h.n); else t.n.children.push(h.n);
        return true;
      }
      return false;
    }

    if (b.type === 'cards') {
      const find = n => b.items.find(i => same(i.label, n));
      if (c.do === 'fill' || c.do === 'add') {
        if (Number.isInteger(c.index)) { const e = b.items[c.index - 1]; if (!e || !items.length) return false; e.label = label(items[0]); return true; }
        let n = 0;
        items.forEach(x => { const l = label(x && typeof x === 'object' ? x.label : x); if (l && find(l)) return; const e = l && b.items.find(i => i.label == null); if (e) e.label = l; else b.items.push({ id: nid(p, 'i'), label: l, detail: label(x && x.detail) }); n++; });
        return n > 0;
      }
      if (c.do === 'detail') { const i = find(c.item), t = label(c.text || c.to); if (!i || !t || i.detail === t) return false; i.detail = t; return true; }
      if (c.do === 'rename') { const i = find(c.from), l = label(c.to); if (!i || !l || i.label === l) return false; i.label = l; return true; }
      if (c.do === 'remove') { const i = find(c.item); if (!i) return false; b.items = b.items.filter(k => k !== i); return true; }
      return false;
    }

    if (b.type === 'table' || b.type === 'chart') {
      if (c.do === 'axis') { let ch = false; ['x', 'y'].forEach(k => { const t = label(c[k]); if (t && t !== b[k]) { b[k] = t; ch = true; } }); return ch; }
      if (c.do === 'set') {
        const v = cell(c.value); if (v == null || c.row == null) return false;
        let k = c.column == null ? (b.columns.length === 1 ? 0 : -1) : colIndex(b, c.column);
        if (k < 0) { if (c.column == null || b.columns.length >= 8) return false; b.columns.push({ id: nid(p, 'c'), label: label(c.column) }); b.rows.forEach(r => r.cells.push(null)); k = b.columns.length - 1; }
        let r = rowOf(b, c.row);
        if (!r) { r = { id: nid(p, 'r'), label: label(c.row), cells: b.columns.map(() => null) }; const e = b.rows.find(r => r.label == null); if (e) { e.label = r.label; r = e; } else b.rows.push(r); }
        if (r.cells[k] === v) return false;
        r.cells[k] = v; return true;
      }
      if (c.do === 'add' || c.do === 'fill') { let n = 0; items.forEach(x => { const l = label(x); if (!l || rowOf(b, l)) return; const e = b.rows.find(r => r.label == null); if (e) e.label = l; else b.rows.push({ id: nid(p, 'r'), label: l, cells: b.columns.map(() => null) }); n++; }); return n > 0; }
      if (c.do === 'add_column') { let n = 0; items.forEach(x => { const l = label(x); if (!l || colIndex(b, l) >= 0 || b.columns.length >= 8) return; b.columns.push({ id: nid(p, 'c'), label: l }); b.rows.forEach(r => r.cells.push(null)); n++; }); return n > 0; }
      if (c.do === 'rename') { const l = label(c.to), r = rowOf(b, c.from), k = colIndex(b, c.from); const t = r || b.columns[k]; if (!l || !t || t.label === l) return false; t.label = l; return true; }
      if (c.do === 'remove') {
        const r = rowOf(b, c.item), k = colIndex(b, c.item);
        if (r) { b.rows = b.rows.filter(x => x !== r); return true; }
        if (k >= 0) { b.columns.splice(k, 1); b.rows.forEach(x => x.cells.splice(k, 1)); if (b.measure >= b.columns.length) b.measure = 0; return true; }
      }
      return false;
    }

    if (b.type === 'flow') {
      if (c.do === 'add' || c.do === 'link') {
        const before = JSON.stringify(b);
        const steps = (c.steps || items).map(s => step(p, b, s)).filter(Boolean);
        if (Array.isArray(c.links)) c.links.forEach(l => link(p, b, l));
        else if (c.from != null && c.to != null) link(p, b, { from: c.from, to: c.to, label: c.label });
        else if (steps.length) { let prev = c.after ? findStep(b, c.after) : lastStep(b, steps); steps.forEach(s => { if (prev && prev !== s) link(p, b, { from: prev.label, to: s.label }); prev = s; }); }
        return JSON.stringify(b) !== before;
      }
      if (c.do === 'rename') { const s = findStep(b, c.from), l = label(c.to); if (!s || !l || s.label === l) return false; s.label = l; return true; }
      if (c.do === 'unlink') { const f = findStep(b, c.from), t = findStep(b, c.to); const n = b.edges.length; if (!f || !t) return false; b.edges = b.edges.filter(e => !(e.from === f.id && e.to === t.id)); return b.edges.length < n; }
      if (c.do === 'remove') {
        const s = findStep(b, c.item); if (!s) return false;
        const ins = b.edges.filter(e => e.to === s.id && e.from !== s.id), outs = b.edges.filter(e => e.from === s.id && e.to !== s.id);
        b.nodes = b.nodes.filter(n => n !== s); b.edges = b.edges.filter(e => e.from !== s.id && e.to !== s.id);
        if (ins.length === 1 && outs.length === 1 && ins[0].from !== outs[0].to) b.edges.push({ id: nid(p, 'e'), from: ins[0].from, to: outs[0].to, label: ins[0].label });
        return true;
      }
    }
    return false;
  }
  function emptyParent(b) { let hit = b.root; walk(b.root, n => { if (hit === b.root && n.children.some(c => c.label == null)) hit = n; }); return hit; }
  function lastStep(b, exclude) { const pool = b.nodes.filter(n => !exclude.includes(n)); return pool[pool.length - 1] || null; }

  /* ---- convert: keep every word that was spoken ---- */
  const strip = b => { const { id, was, ...d } = b; return JSON.stringify(d); };
  function convert(p, b, c) {
    let to = c.to === 'flowchart' ? 'flow' : c.to, kind = c.kind === 'line' ? 'line' : c.kind === 'bar' ? 'bar' : null;
    if (!TYPES.includes(to)) return false;
    if (to === b.type) {
      if (to === 'list' && c.ordered != null && !!c.ordered !== b.ordered) { b.ordered = !!c.ordered; return true; }
      if (to === 'chart') { const k = c.column ? colIndex(b, c.column) : -1; let ch = false; if (k >= 0 && k !== b.measure) { b.measure = k; ch = true; } if (kind && kind !== b.kind) { b.kind = kind; ch = true; } return ch; }
      return false;
    }
    const orig = clone(b); delete orig.was;
    const swap = d => { Object.keys(b).forEach(k => k !== 'id' && delete b[k]); Object.assign(b, d); };

    if ((b.type === 'table' && to === 'chart') || (b.type === 'chart' && to === 'table')) {
      if (to === 'chart') {
        if (!b.columns.length) return false;
        let k = c.column ? colIndex(b, c.column) : -1;
        if (k < 0) k = b.columns.findIndex((_, i) => b.rows.some(r => C.num(r.cells[i]) != null));
        if (k < 0 || !b.rows.some(r => C.num(r.cells[k]) != null)) return false;
        b.type = 'chart'; b.measure = k; b.kind = kind || 'bar';
      } else { b.type = 'table'; delete b.kind; delete b.measure; }
      return true;
    }
    /* Going straight back restores the original exactly. */
    if (b.was && b.was.data.type === to && b.was.sig === strip(b)) { swap(b.was.data); return true; }

    const tree = toTree(b);
    let d = null;
    if (to === 'list') d = { type: 'list', ordered: !!c.ordered, title: b.type === 'notes' ? null : tree.label, items: tree.children.filter(k => k.label).map(k => ({ id: nid(p, 'p'), text: outline(k) })) };
    if (to === 'para') d = { type: 'para', text: outline(tree) };
    if (to === 'heading') return false;
    if (to === 'text') d = { type: 'text', text: outline(tree) };
    if (to === 'web') d = { type: 'web', noun: null, root: number(p, tree) };
    if (to === 'cards') d = { type: 'cards', title: tree.label, noun: null, items: tree.children.map(k => ({ id: nid(p, 'i'), label: k.label, detail: k.children.length ? k.children.map(outline).join(', ') : null })) };
    if (to === 'table' || to === 'chart') {
      if (to === 'chart') return false;
      const deep = tree.children.some(k => k.children.length);
      const noun = b.noun ? cap(b.noun) : null;
      d = { type: 'table', title: tree.label, columns: deep ? [{ id: nid(p, 'c'), label: null }] : [], rows: tree.children.map(k => ({ id: nid(p, 'r'), label: k.label, cells: deep ? [k.children.length ? k.children.map(outline).join(', ') : null] : [] })) };
      if (noun) d.head = noun;
    }
    if (to === 'flow') {
      const nodes = tree.children.filter(k => k.label).map(k => ({ id: nid(p, 's'), label: k.label }));
      if (!nodes.length) return false;
      d = { type: 'flow', title: tree.label, nodes, edges: nodes.slice(1).map((n, i) => ({ id: nid(p, 'e'), from: nodes[i].id, to: n.id, label: null })) };
    }
    if (!d) return false;
    swap(d); b.was = { data: orig, sig: strip(b) }; delete b.was.data.id;
    return true;
  }
  const outline = n => (n.label || 'Unnamed') + (n.children.length ? ': ' + n.children.map(outline).join(', ') : '');
  const number = (p, t) => ({ id: nid(p, 'n'), label: t.label, children: t.children.map(k => number(p, k)) });
  function toTree(b) {
    const leaf = l => ({ label: l, children: [] });
    if (b.type === 'web') { const f = n => ({ label: n.label, children: [...(n.note ? [leaf(n.note)] : []), ...n.children.map(f)] }); return f(b.root); }
    if (b.type === 'list') return { label: b.title || null, children: b.items.map(i => leaf(i.text)) };
    if (b.type === 'text' || b.type === 'para' || b.type === 'heading') return { label: null, children: [leaf(b.text)] };
    if (b.type === 'notes') return { label: 'Key points', children: b.items.map(i => leaf(i.text)) };
    if (b.type === 'cards') return { label: b.title, children: b.items.map(i => ({ label: i.label, children: i.detail ? [leaf(i.detail)] : [] })) };
    if (b.type === 'flow') return { label: b.title || null, children: b.nodes.map(n => leaf(n.label)) };
    return { label: b.title, children: b.rows.map(r => ({ label: r.label, children: r.cells.map((v, k) => v == null ? null : leaf(b.columns[k].label ? b.columns[k].label + ': ' + v : v)).filter(Boolean) })) };
  }

  /* ---- numbers ---- */
  C.num = v => {
    if (v == null) return null;
    const m = String(v).replace(/,/g, '').match(/-?\d+(\.\d+)?/); if (!m) return null;
    let n = parseFloat(m[0]); const s = String(v).toLowerCase();
    if (/\d\s*(k|thousand)\b/.test(s)) n *= 1e3; else if (/\b(lakhs?|lacs?)\b/.test(s)) n *= 1e5; else if (/\d\s*(m|mn)\b|million/.test(s)) n *= 1e6; else if (/\b(cr|crores?)\b/.test(s)) n *= 1e7; else if (/\d\s*bn?\b|billion/.test(s)) n *= 1e9;
    return n;
  };

  /* ---- faithfulness: nothing reaches the page that was not spoken ---- */
  const SMALL = new Set('a an the of to in on for and or is are be with by from at it then if no not yes vs per as'.split(' '));
  const toks = s => norm(s).split(' ').filter(Boolean).map(w => w in WORDNUM ? String(WORDNUM[w]) : w.replace(/'s$/, ''));
  function heardSet(text, page) { const s = new Set(toks(text)); if (page) page.blocks.forEach(b => JSON.stringify(b, (k, v) => { if (k === 'id' || k === 'type' || k === 'was' || k === 'from' || k === 'to') return undefined; if (typeof v === 'string') toks(v).forEach(t => s.add(t)); return v; })); return s; }
  function spoken(text, set) {
    if (text == null) return true;
    const list = [...set];
    return toks(text).every(w => {
      if (set.has(w) || SMALL.has(w)) return true;
      if (/\d/.test(w)) { const n = w.replace(/%$/, ''); return set.has(n) || set.has(n + '%') || comboNumber(n, set); }
      if (w.length < 4) return list.some(h => h === w + 's' || h + 's' === w);
      const root = w.slice(0, Math.max(4, w.length - 3));
      return list.some(h => h.length >= 4 && (h.startsWith(root) || (h.length >= 4 && w.startsWith(h.slice(0, Math.max(4, h.length - 3))))) && Math.abs(h.length - w.length) <= 4);
    });
  }
  /* "twenty five" is heard as 20 and 5. */
  const comboNumber = (n, set) => { const x = +n; if (!Number.isInteger(x) || x < 21 || x > 999) return false; const t = Math.floor(x % 100 / 10) * 10, o = x % 10, h = Math.floor(x / 100); return (!h || (set.has(String(h)) && set.has('100'))) && (!t || set.has(String(t))) && (!o || set.has(String(o))); };
  const check = (v, set) => spoken(v, set) ? v : null;
  function ground(c, set, loose) {
    c = clone(c); let bad = false;
    /* Written instructions describe a flow in full sentences, so a step may add a small word of its own, never a number. */
    const near = v => { if (spoken(v, set)) return v; if (!loose || v == null) return null; const w = toks(v).filter(x => !SMALL.has(x)); return w.filter(x => /\d/.test(x)).every(x => spoken(x, set)) && w.filter(x => spoken(x, set)).length * 2 >= w.length ? v : null; };
    const tree = x => x == null ? null : typeof x === 'object' ? { label: check(x.label, set), detail: check(x.detail, set), children: (x.children || []).map(tree) } : check(x, set);
    if (c.op === 'add_block' || c.op === 'replace_block') {
      if (DOC.includes(c.type)) { if (c.title) c.title = check(c.title, set); if (c.type === 'list') { c.items = (c.items || []).map(x => x && typeof x === 'object' ? x.text || x.label : x).filter(x => x && spoken(x, set)); return c.items.length ? c : null; } return c.text && spoken(c.text, set) ? c : null; }
      ['head', 'x', 'y'].forEach(k => { if (c[k]) c[k] = check(c[k], set); });
      if (c.type === 'text' && !spoken(c.text, set)) return null;
      if (c.type === 'notes') { c.items = (c.items || [c.text]).filter(x => x && typeof x === 'string' && spoken(x, set)); return c.items.length ? c : null; }
      if (c.root !== undefined) c.root = tree(c.root);
      if (c.children) c.children = c.children.map(tree);
      if (c.title) c.title = check(c.title, set);
      if (c.items) c.items = c.items.map(i => i && typeof i === 'object' ? { label: check(i.label, set), detail: check(i.detail, set) } : check(i, set));
      if (c.columns) c.columns = c.columns.map(x => check(x, set));
      if (c.rows) c.rows = c.rows.map(r => { const a = Array.isArray(r) ? r : [r.label, ...(r.cells || r.values || [])]; return a.map(x => check(x, set)); });
      if (c.steps) { const n = c.steps.length; c.steps = c.steps.map(s => near(s && typeof s === 'object' ? s.label : s)); if (c.steps.some(s => s == null)) { if (Array.isArray(c.links)) c.links = relink(c.steps, c.links); c.steps = c.steps.filter(Boolean); } if (n && !c.steps.length) return null; }
      if (c.links) c.links = links(c.links);
      return c;
    }
    /* A step that was not said is left out. The steps around it stay linked. */
    function relink(steps, ls) {
      const at = x => Number.isInteger(x) ? x : /^\d+$/.test(x) ? +x : x; let l = ls.map(x => Array.isArray(x) ? { from: x[0], to: x[1], label: x[2] } : { ...x }).map(x => ({ ...x, from: at(x.from), to: at(x.to) }));
      steps.forEach((s, i) => { if (s != null) return; const n = i + 1, ins = l.filter(x => x.to === n && x.from !== n), outs = l.filter(x => x.from === n && x.to !== n); l = l.filter(x => x.from !== n && x.to !== n); ins.forEach(a => outs.forEach(b => l.push({ from: a.from, to: b.to, label: a.label || b.label }))); });
      const now = steps.map((s, i) => s == null ? null : steps.slice(0, i + 1).filter(x => x != null).length); return l.map(x => ({ ...x, from: Number.isInteger(x.from) ? now[x.from - 1] : x.from, to: Number.isInteger(x.to) ? now[x.to - 1] : x.to }));
    }
    function links(ls) { return ls.map(l => Array.isArray(l) ? { from: l[0], to: l[1], label: l[2] } : l).filter(l => l && [l.from, l.to].every(x => Number.isInteger(x) || (x != null && near(x)))).map(l => ({ ...l, label: near(l.label) })); }
    if (c.op === 'update_block') {
      ['to', 'text', 'value', 'row', 'column', 'x', 'y'].forEach(k => { if (c[k] != null && !spoken(c[k], set)) bad = true; });
      if (bad) return null;
      if (c.items) { c.items = (Array.isArray(c.items) ? c.items : [c.items]).map(x => tree(x)); if (c.do !== 'add' || c.items.length) c.items = c.items.filter((x, i, a) => x !== null || a.every(y => y === null)); }
      if (c.steps) c.steps = c.steps.filter(s => near(s && s.label || s));
      if (c.links) c.links = links(c.links);
      if (c.label) c.label = check(c.label, set);
    }
    return c;
  }

  /* ---- apply one group of commands as one undo step ---- */
  function apply(page, cmds, opts = {}) {
    let p = clone(page); const done = [], set = opts.heard ? heardSet(opts.heard, page) : null;
    for (let c of cmds || []) {
      if (!c || typeof c !== 'object' || c.op === 'no_change' || c.op === 'undo') continue;
      if (set) { c = ground(c, set, opts.written); if (!c) continue; }
      const safe = clone(p); let ok = false, id = null, point = false;
      if (c.op === 'add_block' && (c.type === 'text' || c.type === 'notes')) { const n = p.blocks.find(b => b.type === 'notes'); c = n ? { op: 'update_block', id: n.id, do: 'add', items: c.items || [c.text] } : { op: 'add_block', type: 'notes', items: c.items || [c.text] }; }
      try {
        if (c.op === 'add_block' && TYPES.includes(c.type === 'flowchart' ? 'flow' : c.type) && p.blocks.length < 80) {
          const h1 = c.type === 'heading' && +c.level === 1 && p.blocks.find(x => x.type === 'heading' && x.level === 1), dup = c.type === 'heading' && !h1 && headingAt(p, c.text) >= 0;
          let b = h1 || dup ? null : build(p, { ...c, type: c.type === 'flowchart' ? 'flow' : c.type });
          if (h1) { ok = update(p, h1, { text: c.text }); id = h1.id; }
          /* The same text or drawing twice is one block, moved to where it was asked for. */
          const twin = b && b.type !== 'heading' && b.type !== 'web' && p.blocks.find(x => x.type === b.type && content(x) === content(b)); if (twin) { ok = (c.before != null || c.after != null || c.section != null) && place(p, twin, c); id = twin.id; b = null; }
          if (b) { p.blocks.push(b); place(p, b, c); ok = true; id = b.id; }
        } else if (c.op === 'replace_block') {
          const i = p.blocks.findIndex(x => x.id === c.id), b = i >= 0 && build(p, { ...c, type: c.type === 'flowchart' ? 'flow' : c.type || p.blocks[i].type }); if (b) { b.id = c.id; p.blocks[i] = b; ok = true; id = b.id; }
        } else if (c.op === 'move_block') { const b = p.blocks.find(x => x.id === c.id); if (b && (c.before != null || c.after != null || c.section != null)) { ok = move(p, b, c); id = b.id; }
        } else if (c.op === 'replace_text') { if (!set || spoken(c.to, set)) { ok = replaceText(p, c.from, c.to); id = p.focus; }
        } else if (c.op === 'update_block') {
          let b = getBlock(p, c.id); const ref = c.under || c.item || (c.do === 'rename' && c.from), has = x => x.type === 'web' ? !!resolve(x, ref) : names(x).some(n => same(n, ref)) || (x.columns || []).some(k => same(k.label, ref));
          /* The item may sit in another block than the one named. */
          if (ref && b && b.type !== 'flow' && !(has(b) && !(c.under && b.type !== 'web'))) b = [...p.blocks].reverse().find(x => (x.type === 'web' || (!c.under && x.type === 'cards')) && has(x)) || b;
          /* Parts of something not drawn yet start a web of their own. */
          if (c.do === 'add' && c.under && (!b || b.type !== 'web' || !resolve(b, c.under)) && c.items && c.items.length && (!set || spoken(c.under, set))) { const n = build(p, { type: 'web', root: c.under, children: c.items }); if (n) { p.blocks.push(n); ok = true; id = n.id; b = null; } }
          if (b) { ok = update(p, b, c); id = b.id; } }
        else if (c.op === 'convert_block') { const b = getBlock(p, c.id); if (b) { ok = convert(p, b, c); id = b.id; } }
        else if (c.op === 'delete_block') { const b = getBlock(p, c.id); if (b) { p.blocks = p.blocks.filter(x => x !== b); ok = true; const l = p.blocks[p.blocks.length - 1]; id = l ? l.id : null; } }
      } catch (e) { ok = false; }
      /* A key point leaves the drawing being discussed in focus, so "make that a table" still means the drawing. */
      if (ok) { const n = p.blocks.find(b => b.id === id); point = !!n && n.type === 'notes' && c.op !== 'delete_block'; p.point = point && c.do !== 'remove' ? n.items[n.items.length - 1].id : null; if (!(point || (n && n.type === 'heading')) || !p.blocks.some(b => b.id === p.focus)) p.focus = id; if (!point) p.at = id; if (n && !n.items?.length && (point || n.type === 'list')) p.blocks = p.blocks.filter(b => b !== n); done.push(c); } else p = safe;
    }
    return { page: done.length ? p : page, done };
  }

  /* A page with a history. */
  C.Store = function (saved) {
    let page = saved && Array.isArray(saved.blocks) ? saved : newPage(), past = [], future = [];
    const s = {
      get page() { return page; }, get canUndo() { return past.length > 0; }, get canRedo() { return future.length > 0; },
      get last() { return past[past.length - 1] || null; },
      run(cmds, opts = {}) {
        const r = apply(page, cmds, opts);
        if (r.done.length) { const top = past[past.length - 1]; if (opts.tag && top && top.tag === opts.tag) top.at = opts.at || 0; else past.push({ page, tag: opts.tag || null, at: opts.at || 0 }); if (past.length > 200) past.shift(); page = r.page; future = []; }
        return r.done;
      },
      /* An edit made by hand is one undo step too. */
      hand(fn) { const p = clone(page); if (!fn(p)) return false; past.push({ page, tag: null, at: 0 }); page = p; future = []; return true; },
      undo() { const h = past.pop(); if (!h) return false; future.push(page); page = h.page; return true; },
      redo() { const n = future.pop(); if (!n) return false; past.push({ page, tag: null, at: 0 }); page = n; return true; },
      /* Take back everything the phrase `tag` drew, if it is still the latest change. */
      rewind(tag) { let hit = false; while (past.length && past[past.length - 1].tag === tag) { page = past.pop().page; hit = true; } return hit; },
      /* A new page has a history of its own, so undo never brings an earlier page onto a shared screen. */
      clear() { past = []; future = []; if (!page.blocks.length) return false; page = { ...newPage(), seq: page.seq }; return true; },
      open(p) { page = p; past = []; future = []; }
    };
    return s;
  };

  Object.assign(C, { DOC, lint, newPage, apply, norm, same, cap, label, clone, walk, names, allNames, findNode, resolve, findStep, getBlock, colIndex, rowOf, spoken, heardSet, ground, WORDNUM, TYPES });
})(globalThis);
