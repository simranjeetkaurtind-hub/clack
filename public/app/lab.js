/* Clack outside Claude: what the Claude app provides, done by the lab server and the browser. */
{
  const fail = code => Object.assign(new Error(code), { code });
  const CODE = { 401: 'not_granted', 429: 'rate_limited', 503: 'sampling_disabled' };
  /* Sends a prompt to the server, which asks Claude, and hands over the answer as it is written. */
  async function sample(prompt, { onText, signal, modelTier } = {}) {
    if (!prompt.startsWith(Clack.RULES)) return { text: 'ok' };
    let text = '';
    try {
      const res = await fetch('/api/draw', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page: prompt.slice(Clack.RULES.length), careful: modelTier === 'default' }), signal });
      if (!res.ok) throw fail(CODE[res.status] || 'upstream_error');
      const reader = res.body.getReader(), decoder = new TextDecoder();
      for (;;) { const { done, value } = await reader.read(); if (done) break; const delta = decoder.decode(value, { stream: true }); text += delta; if (onText) onText({ text, delta }); }
    } catch (e) { throw e.code && typeof e.code === 'string' ? e : fail(signal && signal.aborted ? 'cancelled' : 'upstream_error'); }
    return { text };
  }
  const downloads = { async save({ filename, data }) { const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return { status: 'saved' }; } };
  const status = fetch('/api/status').then(r => r.json()).catch(() => ({}));
  globalThis.claude = { use: async name => name === 'downloads' ? downloads : name === 'sample' && (await status).claude ? sample : null };
}
