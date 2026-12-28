/* Clack session: turns a stream of words into page changes.
   Clear phrases are drawn while the words are still settling; the rest goes to Claude in one batch at a time. */
(function (G) {
  const C = G.Clack;
  C.WAIT = { rules: 220, ai: 700, batch: 150, live: 300, late: 900, hold: 5000, undo: 30000, giveUp: 25000, giveUpBig: 180000, long: 18 };

  C.Session = function ({ store, ask, now = () => performance.now(), onChange = () => {}, onLog = () => {}, onAI = () => {} }) {
    let n = 0, u = fresh(), held = '', ruleT, aiT, batchT, holdT, queue = [], busy = null, offUntil = 0, off = null, heard = '', recent = [], topic = null, topicAt = 0, lastChange = -1e9, stepAt = 0, stale = false, pv = null;
    function fresh() { return { tag: 'u' + (++n), text: '', frozen: 0, ran: null, at: 0 }; }
    const words = s => s.trim().split(/\s+/).filter(Boolean);
    const log = (said, by, ms, did) => onLog({ said, by, ms: ms == null ? null : Math.round(ms), did });

    function hear(text) {
      text = text.trim(); if (!text || text === u.text) return;
      u.text = text; u.at = now(); clearTimeout(ruleT); clearTimeout(aiT); clearTimeout(holdT);
      if (batchT) armBatch();
      /* Someone who does not pause still sees it drawn: at least one look every WAIT.live. */
      if (now() - stepAt > C.WAIT.live * 2) stepAt = now();
      ruleT = setTimeout(() => step(false, false), Math.max(0, Math.min(C.WAIT.rules, stepAt + C.WAIT.live - now())));
      aiT = setTimeout(() => step(false, true), C.WAIT.ai);
    }
    function settle(text) {
      text = text.trim(); clearTimeout(ruleT); clearTimeout(aiT);
      if (!text) { return; }
      if (text !== u.text) { if (!u.text || C.norm(text) !== C.norm(u.text)) u.at = now(); u.text = text; }
      step(true, true);
    }

    /* While Claude writes a block, the finished part of it is already on the page. It is not in the history until it is complete. */
    function drop() { if (!pv || !pv.on) return false; pv.on = false; return store.rewind(pv.tag); }
    function show(c) {
      if (!pv || !c || c.op !== 'add_block' || !c.type) return false; const key = JSON.stringify(c); if (pv.on && pv.key === key) return false;
      drop(); pv.cmd = c; pv.key = key; pv.on = store.run([c], { tag: pv.tag, at: now(), heard: pv.heard(), written: pv.big }).length > 0; return pv.on;
    }
    function step(final, toAI, force) { const c = drop() && pv.cmd; work(final, toAI, force); if (c && pv) { pv.key = null; if (show(c)) onChange(); } }
    function work(final, toAI, force) {
      stepAt = now();
      const w = words(u.text), full = (held + ' ' + w.slice(u.frozen).join(' ')).trim();
      if (!full) { if (final) end(); return; }
      if (!force && C.unfinished(full)) {
        if (final) { held = full; clearTimeout(holdT); holdT = setTimeout(expire, C.WAIT.hold); u = fresh(); }
        else stepAt = Math.min(stepAt, now() - C.WAIT.live + C.WAIT.rules); /* cut mid-thought: look again at the next word */
        return;
      }
      clearTimeout(holdT);
      const key = C.norm(full); let r = u.ran && u.ran.key === key ? u.ran : null;
      if (!r) {
        const before = JSON.stringify(store.page), took = store.rewind(u.tag);
        const t = now(), canUndo = store.canUndo && t - lastChange < C.WAIT.undo;
        const x = C.rules(full, store.page, { canUndo, live: !final, topic: t - topicAt < 60000 ? topic : null }); if (x.topic) { topic = x.topic; topicAt = t; }
        /* Taking something away waits for a real pause: "undo" may be about to become "undo that". */
        if (!final && !toAI && (x.undo || x.cmds.some(c => c.op === 'delete_block' || c.do === 'remove'))) { u.ran = null; if (JSON.stringify(store.page) !== before) stale = true; return; }
        r = u.ran = { key, rest: x.rest, quiet: x.quiet, undo: x.undo, drew: x.cmds.length };
        if (x.undo) { store.undo(); lastChange = -1e9; if (store.last) lastChange = t; onChange(); log(full, 'rules', now() - u.at, 'undo'); u.frozen = w.length; held = ''; u.ran = null; recent.push(full); if (x.rest) enqueue(x.rest, u.at); if (final) end(); return; }
        if (x.cmds.length) store.run(x.cmds, { tag: u.tag, at: t });
        if (JSON.stringify(store.page) !== before) { if (x.cmds.length) lastChange = t; /* A phrase that outgrew its drawing keeps it on screen until Claude has redrawn it. */ if (x.cmds.length || !x.rest) { stale = false; onChange(); } else stale = true; if (x.cmds.length) log(full, 'rules', now() - u.at, x.cmds.map(brief).join(', ')); }
      }
      /* Someone who talks without a pause does not have to stop before Claude starts drawing. */
      const long = !toAI && r.rest && words(r.rest).length >= C.WAIT.long; if (long) toAI = true;
      if (toAI && r.rest) { enqueue(r.rest, u.at); if (r.drew) recent.push(full); u.frozen = w.length; held = ''; u.ran = null; u.tag = 'u' + (++n); if (long) { clearTimeout(batchT); batchT = null; flush(); } }
      else if (final) { if (r.quiet) log(full, 'ignored', null, 'no change'); recent.push(full); }
      if (final) end();
      recent = recent.slice(-4);
    }
    function end() { heard = (heard + ' ' + u.text).slice(-6000); held = ''; u = fresh(); }
    /* Nothing followed, so take the held words as they are. */
    function expire() { if (!held || u.text) return; const h = held; held = ''; u.text = h; u.at = now(); step(true, h.split(' ').length > 3, true); }

    /* ---- Claude ---- */
    function enqueue(text, at) { queue.push({ text, at }); armBatch(); }
    function armBatch() { const age = queue.length ? now() - queue[0].at : 0; clearTimeout(batchT); batchT = setTimeout(() => { batchT = null; flush(); }, age > C.WAIT.late ? 0 : C.WAIT.batch); }
    const fresher = () => { if (stale) { stale = false; onChange(); } };
    async function flush() {
      if (busy || !queue.length) return;
      const n0 = queue[0].big ? 1 : queue.findIndex(q => q.big), batch = n0 < 0 ? queue : queue.slice(0, n0), big = !!batch[0].big; queue = n0 < 0 ? [] : queue.slice(n0); const text = batch.map(b => b.text).join('. '), at = batch[batch.length - 1].at;
      if (!ask || off || now() < offUntil) { log(text, 'skipped', null, 'Claude is not available'); fresher(); return; }
      const say = big ? (batch[0].check ? 'Checked: ' : 'Instructions: ') + text.replace(/\s+/g, ' ').slice(0, 120) : text, ctl = new AbortController(), tag = batch[0].tag || 'ai' + (++n), check = batch[0].check, read = C.reader(), did = [], lost = [], missed = []; let whole = false; let first = null;
      const all = () => heard + ' ' + u.text + ' ' + text; pv = { tag: 'pv' + (++n), big, on: false, heard: all };
      busy = ctl; onAI('busy'); const giveUp = setTimeout(() => ctl.abort(), big ? C.WAIT.giveUpBig : C.WAIT.giveUp), t0 = now();
      const take = (cmds, half) => {
        if (busy !== ctl) return; const had = cmds.length && drop();
        for (const c of cmds) {
          if (!c || busy !== ctl) continue;
          if (c.op === 'undo') { if (!did.length && store.canUndo && now() - lastChange < C.WAIT.undo) { store.undo(); did.push('undo'); onChange(); first = first ?? now(); } continue; }
          const done = store.run([c], { tag, at: now(), heard: all(), written: big });
          if (!done.length && c.op !== 'no_change') { lost.push(brief(c)); missed.push(c); } if (done.length) { did.push(brief(c)); first = first ?? now(); lastChange = now(); onChange(); }
        }
        if (half ? show(half) : had) { first = first ?? now(); onChange(); }
      };
      try {
        const res = await ask(C.prompt(store.page, recent, text, big, check), { signal: ctl.signal, tier: big ? 'default' : null, onText: ({ text }) => take(read(text), C.partial(text)) });
        take(read(res.text)); whole = true; if (!big || check) onAI('ok');
        log(say, 'claude', (first ?? now()) - at, did.join(', ') || (lost.length ? 'could not place: ' + lost.join(', ') : 'no change'));
      } catch (e) {
        const code = e && e.code || 'upstream_error';
        if (code === 'rate_limited') { offUntil = now() + 60000; onAI('limited'); }
        else if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(code)) { off = code; onAI('off'); }
        else if (code !== 'cancelled') onAI('error'); else onAI('ok');
        log(say, 'claude', now() - t0, did.join(', ') || (code === 'cancelled' ? 'too slow, dropped' : 'failed: ' + code));
      }
      clearTimeout(giveUp); if (busy !== ctl) return; if (drop()) stale = true; pv = null; recent.push(big ? say : text); recent = recent.slice(-4); busy = null;
      /* Long instructions get one look back at the finished page, for anything missed. It belongs to the same undo step. */
      if (big && !check && whole && did.length) { queue.unshift({ text, at: now(), big: true, tag, check: missed.slice(0, 12) }); fresher(); return flush(); }
      if (big) onAI('ok'); fresher(); if (queue.length) armBatch();
    }
    /* Typed or pasted instructions for the whole page go to Claude as one job. */
    function edit(text) { queue.push({ text: text.trim(), at: now(), big: true }); clearTimeout(batchT); batchT = null; flush(); }
    return { hear, settle, edit, drop, undo() { drop(); const ok = store.undo(); u.ran = null; u.tag = 'u' + (++n); u.frozen = words(u.text).length; held = ''; if (ok) { lastChange = -1e9; onChange(); } return ok; },
      setAsk(f) { ask = f; off = null; }, reset() { queue = []; topic = null; heard = ''; recent = []; held = ''; u = fresh(); drop(); pv = null; if (busy) { const b = busy; busy = null; b.abort(); } }, get idle() { return !busy && !queue.length && !batchT; } };
  };
  const NAME = { heading: 'heading', para: 'paragraph', list: 'list', web: 'web', table: 'table', chart: 'chart', cards: 'cards', flow: 'flowchart', text: 'text', notes: 'key point' };
  const brief = c => c.op === 'add_block' ? 'new ' + (NAME[c.type] || c.type) : c.op === 'convert_block' ? 'changed to ' + (NAME[c.to] || c.to) : c.op === 'move_block' ? 'moved a block' : c.op === 'replace_block' ? 'rebuilt a ' + (NAME[c.type] || 'block') : c.op === 'delete_block' ? 'deleted a block' : c.do === 'set' ? `${c.row} = ${c.value}` : `${c.do} ${c.items ? c.items.filter(Boolean).map(i => i.label || i).join(', ') || 'spots' : c.item || c.to || ''}`.trim();
  C.brief = brief;
})(globalThis);
