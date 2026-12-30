// ==UserScript==
// @name         Slack highlight pinned reviews waiting for you
// @namespace    https://github.com/nevdelap
// @version      1.3.2
// @description  Outlines pinned messages in a configured channel: blue when someone else asks you to review, red when you posted them.
// @match        https://app.slack.com/client/*
// @run-at       document-idle
// @homepageURL  https://github.com/nevdelap/tampermonkey-userscripts
// @updateURL    https://raw.githubusercontent.com/nevdelap/tampermonkey-userscripts/main/slack-code-review-message-current-users-incoming-highlight.user.js
// @downloadURL  https://raw.githubusercontent.com/nevdelap/tampermonkey-userscripts/main/slack-code-review-message-current-users-incoming-highlight.user.js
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
    // The script does nothing until a channel is set. Open the channel in Slack, then choose
    // "Set this channel" from the Tampermonkey menu. That saves the IDs in Tampermonkey's storage,
    // which survives script updates and overrides workspaceId and channelId below.
    channelName: '',
    workspaceId: '',
    channelId: '',

    // Who you are is read from the Slack session in this browser (your member ID), so nothing needs
    // setting for it to work for whoever is logged in. These are only extras:
    //   myUserIds: member IDs (U…) that also count as you.
    //   myNames: names as they read in a mention, without the "@", in any letter case, for mentions
    //   that carry no ID. Add the name Slack shows beside your own messages too (for example your
    //   full name), so that your own messages are recognised.
    myUserIds: [],
    myNames: [],

    // Pinned messages you posted yourself are outlined in red. false leaves them plain.
    highlightOwn: true,

    debounceMs: 250,
    debug: false,
  };

  /* ======================================================================
   * Saved channel (Tampermonkey storage). Survives script updates.
   * ====================================================================== */
  const DEFAULT_CHANNEL = { workspaceId: CONFIG.workspaceId, channelId: CONFIG.channelId };
  const hasStorage = typeof GM_getValue === 'function' && typeof GM_setValue === 'function';

  function loadSavedChannel() {
    if (!hasStorage) return;
    const channelId = GM_getValue('channelId', '');
    if (!channelId) return;
    CONFIG.channelId = channelId;
    CONFIG.workspaceId = GM_getValue('workspaceId', CONFIG.workspaceId);
  }

  function currentChannelFromUrl() {
    const m = location.pathname.match(/^\/client\/([^/]+)\/([^/]+)/);
    return m ? { workspaceId: m[1], channelId: m[2] } : null;
  }

  function registerMenu() {
    if (typeof GM_registerMenuCommand !== 'function' || !hasStorage) return;
    GM_registerMenuCommand('Set this channel', () => {
      const here = currentChannelFromUrl();
      if (!here) {
        alert('Open the channel in Slack first, then choose "Set this channel" again.');
        return;
      }
      GM_setValue('workspaceId', here.workspaceId);
      GM_setValue('channelId', here.channelId);
      CONFIG.workspaceId = here.workspaceId;
      CONFIG.channelId = here.channelId;
      schedule();
      alert('Saved. Pinned messages in this channel that ask you to review will now be highlighted.');
    });
    GM_registerMenuCommand('Clear saved channel', () => {
      GM_setValue('workspaceId', '');
      GM_setValue('channelId', '');
      CONFIG.workspaceId = DEFAULT_CHANNEL.workspaceId;
      CONFIG.channelId = DEFAULT_CHANNEL.channelId;
      schedule();
      alert('Cleared. The script uses the CONFIG values in the script again.');
    });
  }

  /* ======================================================================
   * Helpers
   * ====================================================================== */
  // An attribute, not a class: Slack rewrites the class of its own elements when it redraws them.
  const MARK_ATTR = 'data-phn-incoming'; // its value is INCOMING (mentions you) or OWN (you posted it)
  const INCOMING = 'incoming';
  const OWN = 'own';
  const ABOVE_ATTR = 'data-phn-above'; // touches a highlighted message above
  const STATIC_ATTR = 'data-phn-static'; // not positioned by Slack, so the overlay needs it positioned
  const BELOW_ATTR = 'data-phn-below'; // touches a highlighted message below
  const READY_ATTR = 'data-phn-ready'; // the layout around it has settled, so its line can show
  const STYLE_ID = 'phn-style';
  const BADGES_CLASS = 'pma-badge'; // the row the aging counters script draws
  const log = (...args) => { if (CONFIG.debug) console.debug('[slack-code-review-message-current-users-incoming-highlight]', ...args); };

  function isTargetChannel() {
    const m = location.pathname.match(/^\/client\/([^/]+)(?:\/([^/]+))?/);
    if (!m) return false;
    if (CONFIG.workspaceId && m[1] !== CONFIG.workspaceId) return false;
    if (CONFIG.channelId) return m[2] === CONFIG.channelId;
    if (!CONFIG.channelName) return false;
    const title = document.title.replace(/^[*!\s]+/, '').toLowerCase();
    return title.startsWith(`${CONFIG.channelName.toLowerCase()} (`);
  }

  // A plain blue line (red for your own), which shows on light and dark themes.
  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      /* The line is an overlay on top of the message, because Slack's own message elements cover a line drawn
         by the message itself at its left and right edges. z-index 0 keeps it over the message but under the hover toolbar (z-index 1). */
      [${MARK_ATTR}]::after { content: ""; position: absolute; inset: 0; z-index: 0; pointer-events: none; box-sizing: border-box;
        border: 2px solid #1d9bd1; border-radius: 8px; opacity: 1; transition: opacity 250ms ease-in; }
      [${MARK_ATTR}="${OWN}"]::after { border-color: #e01e5a; }
      /* Invisible until the layout has settled, so two touching messages are never drawn with a line each (a double line) before they are joined. It then fades in. */
      [${MARK_ATTR}]:not([${READY_ATTR}])::after { opacity: 0; transition: none; }
      @media (prefers-reduced-motion: reduce) { [${MARK_ATTR}]::after { transition: none; } }
      :where([${STATIC_ATTR}]) { position: relative; } /* :where() so Slack's own positioning rules win */
      /* The message list and the open thread panel give the aging badges no room below them, so the line would touch the pills. (The Pins tab has room.) */
      :is([data-qa="message_pane"], [data-qa="threads_flexpane"], [data-qa="threads_view"]) [${MARK_ATTR}][data-qa="message_container"] .${BADGES_CLASS} { padding-bottom: 6px; }
      /* A message touching a highlighted one above it leaves out its top line, so the two share the line below the upper one. */
      [${MARK_ATTR}][${ABOVE_ATTR}]::after { border-top-width: 0; border-top-left-radius: 0; border-top-right-radius: 0; }
      [${MARK_ATTR}][${BELOW_ATTR}]::after { border-bottom-left-radius: 0; border-bottom-right-radius: 0; }
    `;
    document.head.appendChild(style);
  }

  /* ======================================================================
   * Reading Slack's DOM
   * ====================================================================== */
  const MENTION_SELECTOR = '.c-member_slug, [data-stringify-type="mention"], [data-member-id]';
  const SENDER_SELECTOR = '[data-qa="message_sender_name"], [data-qa="message_sender"]';
  // Things that carry a member ID without being a mention in the message text.
  const NOT_A_MENTION = [
    '[data-qa="reply_bar"]', '.c-avatar', '.c-message_kit__gutter__left', SENDER_SELECTOR,
    '[data-qa*="reaction"]', '[role="tooltip"]', '[data-qa*="attachment"]',
  ].join(', ');

  const myNames = () => CONFIG.myNames.map((n) => n.trim().replace(/^@/, '').toLowerCase()).filter(Boolean);
  const nameOf = (el) => (el.getAttribute('data-stringify-text') || el.textContent || '')
    .trim().replace(/^@/, '').toLowerCase();
  const idOf = (el) => el.getAttribute('data-member-id') || el.getAttribute('data-user-id') || '';

  // Your member ID, from the session the Slack web client keeps in localStorage ("localConfig_v2"),
  // the same place the management script reads its token from. Nothing is sent anywhere. Not found
  // is remembered for 30 seconds per workspace, with one warning.
  const ID_RETRY_MS = 30000; // wait before looking again after not finding it
  const sessionIds = new Map(); // workspace ID in the URL -> { id, at }
  let warnedNoId = false;
  function mySessionUserId() {
    const wsId = (location.pathname.match(/^\/client\/([^/]+)/) || [])[1] || '';
    const known = sessionIds.get(wsId);
    if (known && (known.id || Date.now() - known.at < ID_RETRY_MS)) return known.id;
    let id = '';
    try {
      const teams = JSON.parse(localStorage.getItem('localConfig_v2') || '{}').teams || {};
      const all = Object.values(teams).filter((t) => t && typeof t === 'object');
      const team = teams[wsId] || all.find((t) => t.enterprise_id === wsId || t.id === wsId) || (all.length === 1 ? all[0] : null);
      id = (team && (team.user_id || team.userId)) || '';
    } catch (err) { /* leave it empty */ }
    sessionIds.set(wsId, { id, at: Date.now() });
    if (!id && !warnedNoId) {
      warnedNoId = true;
      console.warn('[slack-code-review-message-current-users-incoming-highlight] Could not read your member ID from the Slack session. Add it to myUserIds (and your name to myNames) in CONFIG.');
    }
    return id;
  }

  const myIds = () => [mySessionUserId(), ...CONFIG.myUserIds].filter(Boolean);

  // True when this mention element is you: by member ID, or by name when the mention has no ID.
  function isMe(mention, names, ids) {
    const id = idOf(mention);
    if (id) return ids.includes(id);
    return names.includes(nameOf(mention));
  }

  // True when `host` (a message's content) mentions you in the message text.
  function mentionsMe(host) {
    const names = myNames();
    const ids = myIds();
    return [...host.querySelectorAll(MENTION_SELECTOR)].some((el) => !el.closest(NOT_A_MENTION) && isMe(el, names, ids));
  }

  // The sender elements of a message, leaving out a quoted or shared message inside it (that one is
  // someone else's message).
  const sendersOf = (container) => [...container.querySelectorAll(SENDER_SELECTOR)].filter((el) => !el.closest('[data-qa*="attachment"]'));

  // Slack leaves the sender out of a message that continues a run of messages from one person, so the
  // author is the one shown on the nearest message above that has one. Only in the message list and the
  // thread panel, and only through messages drawn in them: if the run starts above what is drawn, nothing
  // is known. A placeholder in between stops the search.
  function senderContainer(container) {
    if (sendersOf(container).length) return container;
    if (container.getAttribute('data-qa') !== 'message_container') return null;
    const scope = container.closest(PANE_SELECTOR);
    if (!scope || scope.matches(THREADS_VIEW)) return null; // the Threads view mixes many threads in one list
    const all = [...scope.querySelectorAll('[data-qa="message_container"]')];
    for (let i = all.indexOf(container) - 1; i >= 0; i--) {
      if (all[i].getAttribute('data-qa-placeholder') === 'true') return null;
      if (sendersOf(all[i]).length) return all[i];
    }
    return null;
  }

  // True when the message's sender is you, by member ID or by the name Slack shows.
  function isOwn(container) {
    const owner = senderContainer(container);
    if (!owner) return false;
    const names = myNames();
    const ids = myIds();
    return sendersOf(owner).some((el) => {
      const id = idOf(el) || el.getAttribute('data-message-sender') || '';
      return id ? ids.includes(id) : names.includes(nameOf(el));
    });
  }

  const ALL_ATTRS = [MARK_ATTR, ABOVE_ATTR, BELOW_ATTR, STATIC_ATTR, READY_ATTR];
  const unmark = (el) => {
    if (!el.hasAttribute(MARK_ATTR)) return;
    if (el.getAttribute(STATIC_ATTR) === 'inline') el.style.removeProperty('position');
    ALL_ATTRS.forEach((a) => el.removeAttribute(a));
  };

  // Marks `target` red when you posted the message, blue when someone else's message mentions you,
  // otherwise clears the mark. Yours wins when both are true, and with highlightOwn off yours is plain.
  function apply(target, host, container) {
    const mine = isOwn(container);
    const kind = mine ? (CONFIG.highlightOwn ? OWN : '') : (mentionsMe(host) ? INCOMING : '');
    const hit = kind !== '';
    if (hit) {
      if (target.getAttribute(MARK_ATTR) !== kind) target.setAttribute(MARK_ATTR, kind);
      if (getComputedStyle(target).position === 'static') {
        target.setAttribute(STATIC_ATTR, 'true');
        // The attribute rule is weak (so Slack's own rules win). If Slack sets static itself, this inline value wins.
        if (getComputedStyle(target).position === 'static') {
          target.style.position = 'relative';
          target.setAttribute(STATIC_ATTR, 'inline'); // so unmark knows the inline value is ours
        }
      }
    } else if (target.hasAttribute(MARK_ATTR)) {
      unmark(target);
    }
    return hit ? 1 : 0;
  }

  const THREADS_VIEW = '[data-qa="threads_view"]';
  // The Threads view has no data-qa-label, but gives a pinned message a class.
  const isPinned = (c) => (c.getAttribute('data-qa-label') === 'pinned'
    || c.classList.contains('c-message_kit__background--labels--pinned'))
    && c.getAttribute('data-qa-placeholder') !== 'true';

  function processContainers(root, accept = () => true) {
    let count = 0;
    root.querySelectorAll('[data-qa="message_container"]').forEach((container) => {
      const host = container.querySelector('[data-qa="message_content"]');
      if (!host) { unmark(container); return; }
      if (!accept(container) || !isPinned(container) || !container.getAttribute('data-msg-ts')) {
        unmark(container);
        return;
      }
      count += apply(container, host, container);
    });
    return count;
  }

  function processMainList() {
    const pane = document.querySelector('[data-qa="message_pane"]');
    return pane ? processContainers(pane) : 0;
  }

  // Open thread panel: it shows the pinned root message as a message container.
  function processThreadPane() {
    let count = 0;
    document.querySelectorAll('[data-qa="threads_flexpane"]').forEach((panel) => { count += processContainers(panel); });
    return count;
  }

  // Threads view: the root of each thread (not its replies), when it is in the saved channel. The
  // channel comes from the message itself, because the page address has none.
  function processThreadsView() {
    const view = document.querySelector(THREADS_VIEW);
    if (!view) return 0;
    const wsMatch = location.pathname.match(/^\/client\/([^/]+)/);
    const inWorkspace = !!wsMatch && (!CONFIG.workspaceId || wsMatch[1] === CONFIG.workspaceId);
    return processContainers(view, (c) => inWorkspace && !!CONFIG.channelId
      && c.classList.contains('p-threads_view_root') && c.getAttribute('data-msg-channel-id') === CONFIG.channelId);
  }

  // Pins tab: every item in it is pinned, keyed by "<ts>" or "<channelId>-<ts>".
  function processPinsTab() {
    let count = 0;
    document.querySelectorAll('[data-qa="virtual-list-item"][data-item-key]').forEach((item) => {
      const m = item.getAttribute('data-item-key').match(/^(?:([A-Z0-9]+)-)?(\d+\.\d+)$/);
      if (!m || (m[1] && CONFIG.channelId && m[1] !== CONFIG.channelId)) { unmark(item); return; }
      if (item.querySelector('[data-qa="message_container"]')) { unmark(item); return; } // main list handled elsewhere
      const host = item.querySelector('[data-qa="message_content"]');
      if (!host) { unmark(item); return; }
      count += apply(item, host, item);
    });
    return count;
  }

  // Marks highlighted messages that touch another highlighted message, so the shared edge is drawn
  // once. The line is drawn inside each message (an outline outside it is clipped by Slack's list).
  const PANE_SELECTOR = `[data-qa="message_pane"], [data-qa="threads_flexpane"], ${THREADS_VIEW}`; // none for the Pins tab
  function joinNeighbours() {
    const marked = [...document.querySelectorAll(`[${MARK_ATTR}]`)];
    marked.forEach((el) => { el.removeAttribute(ABOVE_ATTR); el.removeAttribute(BELOW_ATTR); });
    const boxes = marked.map((el) => ({ el, r: el.getBoundingClientRect(), pane: el.closest(PANE_SELECTOR) }));
    for (const lower of boxes) {
      const upper = boxes.find((o) => o !== lower
        && Math.abs(o.r.bottom - lower.r.top) <= 2
        && o.pane === lower.pane // not a list message with a pane item beside it
        && o.el.getAttribute(MARK_ATTR) === lower.el.getAttribute(MARK_ATTR) // two colours do not share a line
        && o.r.left < lower.r.right && o.r.right > lower.r.left);
      if (!upper) continue;
      lower.el.setAttribute(ABOVE_ATTR, 'true');
      upper.el.setAttribute(BELOW_ATTR, 'true');
    }
  }

  // Slack lays rows out again after a pass (images load, the badge row grows), which is a style change
  // the observer does not see, so the shared edges are worked out once more shortly afterwards.
  let followUp = null;
  function joinLater() {
    clearTimeout(followUp);
    if (!document.querySelector(`[${MARK_ATTR}]`)) return;
    followUp = setTimeout(() => {
      observer.disconnect();
      try { if (isTargetChannel() || document.querySelector(THREADS_VIEW)) joinNeighbours(); } finally { observe(); }
    }, 600);
  }

  // A new highlight stays hidden until the layout has stopped moving: when a channel loads, Slack is
  // still placing list items and the aging pills still change heights, so two messages that will touch
  // are not touching yet, and would each show a full line (a double line) until they are joined. The
  // shared edges are worked out every SETTLE_TICK_MS, and the lines show once two ticks in a row see
  // every highlighted message in the same place, or after SETTLE_MAX_MS whatever happens.
  const SETTLE_TICK_MS = 100;
  const SETTLE_MAX_MS = 1500;
  const UNREADY = `[${MARK_ATTR}]:not([${READY_ATTR}])`;
  let settleTimer = null;
  let settleSince = 0;
  let lastLayout = '';

  // Each highlighted message's size and its gap to the one before it in the same pane. Scrolling moves
  // every message by the same amount and changes none of these, so it does not count as "still moving".
  function layoutOfMarked() {
    const previous = new Map(); // pane -> rect of the last highlighted message seen in it
    return [...document.querySelectorAll(`[${MARK_ATTR}]`)].map((el) => {
      const r = el.getBoundingClientRect();
      const pane = el.closest(PANE_SELECTOR);
      const before = previous.get(pane);
      previous.set(pane, r);
      return [r.width, r.height, before ? r.top - before.bottom : 'first'].map((v) => (typeof v === 'number' ? Math.round(v) : v)).join(',');
    }).join(';');
  }

  // If anything goes wrong in working out the shared edges, the outlines show rather than stay hidden.
  const showAll = () => document.querySelectorAll(UNREADY).forEach((el) => el.setAttribute(READY_ATTR, 'true'));

  function settleTick() {
    settleTimer = null;
    if (!document.querySelector(UNREADY)) return;
    observer.disconnect();
    try {
      joinNeighbours();
      const layout = layoutOfMarked();
      if (layout === lastLayout || Date.now() - settleSince > SETTLE_MAX_MS) showAll();
      lastLayout = layout;
    } catch (err) {
      console.error('[slack-code-review-message-current-users-incoming-highlight]', err);
      showAll();
    } finally { observe(); }
    if (document.querySelector(UNREADY)) settleTimer = setTimeout(settleTick, SETTLE_TICK_MS);
  }

  function settleSoon() {
    if (settleTimer !== null || !document.querySelector(UNREADY)) return;
    settleSince = Date.now();
    lastLayout = '';
    settleTimer = setTimeout(settleTick, SETTLE_TICK_MS);
  }

  function clearAll() {
    // The Threads view is handled on its own, whatever the page address says.
    document.querySelectorAll(`[${MARK_ATTR}]`).forEach((el) => { if (!el.closest(THREADS_VIEW)) unmark(el); });
  }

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
      let counts = '';
      if (!isTargetChannel()) {
        clearAll();
      } else {
        injectStyle();
        counts = `${processMainList()} in list, ${processPinsTab()} in Pins tab, ${processThreadPane()} in thread pane`;
      }
      if (document.querySelector(THREADS_VIEW)) {
        injectStyle();
        counts += ` ${processThreadsView()} in Threads view`;
      }
      joinNeighbours();
      joinLater();
      settleSoon();
      log(`highlighted: ${counts}`);
    } catch (err) {
      console.error('[slack-code-review-message-current-users-incoming-highlight]', err);
      showAll();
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

  function start() {
    loadSavedChannel();
    registerMenu();
    observer = new MutationObserver(schedule);
    observe();
    const titleEl = document.querySelector('title');
    if (titleEl) {
      new MutationObserver(schedule).observe(titleEl, { childList: true, characterData: true, subtree: true });
    }
    window.addEventListener('popstate', schedule);
    window.addEventListener('resize', schedule);
    schedule();
    if (!CONFIG.channelId && !CONFIG.channelName) {
      console.warn('[slack-code-review-message-current-users-incoming-highlight] No channel set. Open the channel and choose "Set this channel" in the Tampermonkey menu.');
    }
    log('started');
  }

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
