{
  const C = globalThis.Clack, $ = id => document.getElementById(id), KEY = 'clack.page.v1', LAST = 'clack.last.v1';
  const keep = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window */ } } };
  const store = C.Store(keep.get(KEY)), logs = [];
  let state = 'off', sample = null, warmed = false, soundOn = false, editing = null, noteT;

  /* ---- drawing ---- */
  const svg = () => { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); v.setAttribute('class', 'draw'); return v; };
  const secs = new Map();
  function render(quiet) {
    const p = store.page, box = $('blocks'); let prev = null, painted = false;
    for (const b of C.shown(p)) {
      if (b.type === 'notes') continue;
      const doc = C.DOC.includes(b.type), tag = b.type === 'heading' ? 'h' + b.level : b.type === 'para' ? 'p' : b.type === 'list' ? (b.ordered ? 'ol' : 'ul') : 'svg';
      let s = secs.get(b.id); if (!s) { s = document.createElement('section'); s.id = 'block-' + b.id; secs.set(b.id, s); }
      if (s._tag !== tag) { const v = doc ? document.createElement(tag) : svg(); if (!doc) v.setAttribute('role', 'img'); s.replaceChildren(v); s._tag = tag; s._key = null; s.className = 'is-' + b.type; }
      if (prev ? prev.nextSibling !== s : box.firstChild !== s) box.insertBefore(s, prev ? prev.nextSibling : box.firstChild); prev = s;
      const key = JSON.stringify(b); if (s._key !== key) { const old = s._key; s._key = key; if (doc) write(s, b, quiet, old); else { s.className = 'is-' + b.type; C.paint(s.querySelector('svg'), C.layout(b), quiet); s.querySelector('svg').setAttribute('aria-label', C.describe(b)); } painted = true; }
      s.classList.toggle('now', b.id === p.focus);
    }
    for (const [id, s] of secs) if (!p.blocks.some(b => b.id === id && b.type !== 'notes')) { s.remove(); secs.delete(id); }
    $('blocks').classList.toggle('doc', p.blocks.some(b => b.type === 'heading'));
    $('page').classList.toggle('has', p.blocks.length > 0); $('points').hidden = !p.blocks.length; painted = points(p.blocks.find(b => b.type === 'notes'), quiet) || painted;
    $('undo').disabled = !store.canUndo; $('redo').disabled = !store.canRedo; $('pdf').disabled = $('new').disabled = !p.blocks.length;
    keep.set(KEY, p); if (painted && !quiet) { clack(); show(p.at && secs.has(p.at) ? p.at : p.focus); }
  }
  /* Titles, paragraphs and lists are real text on the page, not drawings. */
  function write(s, b, quiet, old) {
    const v = s.lastElementChild; let t = s.querySelector('.lt');
    if (b.type !== 'list') { v.textContent = b.text; v.dataset.at = 'words'; v.dataset.id = b.id; if (!quiet) { v.classList.remove('fresh'); void v.offsetWidth; v.classList.add('fresh'); } return; }
    if (b.title && !t) { t = document.createElement('b'); t.className = 'lt'; s.prepend(t); } if (t) { if (b.title) t.textContent = b.title; else t.remove(); }
    v.replaceChildren(...b.items.map(i => { const li = document.createElement('li'); li.textContent = i.text; li.dataset.at = 'point'; li.dataset.id = i.id; if (!quiet && !(old || '').includes(JSON.stringify(i))) li.className = 'fresh'; return li; }));
  }
  let had = '';
  function points(n, quiet) {
    const key = JSON.stringify(n || null); if (key === had) return false; const before = had; had = key; $('none').hidden = !!n;
    $('list').replaceChildren(...(n ? n.items : []).map(i => { const li = document.createElement('li'); li.textContent = i.text; li.dataset.id = i.id; li.dataset.block = n.id; if (!quiet && !before.includes(JSON.stringify(i))) li.className = 'fresh'; return li; }));
    const li = $('list').querySelector('.fresh'); if (li) li.scrollIntoView({ block: 'nearest' }); return true;
  }
  /* Scroll only when the block being discussed is not fully in view. */
  function show(id) {
    const s = secs.get(id), m = $('main'); if (!s) return; const a = s.getBoundingClientRect(), v = m.getBoundingClientRect();
    if (a.top >= v.top + 8 && a.bottom <= v.bottom - 90) return;
    const top = a.height > v.height - 120 ? a.bottom - v.bottom + 100 : a.top - v.top - Math.max(30, (v.height - a.height) / 3);
    m.scrollBy({ top, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  }
  let ac; function clack() {
    if (!soundOn) return; ac = ac || new AudioContext(); const n = ac.createBuffer(1, 1400, ac.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / 160);
    [0, .07, .15].forEach(t => { const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = n; f.type = 'bandpass'; f.frequency.value = 1700 + Math.random() * 500; g.gain.value = .25; s.connect(f).connect(g).connect(ac.destination); s.start(ac.currentTime + t); });
  }

  /* ---- messages ---- */
  function note(t, ms) { clearTimeout(noteT); $('note').hidden = !t; $('note').textContent = t || ''; if (t && ms) noteT = setTimeout(() => note(''), ms); }
  function log(e) {
    logs.push(e); if (logs.length > 400) logs.shift(); const tr = document.createElement('tr');
    [e.said, { rules: 'Clack', claude: 'Claude', ignored: 'Ignored', skipped: 'Skipped' }[e.by] || e.by, e.ms == null ? '' : (e.ms / 1000).toFixed(1) + ' s', e.did].forEach(t => { const d = document.createElement('td'); d.textContent = t; tr.append(d); });
    $('rows').prepend(tr); while ($('rows').children.length > 100) $('rows').lastChild.remove(); if (!testing) sums();
  }
  const mid = a => { a = [...a].sort((x, y) => x - y); return a.length ? a[Math.floor((a.length - 1) / 2)] / 1000 : null; };
  function sums() { const f = by => { const l = logs.filter(x => x.by === by && x.ms != null && x.did !== 'no change'); return l.length ? `${by === 'rules' ? 'Clear phrases' : 'Through Claude'}: typically ${mid(l.map(x => x.ms)).toFixed(1)} s, slowest ${(Math.max(...l.map(x => x.ms)) / 1000).toFixed(1)} s, ${l.length} drawn.` : ''; }; $('sum').textContent = [f('rules'), f('claude')].filter(Boolean).join(' '); }

  const session = C.Session({ store, onChange: () => { closeEdit(false); render(); }, onLog: log, onAI: s => { busy(s === 'busy'); if (s === 'limited') note('Claude is at its limit. Clear phrases still draw.', 12000); if (s === 'off') note('Claude is off. Clear phrases still draw.', 12000); if (s === 'error') note('Claude did not answer. The page is unchanged.', 5000); } });

  /* ---- Claude ---- */
  const ask = (tier = 'quick') => (prompt, { tier: t, ...o }) => sample(prompt, { ...o, modelTier: t || tier, cache: false });
  const claudeReady = (async () => { try { sample = globalThis.claude && claude.use ? await claude.use('sample') : null; } catch (e) { sample = null; } if (sample) session.setAsk(ask()); return sample; })();
  /* Asks for permission before the call needs it, not in the middle of a sentence. */
  async function warm() { if (warmed) return; warmed = true; if (!await claudeReady) return; try { await sample('Reply with only: ok', { modelTier: 'quick', cache: false }); } catch (e) { if (e.code === 'not_granted') note('Claude is off. Clear phrases still draw.', 12000); } }

  /* ---- the words being heard, and whether Claude is drawing ---- */
  let heardT; function words(t, done) { clearTimeout(heardT); $('words').textContent = t.length > 110 ? '…' + t.slice(-110).replace(/^\S*\s/, '') : t; if (done) heardT = setTimeout(() => { $('words').textContent = ''; }, 2500); }
  const busy = on => $('hear').classList.toggle('busy', on);

  /* ---- listening ---- */
  const WHY = { hidden: 'Stopped: the window was hidden', time_limit: 'Stopped after 60 minutes', not_granted: 'Microphone is blocked', dismissed: 'Not started', no_mic: 'No microphone found', rate_limited: 'Speech is busy, try again', upstream_error: 'Speech stopped', unavailable: 'Speech is not available here', unsupported: 'Use Chrome to talk', switched: 'Press Space again to use the browser’s speech' };
  let pausing = false, hearT;
  const speech = C.Speech({
    onPartial: t => { pulse(); words(t); session.hear(t); }, onFinal: t => { pulse(); words(t, true); session.settle(t); },
    onState: (s, why) => { state = s; const l = $('light'), was = pausing; if (s === 'off') pausing = false; l.classList.toggle('on', s === 'on'); $('state').textContent = s === 'on' ? 'Listening' : s === 'starting' ? 'Starting' : was || why === 'stopped' || why === 'viewer_stopped' ? 'Paused' : 'Start listening'; if (s === 'on') { note(''); warm(); } if (s === 'off' && WHY[why] && !was) note(WHY[why]); }
  });
  speech.ready.then(() => { $('mic').textContent = speech.source ? `Listens with ${speech.source}.` : 'No speech service here, so type instead.'; });
  const pulse = () => { $('light').classList.add('hear'); clearTimeout(hearT); hearT = setTimeout(() => $('light').classList.remove('hear'), 500); };
  /* The start page gives way to a blank canvas. The page from last time stays on the start page. */
  const home = () => document.body.classList.contains('home');
  const last = () => store.page.blocks.length ? store.page : keep.get(LAST);
  function blankPage(told) { session.reset(); const old = store.page; if (!store.clear()) return false; keep.set(LAST, old); note(told, 6000); return true; }
  function enter(blank) { if (!home()) return; stopScene(); document.body.classList.remove('home'); if (blank) blankPage(''); else if (!store.page.blocks.length && last()) store.open(last()); render(true); $('main').focus(); }
  function leave() { if (state !== 'off') { pausing = true; speech.stop(); } closeEdit(true); if (!$('log').hidden) panel(); $('last').hidden = !last(); document.body.classList.add('home'); }
  $('home').onclick = leave; $('last').onclick = () => enter(false);
  document.querySelectorAll('.go').forEach(b => { b.onclick = toggle; });
  function toggle() { if (state === 'on' || state === 'starting') { pausing = true; speech.stop(); return; } if (!keep.get('clack.told')) { $('ready').showModal(); return; } listen(); }
  function listen() { const p = speech.start(); enter(true); return p; }
  $('begin').onclick = () => { keep.set('clack.told', true); $('ready').close(); listen(); };
  $('light').onclick = () => { $('light').blur(); toggle(); };

  /* ---- buttons and keys ---- */
  const undo = () => session.undo(), redo = () => { if (store.redo()) render(); };
  $('undo').onclick = undo; $('redo').onclick = redo;
  $('new').onclick = () => { if (blankPage('New page. To get the last one back, click the Clack logo.')) render(true); };
  $('sound').onclick = () => { soundOn = !soundOn; $('sound').setAttribute('aria-pressed', soundOn); clack(); };
  const panel = () => { const l = $('log'); l.hidden = !l.hidden; $('panel').setAttribute('aria-expanded', !l.hidden); if (!l.hidden) $('line').focus(); };
  $('panel').onclick = $('shut').onclick = panel;
  addEventListener('keydown', e => {
    if (e.target.matches('input,textarea') || $('ready').open || e.repeat) return;
    const k = e.key.toLowerCase();
    if (k === ' ') { if (home() && e.target.closest('button,a')) return; e.preventDefault(); if (document.activeElement && document.activeElement.matches('button')) document.activeElement.blur(); toggle(); }
    else if (home()) return;
    else if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (k === 'l' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); panel(); }
  });
  addEventListener('keyup', e => { if (e.key === ' ' && !home() && e.target.matches('button')) e.preventDefault(); });
  $('typed').onsubmit = e => { e.preventDefault(); const v = $('line').value.trim(); if (!v) return; $('line').value = ''; if (v.length > 240 || v.includes('\n')) { if (!sample) { note('Claude is not available, so long text cannot be used here.', 6000); $('line').value = v; return; } panel(); session.edit(v); } else session.settle(v); };
  $('line').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('typed').requestSubmit(); } };

  /* ---- fix by hand ---- */
  function find(b, [what, id, k]) {
    const item = (l, f = 'label') => { const o = l.find(x => x.id === id); return [o, f]; };
    if (what === 'words') return [b, 'text']; if (what === 'text') return [b, 'text']; if (what === 'title') return [b, 'title'];
    if (what === 'node') { let o; C.walk(b.root, n => { if (n.id === id) o = n; }); return [o, 'label']; }
    if (what === 'note') { let o; C.walk(b.root, n => { if (n.id === id) o = n; }); return [o, 'note']; }
    if (what === 'point') { const o = b.items.find(x => x.id === id); return [o, 'text']; }
    if (what === 'item') return item(b.items); if (what === 'detail') return item(b.items, 'detail'); if (what === 'row') return item(b.rows); if (what === 'col') return item(b.columns); if (what === 'step') return item(b.nodes); if (what === 'edge') return item(b.edges);
    if (what === 'cell') return [b.rows.find(r => r.id === id).cells, k];
  }
  $('list').addEventListener('click', e => { const li = e.target.closest('li'); if (li) edit(li, li.dataset.block, ['point', li.dataset.id]); });
  $('blocks').addEventListener('click', e => { const g = e.target.closest('g.can'), s = e.target.closest('section'), w = e.target.closest('[data-at]'); if (g && s) edit(g, s.id.slice(6), g._it.edit); else if (w && s) edit(w, s.id.slice(6), [w.dataset.at, w.dataset.id]); });
  function edit(g, id, at) {
    closeEdit(true); g = g.isConnected ? g : document.querySelector(`[data-id="${at[1]}"]`); if (!g) return;
    const b = store.page.blocks.find(x => x.id === id), [o, f] = find(b, at), r = g.getBoundingClientRect(), long = at[0] === 'point' || at[0] === 'words', i = document.createElement(long ? 'textarea' : 'input');
    i.id = 'edit'; i.value = o[f] ?? ''; i.setAttribute('aria-label', 'Edit text'); const w = Math.max(150, r.width + 30); i.style.cssText = `width:${w}px;left:${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px;top:${long ? r.top - 6 : r.top + r.height / 2 - 20}px${long ? `;height:${r.height + 30}px` : ''}`; if (long) i.style.font = getComputedStyle(g).font;
    document.body.append(i); editing = { i, id: b.id, at }; i.focus(); i.select();
    i.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); closeEdit(true); } if (ev.key === 'Escape') closeEdit(false); }; i.onblur = () => closeEdit(true);
  }
  $('main').addEventListener('scroll', () => closeEdit(true));
  function closeEdit(save) {
    if (!editing) return; const { i, id, at } = editing; editing = null; const v = i.value.trim(); i.onblur = null; i.remove(); if (!save) return; session.drop();
    if (store.hand(p => { const b = p.blocks.find(x => x.id === id); if (!b) return false; const [o, f] = find(b, at); if ((o[f] ?? '') === v || (at[0] === 'text' && !v)) return false; if (at[0] === 'words' && !v) { p.blocks = p.blocks.filter(x => x !== b); return true; } if (at[0] === 'point' && !v) { b.items = b.items.filter(x => x !== o); if (!b.items.length) p.blocks = p.blocks.filter(x => x !== b); return true; } o[f] = v || null; if (at[0] !== 'point') p.focus = id; return true; })) render();
  }

  /* ---- PDF ---- */
  const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.append(s); });
  const b64 = async u => { const b = new Uint8Array(await (await fetch(u)).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
  $('pdf').onclick = async () => {
    const btn = $('pdf'); btn.disabled = true; $('pdfT').textContent = 'Saving';
    try {
      if (!globalThis.jspdf) await script('vendor/jspdf.umd.min.js');
      const fonts = await Promise.all(['fonts/Geist-Regular.ttf', 'fonts/Geist-SemiBold.ttf'].map(b64)).catch(() => null);
      const d = new Date(), name = `Clack ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.pdf`, blob = C.pdf(jspdf.jsPDF, fonts, store.page, 'Clack page').output('blob');
      const dl = globalThis.claude && claude.use ? await claude.use('downloads') : null; if (!dl) { note('Saving files is not available in this view', 6000); return; }
      await dl.save({ filename: name, data: blob }); note('PDF saved', 3000);
    } catch (e) { note(e && e.code === 'declined' ? 'PDF not saved' : 'The PDF could not be made', 6000); }
    finally { $('pdfT').textContent = 'Save PDF'; btn.disabled = !store.page.blocks.length; }
  };

  /* ---- demo and test ---- */
  let testing = false; const nap = ms => new Promise(r => setTimeout(r, ms));
  $('demo').onclick = async () => { if (testing) return; testing = true; blankPage(''); render(true); for (const s of C.DEMO) { $('sum').textContent = 'Saying: ' + s; const w = s.split(' '); for (let i = 1; i <= w.length; i++) { session.hear(w.slice(0, i).join(' ')); await nap(110); } await nap(700); session.settle(s); await nap(900); } testing = false; sums(); };
  let results = null;
  $('test').onclick = async () => {
    if (testing) return; if (!await claudeReady) { $('sum').textContent = 'Claude is not available in this view, so this test cannot run here.'; return; }
    testing = true; $('test').disabled = true; results = [];
    try {
      await sample('Reply with only: ok', { modelTier: 'quick', cache: false });
      for (const tier of ['quick', 'default']) for (const [i, q] of C.PHRASES.entries()) {
        const start = C.apply(C.newPage(), q.on || []).page, r = C.rules(q.say, start, { canUndo: true });
        if (!r.rest && tier === 'default') continue;
        $('sum').textContent = `${tier === 'quick' ? 'Fastest' : 'Everyday'} model, phrase ${i + 1} of ${C.PHRASES.length}: ${q.say}`;
        const st = C.Store(start), t0 = performance.now(); let first = null, err = null; st.run(r.cmds); if (r.cmds.length) first = 0;
        if (r.rest) { const read = C.reader(), take = cs => cs.forEach(c => { if (st.run([c], { heard: q.say }).length) first = first ?? performance.now() - t0; }); try { const a = await ask(tier)(C.prompt(st.page, [], r.rest), { onText: ({ text }) => take(read(text)) }); take(read(a.text)); } catch (e) { err = e.code || 'failed'; if (['not_granted', 'rate_limited', 'sampling_disabled'].includes(err)) throw e; } }
        let ok = false; try { ok = !err && !!q.want(st.page, start); } catch (e) { ok = false; }
        const took = performance.now() - t0; results.push({ tier, say: q.say, ok, by: r.rest ? 'claude' : 'rules', ms: Math.round(first ?? took), err }); log({ said: (ok ? 'Right: ' : 'Wrong: ') + q.say, by: r.rest ? (tier === 'quick' ? 'Claude, fastest' : 'Claude, everyday') : 'rules', ms: first ?? took, did: err || st.page.blocks.map(C.describe).join(' / ') || 'nothing drawn' });
      }
      const f = (t, by) => results.filter(x => x.tier === t && x.by === by), q = f('quick', 'claude'), e = f('default', 'claude'), all = results.filter(x => x.tier === 'quick');
      const t = l => `typically ${mid(l.map(x => x.ms)).toFixed(1)} s, slowest ${(Math.max(...l.map(x => x.ms)) / 1000).toFixed(1)} s`;
      $('sum').textContent = `${all.filter(x => x.ok).length} of ${all.length} right with the fastest model (target ${Math.ceil(all.length * 0.85)}). Fastest model: ${q.filter(x => x.ok).length} of ${q.length} right, ${t(q)}. Everyday model: ${e.filter(x => x.ok).length} of ${e.length} right, ${t(e)}. Clear phrases need no model.`;
    } catch (e) { $('sum').textContent = e.code === 'rate_limited' ? 'Claude reached a usage limit, so the test stopped early.' : e.code === 'not_granted' ? 'Claude was not allowed, so the test did not run.' : 'The test stopped early.'; }
    testing = false; $('test').disabled = false;
  };
  $('copy').onclick = async () => { const t = [$('sum').textContent, ...logs.map(l => [l.said, l.by, l.ms == null ? '' : (l.ms / 1000).toFixed(2) + ' s', l.did].join('\t'))].join('\n'); try { await navigator.clipboard.writeText(t); $('copy').textContent = 'Copied'; } catch (e) { $('copy').textContent = 'Copy is blocked here'; } setTimeout(() => { $('copy').textContent = 'Copy results'; }, 2000); };

  globalThis.claude?.hot?.snapshot(() => ({ page: store.page }));

  /* ---- start page ---- */
  const say = (page, t) => { const r = C.rules(t, page, { canUndo: true }); return C.apply(page, r.cmds).page; };
  const KINDS = [['Structure', 'A company has three teams, sales, support and design.'], ['Steps', 'First the user signs up, then they pay.'], ['Details', 'Sales has 20 people, support has 12 and design has 6.'], ['Numbers', 'Sales has 20 people, support has 12 and design has 6.', 'Show that as a chart.'], ['Ideas', 'There are two risks, cost and hiring.'], ['Key points', 'Keep in mind that the budget is not approved yet.']];
  function kinds() {
    $('kinds').replaceChildren(...KINDS.map(([name, ...said]) => {
      const a = document.createElement('article'), pic = document.createElement('div'), h = document.createElement('h3'), p = document.createElement('p'), v = svg(); pic.className = 'pic';
      const b = said.reduce(say, C.newPage()).blocks[0]; if (b.type === 'notes') { const l = document.createElement('div'); l.className = 'dotted'; l.textContent = b.items[0].text; pic.append(l); } else { C.paint(v, C.layout(b), true); v.setAttribute('aria-hidden', 'true'); pic.append(v); } h.textContent = name; p.textContent = '“' + said[said.length - 1] + '”'; a.append(pic, h, p); return a;
    }));
  }
  const SCENE = ['The product team has three groups, design, engineering and research.', 'Design has 5 people, engineering has 12 and research has 3.', 'Make that a chart.', 'One important thing is that legal has to sign off before we launch.'];
  let run = 0; function stopScene() { run++; }
  function scene(page, quiet) {
    const [a, b, c] = page.blocks; [['s0', a], ['s1', b]].forEach(([id, x]) => { $(id).style.visibility = x ? '' : 'hidden'; if (x) C.paint($(id), C.layout(x), quiet); });
    $('s2').classList.toggle('up', !!c); if (c) $('s2').lastElementChild.textContent = c.items[0].text;
  }
  async function play() {
    const me = ++run; let page = C.newPage(); if (matchMedia('(prefers-reduced-motion:reduce)').matches) { scene(SCENE.reduce(say, page), true); $('cap').textContent = SCENE[3]; return; }
    scene(page, true);
    for (const t of SCENE) { const w = t.split(' '); for (let i = 1; i <= w.length; i++) { $('cap').textContent = w.slice(0, i).join(' '); await nap(120); if (me !== run) return; } page = say(page, t); scene(page); await nap(1100); if (me !== run) return; }
  }
  $('again').onclick = play;
  $('last').hidden = !last();
  /* Boxes are sized from the real letter widths, so draw again once the typeface is in. */
  kinds(); render(true); play(); Promise.all(['400 18px Geist', '600 18px Geist'].map(f => document.fonts.load(f))).then(() => { secs.forEach(s => { s._key = null; }); kinds(); render(true); }).catch(() => {});
}
