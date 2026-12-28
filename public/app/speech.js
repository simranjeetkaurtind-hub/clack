/* Clack listening: Claude's dictation first, the browser's own recognition as backup. Both look the same to the app. */
(function (G) {
  const C = G.Clack;
  C.Speech = function ({ onPartial, onFinal, onState }) {
    let d = null, which = null, rec = null, want = false, failed = false, ready = null;
    const SR = G.SpeechRecognition || G.webkitSpeechRecognition;
    async function init() {
      try { d = G.claude && G.claude.use ? await G.claude.use('dictation') : null; } catch (e) { d = null; }
      if (d) { d.onPartial(e => e.text && onPartial(e.text)); d.onFinal(e => onFinal(e.text)); d.onState(e => { if (which !== 'claude') return; if (e.state === 'listening') onState('on'); else if (e.state === 'starting') onState('starting'); else if (e.state === 'idle') onState('off', e.reason); }); }
      return api;
    }
    function browser() {
      if (!SR) { onState('off', 'unsupported'); return; }
      which = 'browser'; want = true; rec = new SR(); rec.lang = /^en/i.test(navigator.language) ? navigator.language : 'en-IN'; rec.continuous = true; rec.interimResults = true;
      let last = 0, quick = 0;
      rec.onstart = () => { last = performance.now(); onState('on'); };
      rec.onresult = e => { let part = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) onFinal(r[0].transcript); else part += r[0].transcript; } if (part) onPartial(part); };
      let err = null; rec.onerror = e => { err = e.error; if (['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported'].includes(e.error)) want = false; };
      /* It ends itself in long silences, so start it again unless it keeps failing at once. */
      rec.onend = () => { if (want && (performance.now() - last > 1500 ? (quick = 0, true) : ++quick < 5)) { try { rec.start(); return; } catch (e) { /* fall through */ } } want = false; onState('off', err === 'not-allowed' || err === 'service-not-allowed' ? 'not_granted' : err === 'audio-capture' ? 'no_mic' : err ? 'upstream_error' : 'stopped'); };
      onState('starting'); try { rec.start(); } catch (e) { want = false; onState('off', 'upstream_error'); }
    }
    const api = {
      /* Must run inside a click or key press. */
      start() {
        if (d && !failed) { which = 'claude'; return d.start().catch(e => { if (e.code === 'unavailable') { failed = true; onState('off', SR ? 'switched' : 'unavailable'); } else onState('off', e.code); }); }
        browser(); return Promise.resolve();
      },
      stop() { want = false; if (which === 'claude' && d) return d.stop(); if (rec) rec.stop(); return Promise.resolve(); },
      get source() { return d && !failed ? 'Claude dictation' : SR ? 'the browser’s recognition' : null; }
    };
    ready = init(); api.ready = ready; return api;
  };
})(globalThis);
