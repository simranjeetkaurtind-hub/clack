/* Clack rules: clear phrases become commands instantly, with no AI.
   A rule only fires on a whole sentence it understands. Everything else is returned as `rest` for Claude. */
(function (G) {
  const C = G.Clack, { norm, same, cap, WORDNUM } = C;
  const NUM = '(?:\\d[\\d,]*(?:\\.\\d+)?|' + Object.keys(WORDNUM).join('|') + '|a couple of|a single)';
  const COUNT = '(?:\\d{1,2}|' + Object.keys(WORDNUM).slice(1, 13).join('|') + '|a couple of)';
  const PART = /^(sub[- ]?)?(teams?|verticals?|departments?|squads?|pods?|divisions?|branches|branch|modules?|parts?|sections?|products?|groups?|units?|business units?|streams?|workstreams?|areas?|pillars?|categories|category|segments?|functions?|components?|features?|tribes?|regions?|offices?|layers?|types?|kinds?|tracks?|sub-?teams?|sub-?categories)$/i;
  const MEASURE = /^(people|persons?|members?|employees|engineers?|developers?|designers?|testers?|managers?|pms?|customers?|users?|clients?|accounts?|orders?|tickets?|bugs?|issues?|leads?|hours?|days?|weeks?|months?|years?|percent|%|crores?|lakhs?|rupees|dollars?|euros?|points?|seats?|projects?|vacancies|open roles|roles|stores?|visits?|sales|deals?|interns?|contractors?|headcount)$/i;
  const LISTY = /^(risks?|goals?|problems?|issues?|options?|reasons?|priorities|priority|questions?|ideas?|challenges?|benefits?|assumptions?|metrics?|things|points?|themes?|principles?|blockers?|requirements?|personas?|takeaways?|concerns?|opportunities|decisions?|topics?|constraints?|dependencies|outcomes?|objectives?)$/i;

  const toNum = w => { w = String(w).toLowerCase().trim(); if (w === 'a couple of') return 2; if (w === 'a single') return 1; return w in WORDNUM ? WORDNUM[w] : parseFloat(w.replace(/,/g, '')); };
  const FILL = [/\b(?:um+|uh+|erm+|hmm+|mm+|ah+)\b,?/gi, /\b(?:you know|i mean|basically|kind of|sort of|or something|let's say|let us say|you could say)\b,?/gi, /(?<!\b(?:would|look|looks|feel|feels|sounds|i|we|they|you|users|customers)\s),?\s*\blike,? (?=(?:\d|a\b|an\b|the\b|one\b|two\b|three\b|four\b|five\b|six\b|seven\b|eight\b|nine\b|ten\b))/gi, /,\s*like\s*,/gi];
  const LEAD = /^(?:(?:okay|ok|so|well|right|alright|all right|yeah|yes|yep|and|but|now|also|then|plus|great|cool|anyway|see|look|sorry|oh|oops|wait|actually|no|nope|hey)\b[\s,.\-–]*)+/i;
  /* "6 people, not 5" · "6 instead of 5" · "not 5 but 6" · "5, sorry, 6": keep only the number that is meant. */
  const NP = '(?!(?:and|but|not|so|sorry|no|while)\\b)[a-z][\\w-]*', PCT = '(?:\\s?%| percent| million| billion| thousand| lakhs?| crores?)?';
  const FIXES = [
    [new RegExp(`\\bnot (?:${NUM})${PCT}( ${NP})?,? but (${NUM}${PCT})(?! ${NP} (?:has|have)\\b)`, 'gi'), (m, noun, n) => n + (noun || '')],
    [new RegExp(`\\b${NUM}${PCT}(?: ${NP})?,? (?:sorry|no|i mean|wait|make that|actually),? (?=(?:${NUM})\\b)`, 'gi'), ''],
    [new RegExp(`,?\\s+(?:and |but |it's |its )?(?:not|instead of|rather than) (?:the |just |only )?${NUM}${PCT}(?: ${NP})?(?: any ?more)?(?=\\s*(?:[,.!?;]|$| and\\b| but\\b| while\\b))`, 'gi'), '']
  ];
  function clean(s) {
    s = ' ' + s.replace(/[’]/g, "'").replace(/\s+/g, ' ') + ' ';
    FILL.forEach(r => { s = s.replace(r, ' '); }); FIXES.forEach(([r, to]) => { s = s.replace(r, to); });
    return s.replace(/\s+([,.?!])/g, '$1').replace(/,{2,}/g, ',').replace(/\s+/g, ' ').trim().replace(/^[,.\s]+/, '');
  }
  const SMALLTALK = [
    /^(?:sorry|excuse me|hang on|hold on|wait|one (?:sec|second|minute|moment)|just a (?:sec|second|minute|moment)|give me (?:a|one) (?:sec|second|minute|moment)|bear with me)[\s,.]*(?:(?:sorry|one (?:sec|second|minute|moment)|just a (?:sec|second|minute|moment)|please|guys|everyone)[\s,.]*)*(?:(?:someone|somebody|there)(?:'s| is) .{0,40}(?:door|phone|call|calling))?$/i,
    /^(?:someone|somebody)(?:'s| is) (?:at the door|calling|here)$/i,
    /^(?:can|could) (?:you|everyone|everybody|you guys|you all) (?:hear|see)(?: me| my screen| this| it)?(?: now| okay| ok| fine| clearly)*$/i,
    /^(?:am i|are you|is my) (?:audible|visible|there|still there|on mute|muted|screen visible|frozen)$/i,
    /^(?:you'?re|you are|i'?m|i was|sorry i was) (?:on mute|muted|back)$/i,
    /^(?:thanks?|thank you|thanks a lot|thank you so much|no worries|no problem|sure|sounds good|makes sense|got it|perfect|exactly|absolutely|of course|okay|ok|yes|yeah|yep|no|right|alright|cool|great|nice|hello|hi|hey|good morning|good afternoon|good evening|bye|see you)(?:[\s,.]+(?:thanks?|thank you|everyone|everybody|guys|all|team|there|sure|okay|ok|yes|yeah|right|cool|great|much))*$/i,
    /^(?:how are you|how's it going|how is everyone|does that make sense|any questions|is that clear|are you with me|let me share my screen|let me know if (?:you have )?any questions)(?: doing| today| so far| guys| everyone)*$/i
  ];
  const smalltalk = s => { const t = s.replace(/[.?!]+$/, '').trim(), bare = t.replace(LEAD, '').trim(); const hit = x => !x || SMALLTALK.some(r => r.test(x)); return hit(bare) || hit(t) || bare.split(/\s*,\s*/).every(x => hit(x.replace(LEAD, '').trim())); };

  /* Speech often arrives without punctuation, so put sentence breaks back before phrases that always start a thought. */
  function sentences(text) {
    let t = clean(text);
    t = t.replace(/([^.?!,\s]),? (?=(?:and |so )?(?:then )?(?:those|these)(?: \w+)? are\b)/gi, '$1. ')
      .replace(/([^.?!,\s]),? (?=(?:no,? |oh,? |sorry,? |actually,? )*(?:undo that|scratch that|take that back|make (?:that|it|this) (?:a|an)\b|turn (?:that|it|this) into\b|show (?:me )?(?:the|that|it|this) [\w ]{0,24}?as (?:a|an)\b))/gi, '$1. ')
      .replace(/([^.?!,\s]),? (?=(?:actually|sorry),? )/gi, '$1. ')
      .replace(/([^.?!,\s]),? (?=if \S+(?: \S+){1,6}?,? (?:it|they|we|that) (?:goes?|moves?|comes?|sends?)\b)/gi, '$1. ')
      .replace(/([^.?!,\s]),? (?=(?:when|once|whenever) (?:a|an|the|someone|somebody) )/gi, '$1. ');
    t = t.replace(/(?<!\b(?:that|which|what|things?|features?|improvements?|changes?|and|so|if|because|some))(?<=[^.?!,\s]),? (?=(?:i|we)(?:'d| would)? (?:want|need|plan|like|have) to (?:bring|build|implement|add|introduce|launch|ship|create|develop|include|roll|release|deliver)\b)/gi, (m, at, all) => /(?:^|[.?!] )(?:(?:okay|ok|so|now|and|then),? )*(?:in|for|under|within|inside) [\w -]{1,30}$/i.test(all.slice(0, at)) ? m : '. ');
    return t.split(/(?<=[.?!;])(?=\s|$)\s*/).map(s => s.replace(/[.;!?]+$/, '').trim()).filter(Boolean);
  }

  function list(s, max = 4) {
    s = s.replace(/[.?!]+$/, '').trim(); if (!s) return null;
    let parts = s.split(/\s*,\s*(?:and\s+|then\s+)?|\s+and\s+|\s*&\s*/i).map(x => x.trim()).filter(Boolean);
    parts = parts.flatMap(x => { const w = x.split(' '); return w.length > 1 && w.every(y => /^[a-z]$/i.test(y)) ? w : [x]; });
    parts = parts.map(x => x.replace(/^(?:the|a|an|our|then|finally|maybe|also)\s+(?=\S)/i, '').replace(/\s+(?:team|vertical)s?$/i, m => parts.length > 1 ? m : m));
    /* "feature A feature B" with no comma */
    parts = parts.flatMap(x => { const w = x.split(' '), h = w[0].toLowerCase(); return w.length > 3 && w.length % 2 === 0 && w.every((y, i) => i % 2 || y.toLowerCase() === h) ? w.filter((_, i) => i % 2).map((y, i) => w[i * 2] + ' ' + y) : [x]; });
    if (parts.length === 1 && /^[A-Z]{2,5}$/.test(parts[0])) return Object.assign(parts, { acronym: true });
    return parts.every(x => x && x.split(' ').length <= max && !/\b(?:has|have|is|are|goes|will|should)\b|^(?:not|no|instead|rather|except|sorry|never)\b/i.test(x)) ? parts : null;
  }
  const HOMO = { be: 'B', bee: 'B', see: 'C', sea: 'C', eh: 'A', hey: 'A', dee: 'D', gee: 'G', jay: 'J', kay: 'K', cue: 'Q', queue: 'Q', tea: 'T', tee: 'T', you: 'U', why: 'Y', ex: 'X' };
  function known(page, name, strict) {
    let q = String(name).trim().replace(/^(?:and|then|while|but|so|also|now|vertical|team|department)\s+/i, '').trim();
    const all = C.allNames(page), hit = n => all.find(a => same(a, n));
    return hit(q) || hit(q.replace(/^(?:the|a|an|our)\s+/i, '')) || hit(q.replace(/^(?:the\s+)?(.+?)\s+(?:team|vertical|department|squad|group|division)$/i, '$1')) || (!strict && HOMO[q.toLowerCase()] && hit(HOMO[q.toLowerCase()])) || null;
  }
  const latest = (page, types, test = () => true) => { const f = page.blocks.find(b => b.id === page.focus); if (f && types.includes(f.type) && test(f)) return f; return [...page.blocks].reverse().find(b => types.includes(b.type) && test(b)) || null; };
  const holding = (page, name, types = C.TYPES) => latest(page, types, b => C.names(b).some(n => same(n, name)));
  const inWeb = (page, name) => { const q = String(name || '').replace(/[,.]+$/, '').trim(); if (!q) return null; for (const b of [...page.blocks].reverse()) if (b.type === 'web') { const h = C.resolve(b, q); if (h && h.n.label) return { b, name: h.n.label }; } return null; };
  const TYPEWORD = { table: 'table', web: 'web', tree: 'web', 'org chart': 'web', hierarchy: 'web', cards: 'cards', card: 'cards', chart: 'chart', graph: 'chart', 'bar chart': 'chart', 'bar graph': 'chart', 'line chart': 'chart', 'line graph': 'chart', flowchart: 'flow', 'flow chart': 'flow', flow: 'flow', process: 'flow', text: 'text', 'plain text': 'text', list: 'list', 'bulleted list': 'list', 'bullet list': 'list', 'numbered list': 'list', paragraph: 'para', bullets: 'notes', 'bullet points': 'notes', 'key points': 'notes' };
  const TW = Object.keys(TYPEWORD).sort((a, b) => b.length - a.length).join('|');
  const singular = s => s.replace(/ies$/i, 'y').replace(/(ch|sh|x|ss)es$/i, '$1').replace(/([^s])s$/i, '$1');
  const nounEq = (a, b) => a && b && singular(norm(a)) === singular(norm(b));
  const empties = b => { let n = 0; if (b.type === 'web') C.walk(b.root, (x, par) => { if (par && x.label == null) n++; }); if (b.type === 'cards') n = b.items.filter(i => i.label == null).length; return n; };
  const blanks = n => Array(n).fill(null);
  const TARGET = '(that|this|it|the [\\w ]+?|those|them)';

  /* One sentence in, commands out. null = not mine. */
  function one(s0, page, ctx) {
    let s = s0.replace(LEAD, '').trim(); let m; if (!s) return [];
    if (/^(?:put|move|shift|rename|change|call|add) /i.test(s)) s = s.replace(/,? (?:and )?not (?:under |in |to )?[\w-]+(?: [\w-]+)?$/i, '');
    const focus = page.blocks.find(b => b.id === page.focus) || null;

    if (/^(?:please )?(?:undo(?: that| this| it| the last one)?|scratch that|take that back)(?:,? please)?$/i.test(s)) return ctx.canUndo ? 'undo' : [];

    if ((m = s.match(/^(?:(?:(?:one|an|another|the|a|my) )?(?:very |really |most )?(?:important|key|main|critical|crucial) (?:thing|point|note|pointer|takeaway)(?: here| to (?:note|remember|know))?(?:(?: is|:|,)(?: that)?)|(?:please )?(?:remember|keep in mind|bear in mind|don't forget|note) that|note(?: down)?[:,]|note down|important(?:ly)?[:,]|(?:one|the) thing to (?:note|remember|keep in mind) is(?: that)?|(?:add|put|make)(?: this| that| it)?(?: down)?(?: as)? (?:a |an |another )?(?:bullet|bullet point|key point|point|note|pointer)(?: that| saying|:|,)?|write (?:down|that)(?: that)?) (?!to )(.{6,})$/i))) return [{ op: 'add_block', type: 'notes', items: [m[1].replace(/^(?:that|is) /i, '')] }];
    /* Title and sections of a document */
    if ((m = s.match(/^(?:please )?(?:(?:the |our )?(?:(?:page|document|doc|main) )?(?:title|main heading) (?:is|should be|will be)|(?:call|name|title) (?:this|the) (?:page|document|doc)|(?:this|the) (?:page|document|doc) is called|add (?:a |the )?(?:page |document |main )?title(?: called| that says)?)[ ,:]+(.+)$/i)) && m[1].split(' ').length <= 12) return [{ op: 'add_block', type: 'heading', level: 1, text: m[1] }];
    if ((m = s.match(/^(?:please )?(?:(?:add|make|create|start|put)(?: in)? (?:a |an |the )?(?:new |another |next )?(sub-?)?(?:section|heading)|(?:the )?(?:next|new) (sub-?)?(?:section|heading)(?: is)?)(?: called| named| titled| that says| for| on| about)?[ ,:]+(.+)$/i)) && m[3].split(' ').length <= 8 && !/^(?:here|there|to|in|that|this)\b/i.test(m[3])) return page.blocks.some(b => b.type === 'heading' && same(b.text, m[3])) ? [] : [{ op: 'add_block', type: 'heading', level: m[1] || m[2] ? 3 : 2, text: m[3] }];
    if (/^(?:please )?(?:remove|delete|drop) the last (?:bullet|bullet point|point|key point|note|pointer)$/i.test(s)) { const n = page.blocks.find(b => b.type === 'notes'); return n ? [{ op: 'update_block', id: n.id, do: 'remove', item: 'last' }] : []; }

    /* Convert */
    if ((m = s.match(new RegExp(`^(?:can you |could you |let's |please )?(?:make|turn|show|change|convert|put|draw|switch)(?: me)? ${TARGET}(?: column| numbers| data)?(?:,)? ?(?:into|to|as|in)? (?:a |an )?(?:simple )?(${TW})(?: instead| please)*$`, 'i')))) {
      const to = TYPEWORD[m[2].toLowerCase()], kind = /^line/i.test(m[2]) ? 'line' : /^bar/i.test(m[2]) ? 'bar' : null;
      const what = m[1].replace(/^the /i, '');
      let b = focus, column = null; if (page.point && /^(that|this|it)$/i.test(m[1])) return null;
      if (!/^(that|this|it|those|them)$/i.test(m[1])) {
        const byCol = latest(page, ['table', 'chart'], x => x.columns.some(c => nounEq(c.label, what)));
        const byType = TYPEWORD[what.toLowerCase()] && latest(page, [TYPEWORD[what.toLowerCase()]]);
        const byTitle = latest(page, C.TYPES, x => same(x.title || (x.root && x.root.label), what) || nounEq(x.noun, what));
        b = byCol || byType || byTitle; if (byCol) column = byCol.columns.find(c => nounEq(c.label, what)).label;
      }
      if (!b) return null;
      if (to === 'chart' && !['table', 'chart'].includes(b.type)) { b = latest(page, ['table', 'chart']); if (!b) return []; }
      return [{ op: 'convert_block', id: b.id, to, kind, column, ...(to === 'list' ? { ordered: /^numbered/i.test(m[2]) } : {}) }];
    }

    /* Delete, rename, move */
    if ((m = s.match(/^(?:please )?(?:delete|remove|drop|get rid of) (.+)$/i))) {
      const w = m[1].replace(/^the /i, '').trim();
      if (/^(that|this|it)$/i.test(w) && page.point) return [{ op: 'update_block', id: page.blocks.find(b => b.type === 'notes').id, do: 'remove', item: 'last' }];
      if (/^(that|this|it)$/i.test(w)) return focus ? [{ op: 'delete_block', id: focus.id }] : [];
      if (TYPEWORD[w.toLowerCase()]) { const b = latest(page, [TYPEWORD[w.toLowerCase()]]); return b ? [{ op: 'delete_block', id: b.id }] : []; }
      const n = known(page, w), b = n && holding(page, n); if (b) return [{ op: 'update_block', id: b.id, do: 'remove', item: n }];
      const t = latest(page, ['table', 'chart'], x => x.columns.some(c => nounEq(c.label, w.replace(/ column$/i, ''))));
      if (t) return [{ op: 'update_block', id: t.id, do: 'remove', item: t.columns.find(c => nounEq(c.label, w.replace(/ column$/i, ''))).label }];
      return null;
    }
    if ((m = s.match(/^(?:rename|change|call) (.+?) (?:to|as|into) (.+)$/i)) || (m = s.match(/^call (\S+) (.+)$/i))) {
      const n = known(page, m[1]), to = m[2].replace(/ instead$/i, ''); if (!n || to.split(' ').length > 5) return null;
      if (/^[\d]|^(?:zero|one|two|three|four|five|six|seven|eight|nine|ten)$/i.test(to)) return null;
      return page.blocks.filter(b => C.names(b).some(x => same(x, n))).map(b => ({ op: 'update_block', id: b.id, do: 'rename', from: n, to }));
    }
    if ((m = s.match(/^(?:put|move|shift) (.+?) (?:under|below|into|inside|beneath|to|in) (.+)$/i))) {
      const w = latest(page, ['web'], b => C.findNode(b, known(page, m[2]) || m[2])); if (!w) return null;
      const under = known(page, m[2]), it = known(page, m[1]);
      if (it && C.findNode(w, it)) return [{ op: 'update_block', id: w.id, do: 'move', item: it, under }];
      const items = list(m[1]); return items && items.every(x => !/^(that|this|it)$/i.test(x)) ? [{ op: 'update_block', id: w.id, do: 'add', under, items }] : null;
    }
    if ((m = s.match(/^add (?:another |one more |a |an )?(?:new )?(?:(\w+) (?:called|named) )?(.+?)(?: (?:under|to|below|in) (.+))?$/i))) {
      const items = list(m[2]); if (!items || /^(that|this|it|\w+ (?:called|named).*)$/i.test(m[2])) return null;
      if (m[3]) {
        const n = known(page, m[3]);
        if (n) { const w = holding(page, n, ['web']); return w ? [{ op: 'update_block', id: w.id, do: 'add', under: n, items }] : null; }
        const b = TYPEWORD[m[3].replace(/^the /i, '').toLowerCase()] && latest(page, [TYPEWORD[m[3].replace(/^the /i, '').toLowerCase()]]);
        return b ? [{ op: 'update_block', id: b.id, do: 'add', items }] : null;
      }
      const b = m[1] ? latest(page, ['web', 'cards'], x => nounEq(x.noun, m[1])) : null;
      return b ? [{ op: 'update_block', id: b.id, do: 'add', items }] : null;
    }

    const pl = plan(s, page, ctx); if (pl) return pl;

    /* Fill in empty spots: "those verticals are A, B, C" */
    if ((m = s.match(/^(?:those|these|the|our|they|and|its|that's|those're|which)?\s*(?:(\d+|one|two|three|four|five|six|seven|eight|nine|ten) )?([\w-]+ )??(?:are|is|being|called|named|namely|which are|would be|will be)(?: called| named)?[,:]? (.+)$/i))) {
      const noun = m[2] && m[2].trim();
      const b = latest(page, ['web', 'cards'], x => empties(x) > 0 && (!noun || nounEq(x.noun, noun) || /^(ones?|names?|parts?|they|those|these)$/i.test(noun) || !x.noun));
      let items = b && list(m[3]);
      if (items && items.acronym && items[0].length === empties(b)) items = items[0].split('');
      const sure = /\b(?:called|named|namely)\b/i.test(s) || (noun && b && nounEq(b.noun, noun)) || (items && items.length > 2 && /^(?:those|these|they|the)\b/i.test(s));
      if (b && items && sure && items.length === empties(b) && !items.some(x => /^(?:not|very|really|so|too|all|growing|important|different|separate|just)\b/i.test(x))) return [{ op: 'update_block', id: b.id, do: 'fill', items }];
    }
    if ((m = s.match(/^the (first|second|third|fourth|fifth|last|other)( one| \w+)? (?:is|would be|will be)( called| named)? (.+)$/i))) {
      const b = latest(page, ['web', 'cards'], x => empties(x) > 0), items = list(m[4]);
      const kids = b && (b.type === 'web' ? holder(b).children : b.items), i = b && { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, last: kids.length, other: kids.findIndex(k => k.label == null) + 1 }[m[1].toLowerCase()];
      if (b && items && items.length === 1 && kids[i - 1] && kids[i - 1].label == null && (m[3] || (m[2] && nounEq(b.noun, m[2].trim())))) return [{ op: 'update_block', id: b.id, do: 'fill', index: i, items }];
    }

    const ch = series(s, page, ctx); if (ch) return ch;

    /* Numbers about each item: "A has 12 people, B has 8 and C has 5" */
    const t = attrs(s, page); if (t) return t;

    /* Flow */
    const f = flow(s, page); if (f) return f;

    /* Parts: "there's a department with three verticals" */
    s = s.replace(new RegExp(`\\b(${COUNT}) ([a-z][\\w-]*) (?=\\S.* and \\S)`, 'i'), (m, c, n) => PART.test(n) || LISTY.test(n) ? `${c} ${n}, ` : m).replace(/, (called|named|namely|which are)\b/i, ' $1');
    const noun = '([a-z][\\w-]*(?: [a-z][\\w-]*)?)';
    if ((m = s.match(new RegExp(`^(?:(?:there's|there is|there are|we have|we've got|i have|you have|imagine|picture|take|consider|think of|it's|this is) )?(?:(a|an|the|our|this|my|one) )?(.+?),? (?:with|has|have|that has|which has|having|contains|includes|made up of|is made up of|consists of|is split into|split into|is divided into|divided into|broken into|is broken into)(?: got)?(?: also)? (${COUNT}) ${noun}(?:(?:,|:| called| named| namely| which are| that are|,? and they are|,? and those are)+ (.+))?$`, 'i')))) {
      const [, det, subj0, cnt, noun0, tail] = m, n = toNum(cnt), subj = subj0.replace(/ (?:also|now)$/i, '');
      const items = tail ? list(tail) : null;
      if (tail && !items) return null;
      if (n > 12 || subj.split(' ').length > 5 || /^(it|they|he|she|i|we|you|that|this|who)$/i.test(subj)) return null;
      const exist = known(page, subj), kids = items && items.length ? [...items, ...blanks(Math.max(0, n - items.length))] : blanks(n);
      if (exist) {
        const w = holding(page, exist, ['web']);
        if (w && (items || PART.test(noun0))) return [{ op: 'update_block', id: w.id, do: 'add', under: exist, items: kids }];
        if (!w && (items || PART.test(noun0))) return [{ op: 'add_block', type: 'web', root: exist, children: kids, noun: noun0 }];
        return null;
      }
      if (MEASURE.test(noun0) && !items) return null;
      if (!/^(?:there|we|i |you|imagine|picture|take|consider|think)/i.test(s) && !items && !PART.test(noun0)) return null;
      return [{ op: 'add_block', type: 'web', root: subj, children: kids, noun: noun0 }];
    }
    if ((m = s.match(/^(?:the |our |a |an )?(.+?) (?:is made up of|consists of|is split into|is divided into|is broken into|breaks down into|splits into|includes|contains) (.+)$/i))) {
      const items = list(m[2]); if (!items || items.length < 2 || m[1].split(' ').length > 5 || /^(it|this|that|they)$/i.test(m[1])) return null;
      const exist = known(page, m[1]), w = exist && holding(page, exist, ['web']);
      return w ? [{ op: 'update_block', id: w.id, do: 'add', under: exist, items }] : [{ op: 'add_block', type: 'web', root: m[1], children: items }];
    }

    /* A plain list with nothing above it: "there are three risks" */
    if ((m = s.match(new RegExp(`^(?:there are|there're|we have|we've got|i have|i see|i can see|you have|here are)(?: about)? (${COUNT}) (?:(?:big|main|key|major) )?([a-z][\\w-]*)(?:(?:,|:| called| namely| which are)+ (.+))?$`, 'i')))) {
      const n = toNum(m[1]), items = m[3] ? list(m[3]) : null; if (m[3] && !items) return null;
      if (n > 12 || (!LISTY.test(m[2]) && !PART.test(m[2]))) return null;
      return [{ op: 'add_block', type: 'cards', title: cap(m[2]), noun: m[2], items: [...(items || []), ...blanks(Math.max(0, n - (items ? items.length : 0)))] }];
    }
    return null;
  }
  /* "There are some improvements I want to do in department A" · "I want to implement feature A, feature B and feature C" */
  const WORK = 'improvements?|changes?|features?|updates?|enhancements?|initiatives?|upgrades?|additions?';
  const DO = '(?:bring|build|implement|add|introduce|launch|ship|create|develop|include|roll|release|deliver|start|set|work)(?: (?:in|down|out|on|up|with))?';
  const WANT = "(?:i|we)(?:'d| would|'re| are|'ll| will|'m| am)?(?: also| really| just)? (?:want|need|like|plan|planning|going|looking|have|hope)(?: to)?";
  /* Plans are a new subject, so they get their own block. The web they are about stays as it is. */
  const about = (page, title) => page.blocks.find(b => b.type === 'cards' && same(b.title, title)) || null;
  const said = w => cap(w.replace(/^(?:the|our|this|that) /i, '').trim());
  function plan(s0, page, ctx) {
    let m; const s = s0.replace(/^(?:further(?:more)?|next|in addition|additionally|moving on|going forward)[, ]+/i, '').replace(/^now[, ]+/i, '');
    const put = (title, items) => { const b = about(page, title); ctx.topic = title; return b ? items.length ? [{ op: 'update_block', id: b.id, do: 'add', items }] : [] : [{ op: 'add_block', type: 'cards', title, items }]; };
    if ((m = s.match(new RegExp(`^(?:there(?:'s| is| are)|there're|(?:i|we) have|we've got|${WANT}(?: (?:do|make|see|bring))?) (?:(${COUNT}|some|a few|a couple of|several|many|few) )?(?:\\w+ )??(${WORK})\\b(?:.*) (?:in|for|to|under|within|on) ([^,]+)$`, 'i')))) {
      if (inWeb(page, m[3])) { const n = m[1] && !/^(?:some|a few|a couple of|several|many|few)$/i.test(m[1]) ? toNum(m[1]) : 0; return put(`${cap(m[2].toLowerCase().replace(/([^s])$/, '$1s'))} in ${said(m[3]).replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())}`, blanks(Math.min(n, 12))); }
    }
    if ((m = s.match(new RegExp(`^(?:(?:in|for|under|within|inside) (.+?),? )?${WANT} ${DO}(?:,? (?:and|or) ${DO})* (?:(?:things |something |stuff |some )?like )?(.+?)$`, 'i'))) || (m = s.match(new RegExp(`^(?:(?:in|for|under|within|inside) (.+?),? )?(?:the|those|these|our) (?:new |main )?(?:${WORK}) (?:are|would be|will be)(?: called| named)?,? (.+)$`, 'i')))) {
      let rest = m[2], title = m[1] && inWeb(page, m[1]) ? said(m[1]) : null, t; if (m[1] && !title) return null;
      if (!title && (t = rest.match(/^(.+) (?:in|under|for|to|into|within) ([^,]+)$/i))) { if (!inWeb(page, t[2])) return null; title = said(t[2]); rest = t[1]; }
      if (!title && ctx.topic && about(page, ctx.topic)) title = ctx.topic;
      const items = list(rest.replace(/^(?:the |some |these |new )?(?:features?|improvements?) (?:like|such as|called|named) /i, ''));
      if (!title || !items || (items.length < 2 && !/^(?:feature|module|option)\b/i.test(items[0])) || items.some(x => /^(?:it|that|this|them|those|these|more|on|something|everything|things?|stuff)\b/i.test(x))) return null;
      return put(title, items);
    }
    /* "Feature A lets users export reports" */
    if ((m = s.match(/^(.+?) (?:is (?:all |mainly |basically )?(?:about|for)|(?:will |would |can )?(?:let|lets|allow|allows|help|helps|handle|handles|cover|covers|enable|enables)|is used for|is responsible for|takes care of|focuses on) (.+)$/i)) && m[2].split(' ').length <= 14 && !/^(?:it|that|this|you|me|us|now|later)$/i.test(m[2])) {
      const q = m[1].replace(/^(?:the|and) /i, ''), card = [...page.blocks].reverse().find(b => b.type === 'cards' && b.items.some(i => same(i.label, q)));
      const at = card ? { b: card, name: q } : inWeb(page, m[1]); if (!at || (!card && same(at.name, at.b.root.label))) return null;
      const verb = s.slice(m[1].length, s.length - m[2].length).trim().replace(/^is (?:all |mainly |basically )?(?:about|for)$/i, '').replace(/^(?:is|will|would|can) /i, ''), say = cap((verb + ' ' + m[2]).trim()), old = card ? card.items.find(i => same(i.label, q)).detail : C.resolve(at.b, at.name).n.note;
      return [{ op: 'update_block', id: at.b.id, do: 'detail', item: at.name, text: old && !norm(old).includes(norm(say)) && (old + say).length < 110 ? old + '. ' + say : say }];
    }
    return null;
  }
  const holder = b => { let hit = b.root; C.walk(b.root, n => { if (hit === b.root && n.children.some(c => c.label == null)) hit = n; }); return hit; };

  /* "Adoption was 30 in week 1, 45 in week 2 and 65 in week 3" · "Week 1 is 30, week 2 is 45". Draws from the second value on, while the rest is still being said. */
  const NW = Object.keys(WORDNUM).join('|'), VAL = `(?:₹|\\$|€|£)? ?(?:\\d+(?:,\\d+)*(?:\\.\\d+)?|(?:${NW})(?:[ -](?:${NW}))*)(?: ?%| percent| million| billion| thousand| lakhs?| crores?|k\\b)?`;
  const MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?', SPAN = 'week|month|quarter|day|sprint|phase|year';
  const TIME = `(?:(?:${SPAN}) (?:number )?(?:\\d{1,2}|(?:${NW}))\\b|q ?[1-4]\\b|(?:${MONTH})\\b|(?:19|20)\\d\\d\\b)`;
  const TOKEN = new RegExp(`(?<![\\w.])(?:(${TIME})|(${VAL})(?![\\w]))`, 'gi');
  const GLUE = /^(?:[\s,:=–-]|\b(?:in|on|by|for|during|at|to|from|then|and|was|is|were|are|has|had|have|it|its|it's|we|went|goes|go|rose|rises|grew|grows|dropped|drops|fell|falls|increased|decreased|jumped|climbed|moved|up|down|about|around|roughly|reached|reaches|hit|hits|got|the|of|with|finally|next|after|that|so|only|just)\b)*$/i;
  const value = raw => { const t = raw.trim(), m = t.match(/^(₹|\$|€|£)? ?(.+?)( ?%| percent| million| billion| thousand| lakhs?| crores?|k)?$/i), w = m[2].toLowerCase().split(/[ -]/); if (/\d/.test(m[2])) return (m[1] || '') + m[2] + (m[3] || '').replace(/ ?percent/i, '%'); let n = 0; w.forEach(x => { n = x === 'hundred' ? (n || 1) * 100 : n + WORDNUM[x]; }); return (m[1] || '') + n + (m[3] || '').replace(/ ?percent/i, '%'); };
  const when = raw => { const w = raw.trim().replace(/number /i, '').split(' '); if (/^q/i.test(raw)) return raw.replace(/ /, '').toUpperCase(); if (w[1] && w[1].toLowerCase() in WORDNUM) w[1] = WORDNUM[w[1].toLowerCase()]; return cap(w.join(' ').toLowerCase()); };
  function series(s0, page, ctx) {
    let kind = null, asked = false, m; let s = s0.replace(/^(?:please |can you |let's |let me )*(?:draw|show|make|create|add|plot|put)(?: me| us)? (?:a |an |the )?(?:(line|bar) )?(?:chart|graph)(?: (?:of|for|with|showing|where|that shows))?[ ,:]*/i, (x, k) => { asked = true; kind = k ? k.toLowerCase() : null; return ''; });
    const got = [...s.matchAll(TOKEN)].map(x => ({ t: x[1], v: x[2], i: x.index, end: x.index + x[0].length })); if (!got.length) return null;
    if (got.some(g => g.t)) {
      if (ctx.live && got.length % 2) { const g = got.pop(); s = s.slice(0, g.i); }
      if (got.length < 2 || got.length % 2) return null;
      const lead = !!got[0].t, rows = []; let noun = null;
      for (let i = 0; i < got.length; i++) {
        if (!!got[i].t !== (i % 2 ? !lead : lead)) return null;
        let gap = s.slice(got[i].end, i + 1 < got.length ? got[i + 1].i : s.length);
        if (got[i].v) gap = gap.replace(/^ ([a-z]+)\b/i, (x, w) => { if (!MEASURE.test(w) && !/[^s]s$/i.test(w) || /^(?:was|is|has|its|as)$/i.test(w)) return x; noun = noun || w; return ''; });
        if (i === got.length - 1 && ctx.live) gap = gap.replace(new RegExp(`(?:${SPAN}|q)\\s*$`, 'i'), '');
        if (!GLUE.test(gap)) return null;
        if (i % 2) rows.push(lead ? [when(got[i - 1].t), value(got[i].v)] : [when(got[i].t), value(got[i - 1].v)]);
      }
      let subj = s.slice(0, got[0].i).replace(/[\s,:]+$/, ''), prev; do { prev = subj; subj = subj.replace(/(?:^|[\s,:]+)(?:in|on|by|for|during|at|to|from|was|is|were|are|has|had|have|went|goes|rose|grew|dropped|fell|increased|decreased|jumped|climbed|moved|started|starts|starting|about|around|up|down|we|it|they|and|then|with|of|as|follows|like|over time)$/i, ''); } while (subj !== prev);
      subj = subj.replace(/^(?:the|our|a|an|so|for|in|we have|there is|there's|we|it|they)(?: |$)/i, '').trim();
      if (subj.split(' ').length > 5 || /\b(?:if|because|when|not|but|which|who|that)\b|\d/i.test(subj)) return null;
      const b = latest(page, ['chart', 'table'], x => rows.some(r => C.rowOf(x, r[0]))) || latest(page, ['chart'], x => x.id === page.focus && x.rows.some(r => new RegExp(`^${TIME}$`, 'i').test(r.label || '')));
      if (b && (!subj || same(subj, b.title) || b.columns.some(c => same(c.label, subj))) && b.columns.length === 1) return rows.map(r => ({ op: 'update_block', id: b.id, do: 'set', row: r[0], column: b.columns[0].label, value: r[1] }));
      if (rows.length < 2 || new Set(rows.map(r => r[0])).size < rows.length) return null;
      return [{ op: 'add_block', type: 'chart', kind: kind || 'line', title: subj || null, columns: [noun ? cap(noun) : subj || null], rows }];
    }
    /* "Draw a bar chart of sales 20, support 12 and design 6" */
    if (!asked) return null; if (ctx.live) s = s.replace(/(?:,| and)\s*[^,\d]*$/i, '');
    const rows = s.split(/\s*,\s*(?:and )?|\s+and\s+/i).filter(Boolean).map(x => x.match(new RegExp(`^(?:the )?([a-z][\\w &/-]*?)(?: is| has| at| was| with| had|:)? (${VAL})(?: [a-z]+)?$`, 'i')));
    return rows.length > 1 && rows.every(r => r && r[1].split(' ').length < 5) ? [{ op: 'add_block', type: 'chart', kind: kind || 'bar', title: null, columns: [null], rows: rows.map(r => [cap(r[1]), value(r[2])]) }] : null;
  }

  function attrs(s, page) {
    if (!/\b(?:has|have|had|gets?|at|with|is|are|to|make|set|change)\b/i.test(s)) return null;
    let t = s.replace(/^(?:make|set|change) (.+?) (?:to |at )?(?=\d|(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b)/i, '$1 has ');
    const names = C.allNames(page);
    /* "a has 12 people b has 8" with no commas */
    t = t.replace(/(?<!\b(?:and|while|but))(?<=(\S))\s+(?=(\S+?)(?: also)? (?:has|have) )/gi, (m, a, nm) => a !== ',' && known(page, nm) && !/^(?:and|while|but)$/i.test(nm) ? ', ' : m);
    const parts = t.split(/\s*,\s*(?:and |while |but )?|\s+(?:and|while|but)\s+/i).filter(Boolean), got = []; let noun = null, unit = '';
    const table0 = latest(page, ['table', 'chart']);
    for (const p of parts) {
      const m = p.match(new RegExp(`^(.+?) (?:actually |now |also |only |just )?(?:has|have|had|gets?|is at|are at|is|are)(?: got)?(?: about| around| roughly| actually| now| only| just)? (?:(₹|\\$|€|£|rs\\.? ?))?(${NUM}(?:[ -](?:${Object.keys(WORDNUM).slice(1, 10).join('|')}))?)(\\s?%| percent| million| billion| thousand| lakhs?| crores?|k|m)?(?: (?:of )?([a-z][\\w-]*(?: [a-z][\\w-]*)?))?(?: now| instead)?$`, 'i'));
      const short = !m && got.length && p.match(new RegExp(`^(.+?) (${NUM})$`, 'i'));
      if (!m && !short) return null;
      const who = (m || short)[1], k = known(page, who) || (got.length || parts.length > 1 ? (who.split(' ').length <= 3 && !/^(?:it|they|we|i|you|there|he|she|this|that|these|those)$|^(?:in|on|by|for|during|not|no|instead|rather|except|sorry|never|maybe|about|around|almost|nearly|over|under|only|just|total|some|others?)\b/i.test(who) ? cap(who.replace(/^the /i, '')) : null) : null);
      if (!k) return null;
      const raw = (m || short)[m ? 3 : 2], split = raw.split(/[ -]/); let v = split.length > 1 && split.every(w => w.toLowerCase() in WORDNUM) ? split.reduce((a, w) => a + toNum(w), 0) : toNum(raw);
      if (Number.isNaN(v)) return null;
      const n5 = m && m[5] ? m[5].replace(/ (?:now|instead|each|right now)$/i, '') : null;
      if (n5) noun = n5;
      const suffix = m && m[4] ? m[4].trim().replace(/percent/i, '%') : '';
      if (/^(million|billion|thousand|lakhs?|crores?)$/i.test(suffix)) unit = ' ' + suffix; else if (suffix) unit = suffix;
      got.push({ row: k, noun, isNew: !known(page, who), v: (m && m[2] ? m[2].trim() : '') + (raw.includes(',') ? raw : v) + unit });
    }
    if (!got.length) return null;
    got.forEach(g => { if (!g.noun) g.noun = noun; });
    if (got.some(g => g.isNew) && got.every(g => g.isNew) && got.length < 2) return null;
    noun = got[0].noun;
    if (noun && PART.test(noun) && got.length === 1 && !(table0 && table0.columns.some(c => nounEq(c.label, noun)))) return null;
    const cols = [...new Set(got.map(g => g.noun ? cap(g.noun) : null))];
    const withRow = latest(page, ['table', 'chart'], b => got.some(g => C.rowOf(b, g.row))) || (cols.every(c => !c) && table0 && table0.id === page.focus ? table0 : null);
    const colFor = (b, n) => { if (!n) return b.columns.length === 1 ? b.columns[0].label : b.type === 'chart' ? b.columns[b.measure].label : null; const c = b.columns.find(c => nounEq(c.label, n)); return c ? c.label : n; };
    if (withRow) { const cmds = got.map(g => ({ op: 'update_block', id: withRow.id, do: 'set', row: g.row, column: colFor(withRow, g.noun), value: g.v })); return cmds.every(c => c.column) ? cmds : null; }
    if (cols.some(c => !c)) return null;
    /* Rows: everything beside the items named, so gaps show as empty cells. */
    const src = latest(page, ['web', 'cards'], b => got.some(g => C.names(b).some(n => same(n, g.row))));
    let rows = got.map(g => g.row);
    if (src) { const sib = src.type === 'cards' ? src.items : (() => { let par = src.root; C.walk(src.root, (n, p) => { if (p && same(n.label, got[0].row)) par = p; }); return par.children; })(); const labs = sib.map(n => n.label).filter(Boolean); if (rows.some(r => labs.some(l => same(l, r)))) rows = [...labs, ...rows.filter(r => !labs.some(l => same(l, r)))]; }
    return [{ op: 'add_block', type: 'table', title: src && src.type === 'web' ? src.root.label : null, columns: cols, rows: rows.map(r => [r, ...cols.map(c => { const g = got.find(g => same(g.row, r) && cap(g.noun) === c); return g ? g.v : null; })]) }];
  }

  /* "When a request comes in, it goes to A, then B reviews it" · "If B rejects it, it goes back to A" */
  function flow(s, page) {
    let m; const act = latest(page, ['flow']);
    const GO = "(?:it |they |we |that |this )?(?:then )?(?:goes|go|moves?|gets sent|is sent|comes|passes|returns?|send it|sends it|gets passed)(?: straight| directly)?(?: back)?(?: over)? (?:to|into|on to|onto) ";
    if ((m = s.match(new RegExp(`^if (.+?),? (?:then )?${GO}(.+)$`, 'i')))) {
      if (!act) return null;
      const to = m[2].replace(/^the /i, '').replace(/ (?:again|instead)$/i, ''); let cond = m[1].replace(/ (?:it|them|that|this)$/i, '');
      let from = null; const w = cond.split(' ');
      for (let i = Math.min(3, w.length); i > 0 && !from; i--) { const q = w.slice(0, i).join(' '); from = C.findStep(act, known(page, q) || q); if (from) cond = w.slice(i).join(' '); }
      if (/^(?:it|they|this|that)(?:'s| is| are| gets)? /i.test(cond)) { cond = cond.replace(/^(?:it|they|this|that)(?:'s| is| are| gets)? /i, ''); from = null; }
      if (!from) { const outs = act.nodes.filter(n => !act.edges.some(e => e.from === n.id)); from = outs[outs.length - 1] || act.nodes[act.nodes.length - 1]; }
      if (!cond || cond.split(' ').length > 5 || to.split(' ').length > 5 || /,| and /.test(to)) return null;
      const tgt = C.findStep(act, known(page, to) || to);
      return [{ op: 'update_block', id: act.id, do: 'link', from: from.label, to: tgt ? tgt.label : to, label: cond }];
    }
    let body = s, steps = [];
    if ((m = s.match(/^(?:when|once|whenever|after) (.+?)(?:, | (?=(?:it|they|we) (?:goes|go|moves?|is sent|gets sent|first)))(.+)$/i))) { steps.push(m[1]); body = m[2]; }
    else if (!/^(?:first(?:ly)?|to start|it starts with|the process starts with|step one)\b/i.test(s) || !/\bthen\b|\bafter that\b|\bfinally\b|\bnext\b/i.test(s)) return null;
    body = body.replace(/^(?:first(?:ly)?|to start|it starts with|the process starts with|step one(?: is)?)[, ]+/i, '');
    const parts = body.split(/,? (?:and )?(?:then|after that|finally|next)[, ]+|, (?:and )?(?=(?:it|they) (?:goes|go|moves?) )/i).map(x => x.replace(/[,\s]+$/, '').trim()).filter(Boolean);
    for (let q of parts) {
      q = q.replace(new RegExp('^' + GO, 'i'), '').replace(/^(?:it's|it is|it gets|it|they|we) (?=\w)/i, '').replace(/ (?:it|them)$/i, '').replace(/^(?:the|a|an) (?=\S+)/i, '').trim();
      if (!q || q.split(' ').length > 7 || /\b(?:if|because|but|which)\b/i.test(q)) return null;
      const w = q.split(' '), k = known(page, w[0]); steps.push(k && w.length > 1 ? k + ' ' + w.slice(1).join(' ') : k || q);
    }
    if (steps.length < 2) return null;
    if (steps[0]) steps[0] = steps[0].replace(/^(?:a|an|the) /i, '');
    return [{ op: 'add_block', type: 'flow', steps }];
  }

  const DANGLING = /(?:^|\s)(?:with|and|or|the|a|an|is|are|like|so|to|of|has|have|then|if|when|because|for|in|under|into|as|which|those|these|it's|there's|there is|there are|we have|,)$/i;
  const INTRO = /^(?:there's|there is|we have|we've got|i have|imagine|picture|take|consider) (?:a|an|the|this|our) (?!.*\b(?:with|has|have|is|are|and)\b)[\w-]+(?: [\w-]+){0,3}$/i;
  C.unfinished = text => { const s = clean(text).replace(LEAD, '').replace(/[.?!]+$/, '').trim(); return INTRO.test(s) || (!/[.?!]\s*$/.test(text) && !/\sA$/.test(s) && DANGLING.test(s)); };

  /* Read sentences in order. Stop at the first one that needs Claude, so nothing is drawn out of order. */
  C.rules = function (text, page, ctx = {}) {
    const ss = sentences(text), cmds = []; let p = page, undo = false, i = 0, topic = ctx.topic || null;
    for (; i < ss.length; i++) {
      if (smalltalk(ss[i])) continue;
      const c1 = { canUndo: ctx.canUndo && !cmds.length, topic, live: ctx.live && i === ss.length - 1 }; const r = one(ss[i], p, c1);
      if (r === null) break;
      if (r === 'undo') { if (cmds.length) break; undo = true; i++; break; }
      topic = c1.topic; if (!r.length) continue;
      const a = C.apply(p, r); if (!a.done.length) { if (alreadySo(r)) continue; break; }
      p = a.page; cmds.push(...a.done);
    }
    return { cmds, undo, topic, rest: ss.slice(i).join('. '), quiet: !cmds.length && !undo && i >= ss.length };
  };
  /* Repeating something already on the page is not a job for Claude. */
  const alreadySo = r => r.every(c => c.op === 'update_block' && ['set', 'add', 'fill', 'link', 'rename', 'detail'].includes(c.do));
  C.smalltalk = smalltalk; C.sentences = sentences;
})(globalThis);
