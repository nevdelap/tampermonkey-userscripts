// ==UserScript==
// @name         Slack mark pinned reviews as reviewed
// @namespace    https://github.com/nevdelap
// @version      1.0.1
// @description  Adds a "Mark reviewed" button to the pinned messages that are highlighted for you, remembers when you pressed it, and flags the message again if anyone replies afterwards.
// @match        https://app.slack.com/client/*
// @run-at       document-idle
// @homepageURL  https://github.com/nevdelaporg/tampermonkey-userscripts
// @updateURL    https://raw.githubusercontent.com/nevdelaporg/tampermonkey-userscripts/main/slack-code-review-message-reviewed-mark.user.js
// @downloadURL  https://raw.githubusercontent.com/nevdelaporg/tampermonkey-userscripts/main/slack-code-review-message-reviewed-mark.user.js
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  /* ======================================================================
   * CONFIGURATION
   * ====================================================================== */
  const CONFIG = {
    // Marks older than this many days are forgotten.
    keepDays: 90,
    debounceMs: 250,
    debug: false,
  };

  /* ======================================================================
   * Which messages: the ones the highlight script outlines in blue
   * ====================================================================== */
  // The "Slack highlight pinned reviews waiting for you" script (1.2.0 or later) sets this attribute
  // on a pinned message from someone else that mentions you, in the message list, the Pins tab, the
  // thread panel and the Threads view. This script adds nothing without it, and so it needs no
  // channel, no member ID and no Slack API token of its own.
  const INCOMING_SELECTOR = '[data-phn-incoming="incoming"]';
  const ROW_CLASS = 'prm-row';
  const STYLE_ID = 'prm-style';
  const BADGES_CLASS = 'pma-badge'; // the row the aging counters script draws
  const THREADS_VIEW = '[data-qa="threads_view"]';
  const STORE_KEY = 'reviewed';
  const log = (...args) => { if (CONFIG.debug) console.debug('[slack-code-review-message-reviewed-mark]', ...args); };

  /* ======================================================================
   * Stored marks (Tampermonkey storage, one entry per message)
   * ====================================================================== */
  // key "<channel>:<ts>" -> { markedAt: ms since 1970 when you pressed the button,
  //                           baseline: the Slack time (seconds) after which a reply counts as new,
  //                           attention: true once such a reply has been seen }
  const hasStorage = typeof GM_getValue === 'function' && typeof GM_setValue === 'function';
  let store = {};

  function loadStore() {
    if (!hasStorage) return;
    try {
      const raw = GM_getValue(STORE_KEY, '{}');
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      store = parsed && typeof parsed === 'object' ? parsed : {};
    } catch (err) { store = {}; }
  }

  function saveStore() {
    if (hasStorage) GM_setValue(STORE_KEY, JSON.stringify(store));
  }

  function pruneStore() {
    const cutoff = Date.now() - CONFIG.keepDays * 86400000;
    let changed = false;
    for (const key of Object.keys(store)) {
      if (!(store[key] && store[key].markedAt > cutoff)) { delete store[key]; changed = true; }
    }
    if (changed) saveStore();
  }

  /* ======================================================================
   * Reading Slack's DOM (same attributes as the aging counters script)
   * ====================================================================== */
  // The message's time, channel and the key it is stored under. A Pins tab item has no message
  // container: its key is "<ts>" or "<channelId>-<ts>".
  function messageInfo(el) {
    let ts = el.getAttribute('data-msg-ts') || '';
    let channel = el.getAttribute('data-msg-channel-id') || '';
    if (!ts) {
      const m = (el.getAttribute('data-item-key') || '').match(/^(?:([A-Z0-9]+)-)?(\d+\.\d+)$/);
      if (m) { ts = m[2]; channel = channel || m[1] || ''; }
    }
    if (!ts) return null;
    if (!channel) {
      const m = location.pathname.match(/^\/client\/[^/]+\/([^/]+)/);
      channel = m ? m[1] : '';
    }
    return { ts, channel, key: `${channel}:${ts}` };
  }

  // The Slack time of the newest reply to the message: a number, 0 when there are none that can be
  // seen, or null when the thread has replies but Slack has not drawn the time of the last one.
  function lastReplyOf(el, rootTs) {
    const bar = el.querySelector('[data-qa="reply_bar"]');
    if (bar) {
      const last = bar.querySelector('[data-qa="reply_bar_hover_last_reply"][data-ts]');
      const t = last ? parseFloat(last.getAttribute('data-ts')) : NaN;
      return Number.isFinite(t) ? t : null;
    }
    // The thread panel and the Threads view draw the replies as messages next to the root.
    let scope = el.closest('[data-qa="threads_flexpane"]');
    let selector = '[data-qa="message_container"][data-msg-ts]';
    if (!scope && el.closest(THREADS_VIEW)) {
      scope = el.closest('[data-qa="virtual-list-item"]'); // the root and its replies are in one list item
      selector += '.p-threads_view_reply';
    }
    if (!scope) return 0;
    let last = 0;
    scope.querySelectorAll(selector).forEach((o) => {
      const t = parseFloat(o.getAttribute('data-msg-ts'));
      if (t > rootTs && t > last) last = t;
    });
    return last;
  }

  /* ======================================================================
   * State
   * ====================================================================== */
  // 'none' (not marked), 'reviewed', or 'attention' (marked, then someone replied). A reply whose time
  // cannot be seen does not change a mark. Once a new reply has been seen (in the message list, the
  // thread panel or the Threads view, which show the replies) it is kept in the entry, so that the
  // Pins tab, which may not show them, still shows it.
  // (It saves once, at the moment a reply is first seen, which is why a function that reads a state writes.)
  function stateOf(key, lastReply) {
    const entry = store[key];
    if (!entry) return 'none';
    if (entry.attention) return 'attention';
    if (lastReply !== null && lastReply > entry.baseline) {
      entry.attention = true;
      saveStore();
      return 'attention';
    }
    return 'reviewed';
  }

  function mark(key, lastReply) {
    loadStore(); // another Slack tab may have changed it since the last pass
    const markedAt = Date.now();
    // Replies up to now are covered. When no reply time is known, replies from now on are the new ones.
    store[key] = { markedAt, baseline: lastReply !== null && lastReply > 0 ? lastReply : markedAt / 1000 };
    saveStore();
  }

  function unmark(key) {
    loadStore();
    delete store[key];
    saveStore();
  }

  /* ======================================================================
   * The row on the message
   * ====================================================================== */
  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .${ROW_CLASS} { display: flex; align-items: center; gap: 8px; margin-top: 4px; font-size: 12px; line-height: 20px; }
      .${ROW_CLASS} .prm-text { font-weight: 600; }
      .${ROW_CLASS}[data-state="reviewed"] .prm-text { color: #2eb67d; }
      .${ROW_CLASS}[data-state="attention"] .prm-text { color: #e8912d; }
      .${ROW_CLASS} button { cursor: pointer; border: 1px solid rgba(128, 128, 128, 0.6); border-radius: 4px;
        background: transparent; color: inherit; font: inherit; padding: 0 8px; }
      .${ROW_CLASS} button:hover { background: rgba(128, 128, 128, 0.2); }
    `;
    document.head.appendChild(style);
  }

  const when = (ms) => new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const whenLong = (ms) => new Date(ms).toLocaleString();

  function describe(state, entry) {
    if (state === 'reviewed') {
      return { text: `\u2713 Reviewed ${when(entry.markedAt)}`, title: `You marked this reviewed at ${whenLong(entry.markedAt)}. If anyone replies after that, it asks for attention again.`, button: 'Unmark', rest: true };
    }
    if (state === 'attention') {
      return { text: `\u25CF New reply since you reviewed (${when(entry.markedAt)})`, title: `You marked this reviewed at ${whenLong(entry.markedAt)}, and someone has replied since.`, button: 'Mark reviewed', rest: false };
    }
    return { text: '', title: '', button: 'Mark reviewed', rest: false };
  }

  function ensureRow(el, info, state, entry, lastReply) {
    const host = el.querySelector('[data-qa="message_content"]');
    if (!host) return;
    // With the aging counters script's row of pills on the message the row goes just above it (not
    // inside it: that script rewrites its row's contents every minute, which would wipe this one), and
    // otherwise at the end of the message.
    const badges = host.querySelector(`.${BADGES_CLASS}`) || el.querySelector(`.${BADGES_CLASS}`);
    const parent = badges ? badges.parentElement : host;
    const inPlace = (r) => r.parentElement === parent && (badges ? r.nextElementSibling === badges : true);
    const sig = `${info.key}|${state}|${entry ? entry.markedAt : ''}`;
    // Never more than one row per message: keep the first correct one and remove every other.
    const rows = Array.from(el.querySelectorAll(`.${ROW_CLASS}`));
    const keep = rows.find((r) => r.dataset.sig === sig && inPlace(r));
    rows.forEach((r) => { if (r !== keep) r.remove(); });
    if (keep) return;
    const d = describe(state, entry);
    const row = document.createElement('div');
    row.className = ROW_CLASS;
    row.dataset.sig = sig;
    row.dataset.state = state;
    row.setAttribute('data-stringify-ignore', 'true');
    if (d.text) {
      const text = document.createElement('span');
      text.className = 'prm-text';
      text.textContent = d.text;
      text.title = d.title;
      row.appendChild(text);
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = d.button;
    button.title = d.rest
      ? 'Remove the reviewed mark from this message.'
      : 'Remember that you have dealt with this message. If anyone replies after you press this, it asks for attention again.';
    button.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (d.rest) unmark(info.key);
      else mark(info.key, lastReplyNow(el, info));
      process();
    });
    // Keep the rest of the press away from Slack too: a Pins tab item reacts to the mouse and to Enter
    // and Space on its own.
    ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'dblclick'].forEach((type) => button.addEventListener(type, (e) => e.stopPropagation()));
    ['keydown', 'keyup'].forEach((type) => button.addEventListener(type, (e) => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }));
    row.appendChild(button);
    if (badges) parent.insertBefore(row, badges);
    else parent.appendChild(row);
    log('row', state, info.key);
  }

  // Read at the moment of the click, not when the row was drawn.
  const lastReplyNow = (el, info) => lastReplyOf(el, parseFloat(info.ts));

  /* ======================================================================
   * Scheduling and observation
   * ====================================================================== */
  let observer = null;
  let timer = null;

  function process() {
    clearTimeout(timer);
    timer = null;
    observer.disconnect(); // our own changes must not re-trigger us
    try {
      loadStore(); // another Slack tab may have changed it
      injectStyle();
      const marked = Array.from(document.querySelectorAll(INCOMING_SELECTOR));
      // A row on a message that is no longer highlighted for you goes.
      document.querySelectorAll(`.${ROW_CLASS}`).forEach((r) => { if (!r.closest(INCOMING_SELECTOR)) r.remove(); });
      let count = 0;
      marked.forEach((el) => {
        const info = messageInfo(el);
        if (!info) return;
        const lastReply = lastReplyOf(el, parseFloat(info.ts));
        ensureRow(el, info, stateOf(info.key, lastReply), store[info.key], lastReply);
        count++;
      });
      log(`rows on ${count} messages`);
    } catch (err) {
      console.error('[slack-code-review-message-reviewed-mark]', err);
    } finally {
      observe();
    }
  }

  function schedule() {
    if (timer !== null) return;
    timer = setTimeout(process, CONFIG.debounceMs);
  }

  function observe() {
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function registerMenu() {
    if (typeof GM_registerMenuCommand !== 'function' || !hasStorage) return;
    GM_registerMenuCommand('Forget all reviewed marks', () => {
      if (!confirm('Forget every message you marked reviewed?')) return;
      store = {};
      saveStore();
      schedule();
    });
  }

  function start() {
    loadStore();
    pruneStore();
    registerMenu();
    observer = new MutationObserver(schedule);
    observe();
    window.addEventListener('popstate', schedule);
    schedule();
    log('started');
  }

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
