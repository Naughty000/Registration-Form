// AI features for the registration form. Loads after file.js and builds its own UI.
(() => {
  'use strict';

  // Set this to the URL of your deployed Cloudflare Worker (see worker/ and the README).
  const AI_ENDPOINT = 'https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev';
  const configured = !AI_ENDPOINT.includes('YOUR-');

  const $ = s => document.querySelector(s);
  const h = (tag, props = {}, ...kids) => {
    const el = Object.assign(document.createElement(tag), props);
    kids.forEach(k => el.append(k));
    return el;
  };

  async function callAI(payload) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const res = await fetch(AI_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl.signal
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.text) throw new Error(data.error || 'Request failed');
      return data.text;
    } finally {
      clearTimeout(timer);
    }
  }

  /* ---------- 1. Email typo hint (runs in the browser, no AI call) ---------- */
  const DOMAINS = ['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'icloud.com'];
  const distance = (a, b) => {
    const m = [...Array(a.length + 1)].map((_, i) => [i]);
    for (let j = 1; j <= b.length; j++) m[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++)
        m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return m[a.length][b.length];
  };

  function setupEmailHint() {
    const email = $('#email');
    if (!email) return;
    const hint = h('div', { className: 'email-hint', hidden: true });
    $('#emailError').before(hint);

    const check = () => {
      const [local, domain] = email.value.trim().split('@');
      hint.hidden = true;
      if (!local || !domain || DOMAINS.includes(domain.toLowerCase())) return;
      const best = DOMAINS.map(d => [d, distance(domain.toLowerCase(), d)]).sort((a, b) => a[1] - b[1])[0];
      if (best[1] > 0 && best[1] <= 2) {
        hint.textContent = '';
        const fix = h('button', { type: 'button', textContent: `${local}@${best[0]}` });
        fix.addEventListener('click', () => {
          email.value = `${local}@${best[0]}`;
          email.dispatchEvent(new Event('input', { bubbles: true }));
          hint.hidden = true;
        });
        hint.append('Did you mean ', fix, '?');
        hint.hidden = false;
      }
    };
    email.addEventListener('blur', check);
    email.addEventListener('input', () => { hint.hidden = true; });
  }

  /* ---------- 2. AI bio writer ---------- */
  function setupBio() {
    const bio = $('#bio');
    if (!bio) return;

    const keywords = h('input', { type: 'text', maxLength: 120, placeholder: 'A few keywords, e.g. web dev, coffee, hiking', ariaLabel: 'Keywords for the bio writer' });
    const tone = h('select', { ariaLabel: 'Bio tone' });
    ['friendly', 'professional', 'playful'].forEach(t => tone.append(h('option', { value: t, textContent: t[0].toUpperCase() + t.slice(1) })));
    const label = h('span', { textContent: ' Write with AI' });
    const btn = h('button', { type: 'button', className: 'ai-btn' }, h('i', { className: 'fas fa-wand-magic-sparkles' }), label);
    const note = h('div', { className: 'ai-note' });
    note.setAttribute('role', 'status');

    const run = async () => {
      const words = keywords.value.trim();
      if (words.length < 3) { note.textContent = 'Add a few keywords first.'; return; }
      btn.disabled = true; label.textContent = ' Writing...'; note.textContent = '';
      try {
        const text = await callAI({ task: 'bio', keywords: words, tone: tone.value });
        bio.value = text.slice(0, 500);
        bio.dispatchEvent(new Event('input', { bubbles: true })); // updates the character counter
        note.textContent = 'Draft added. Read it and change anything that is not true.';
      } catch (err) {
        note.textContent = 'Could not reach the AI service. You can write your bio by hand.';
      } finally {
        btn.disabled = false; label.textContent = ' Write with AI';
      }
    };
    btn.addEventListener('click', run);
    keywords.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); run(); } });

    bio.closest('.form-group').append(h('div', { className: 'ai-row' }, keywords, tone, btn), note);
  }

  /* ---------- 3. Form assistant (chat) ---------- */
  function setupChat() {
    const history = [];
    const msgs = h('div', { className: 'chat-msgs' });
    msgs.setAttribute('role', 'log');
    msgs.setAttribute('aria-live', 'polite');
    const input = h('input', { type: 'text', maxLength: 300, placeholder: 'Ask about this form...', ariaLabel: 'Your question' });
    const send = h('button', { type: 'submit', ariaLabel: 'Send' }, h('i', { className: 'fas fa-paper-plane' }));
    const form = h('form', { className: 'chat-form' }, input, send);
    const close = h('button', { type: 'button', className: 'chat-close', ariaLabel: 'Close assistant', textContent: '\u00d7' });
    const chips = h('div', { className: 'chat-chips' });
    const panel = h('div', { className: 'chat-panel', hidden: true },
      h('div', { className: 'chat-head' }, h('span', { textContent: 'Form assistant' }), close),
      msgs, chips, form,
      h('div', { className: 'chat-foot', textContent: 'AI can make mistakes. Never type your password here.' }));
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Form assistant');
    const fab = h('button', { type: 'button', className: 'chat-fab', ariaLabel: 'Open form assistant' }, h('i', { className: 'fas fa-comment-dots' }));

    const add = (role, text) => {
      const m = h('div', { className: `msg ${role}`, textContent: text });
      msgs.append(m);
      msgs.scrollTop = msgs.scrollHeight;
      return m;
    };
    add('bot', 'Hi! Ask me anything about filling in this form, like what the password rules are.');

    const ask = async q => {
      q = q.trim();
      if (!q) return;
      chips.hidden = true;
      add('user', q);
      history.push({ role: 'user', content: q });
      input.value = '';
      const reply = add('bot', '...');
      send.disabled = true;
      try {
        const answer = await callAI({ task: 'ask', messages: history.slice(-6) });
        reply.textContent = answer;
        history.push({ role: 'assistant', content: answer });
      } catch (err) {
        reply.textContent = 'Sorry, I could not reach the assistant. Please try again.';
        history.pop();
      } finally {
        send.disabled = false;
        msgs.scrollTop = msgs.scrollHeight;
      }
    };

    ['What are the password rules?', 'Which images can I upload?', 'Is this a real signup?'].forEach(q => {
      const chip = h('button', { type: 'button', className: 'chip', textContent: q });
      chip.addEventListener('click', () => ask(q));
      chips.append(chip);
    });

    form.addEventListener('submit', e => { e.preventDefault(); ask(input.value); });
    const toggle = open => { panel.hidden = !open; fab.hidden = open; if (open) input.focus(); };
    fab.addEventListener('click', () => toggle(true));
    close.addEventListener('click', () => toggle(false));
    document.body.append(fab, panel);
  }

  // Runs after file.js has initialised the form
  document.addEventListener('DOMContentLoaded', () => {
    setupEmailHint();
    if (configured) { setupBio(); setupChat(); }
  });
})();
