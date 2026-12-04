// ==UserScript==
// @name         Slack pinned message aging counters
// @namespace    https://github.com/nevdelap
// @version      1.5.0
// @description  Shows "days since posted" and "days since last reply" badges under pinned messages in a configured channel.
// @match        https://app.slack.com/client/*
// @run-at       document-idle
// @homepageURL  https://github.com/nevdelap/tampermonkey-userscripts
// @updateURL    https://raw.githubusercontent.com/nevdelap/tampermonkey-userscripts/main/slack-code-review-message-aging.user.js
// @downloadURL  https://raw.githubusercontent.com/nevdelap/tampermonkey-userscripts/main/slack-code-review-message-aging.user.js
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
    // The script does nothing until a channel is set. The easiest way: open the channel in Slack,
    // then choose "Set this channel" from the Tampermonkey menu. That saves the IDs in Tampermonkey's
    // storage, which survives script updates and overrides workspaceId and channelId below.
    // Alternatively set channelId or channelName here (edits here are lost when the script updates).
    //
    // Channel name (without '#'). Used to recognise the channel from the page
    // title ("my-channel (Channel) - ...") when no channelId is configured.
    channelName: '',

    // Optional restrictions. Leave as '' to disable a restriction.
    // Both IDs appear in the URL: /client/<workspaceId>/<channelId>
    workspaceId: '',
    channelId: '',

    // Colour thresholds for the "posted" and "last reply" badges, in whole days.
    //   0 .. amberFromDays-1  -> green
    //   amberFromDays .. redFromDays-1 -> amber
    //   redFromDays and above -> red
    amberFromDays: 2,
    redFromDays: 4,

    // How often badges are recalculated as time passes (milliseconds).
    refreshIntervalMs: 60 * 1000,

    // Delay used to batch DOM changes before processing (milliseconds).
    debounceMs: 250,

    // Log decisions to the browser console (prefix "[pinned-message-counters]").
    debug: false,
  };

  /* ======================================================================
   * Saved channel (Tampermonkey storage). Survives script updates.
   * ====================================================================== */
  // The values written in CONFIG above, kept so "Clear saved channel" can restore them.
  const DEFAULT_CHANNEL = { workspaceId: CONFIG.workspaceId, channelId: CONFIG.channelId };

  const hasStorage = typeof GM_getValue === 'function' && typeof GM_setValue === 'function';

  function loadSavedChannel() {
    if (!hasStorage) return;
    const channelId = GM_getValue('channelId', '');
    if (!channelId) return;
    CONFIG.channelId = channelId;
    CONFIG.workspaceId = GM_getValue('workspaceId', CONFIG.workspaceId);
  }

  // Reads /client/<workspaceId>/<channelId> from the current URL.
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
      alert('Saved. Pinned messages in this channel will now show counters.');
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
   * Constants and helpers
   * ====================================================================== */
  const BADGE_CLASS = 'pma-badge';
  const STYLE_ID = 'pma-style';
  const HOUR_MS = 60 * 60 * 1000;
  const DAY_MS = 24 * HOUR_MS;

  const log = (...args) => { if (CONFIG.debug) console.debug('[pinned-message-counters]', ...args); };

  // Calendar days in local time: "Today" means since local midnight; 1 means yesterday, and so on.
  // Rounded because a day is 23 or 25 hours long across a daylight saving change.
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const calendarDays = (tsSeconds) => Math.max(0, Math.round(
    (startOfDay(new Date()) - startOfDay(new Date(tsSeconds * 1000))) / DAY_MS));
  const plural = (n) => `${n} day${n === 1 ? '' : 's'}`;
  const daysAgo = (n) => (n === 1 ? 'Yesterday' : `${plural(n)} ago`);
  // "12 minutes ago" / "just now" within the last hour (even across midnight), otherwise "Today"
  // (withTime adds the clock time).
  function recentOrToday(tsSeconds) {
    const minutes = Math.max(0, Math.floor((Date.now() - tsSeconds * 1000) / 60000));
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
    return 'Today';
  }

  // Local clock time as "h:mm AM/PM".
  function clockTime(tsSeconds) {
    const d = new Date(tsSeconds * 1000);
    const h = d.getHours();
    return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  }
  // True for events in the last hour, even across midnight (so 12:20 am still says "30 minutes ago" for 11:50 pm).
  const withinHour = (tsSeconds) => Date.now() - tsSeconds * 1000 < HOUR_MS;
  // Append the clock time when the event was more than an hour ago but still today or yesterday.
  // Older than that, the day count is enough.
  const withTime = (text, tsSeconds) => (
    !withinHour(tsSeconds) && calendarDays(tsSeconds) <= 1
      ? `${text} at ${clockTime(tsSeconds)}` : text);

  function isTargetChannel() {
    const m = location.pathname.match(/^\/client\/([^/]+)(?:\/([^/]+))?/);
    if (!m) return false;
    if (CONFIG.workspaceId && m[1] !== CONFIG.workspaceId) return false;
    if (CONFIG.channelId) return m[2] === CONFIG.channelId;
    if (!CONFIG.channelName) return false; // not configured
    // Slack prefixes the title with "* " (unread) or "!" (mentions), so strip those first.
    const title = document.title.replace(/^[*!\s]+/, '').toLowerCase();
    return title.startsWith(`${CONFIG.channelName.toLowerCase()} (`);
  }

  function colourFor(days) {
    if (days >= CONFIG.redFromDays) return 'red';
    if (days >= CONFIG.amberFromDays) return 'amber';
    return 'green';
  }

  /* ======================================================================
   * Styles. Backgrounds are translucent tints and text inherits Slack's own
   * colour, so the badges work in light and dark themes without detection.
   * ====================================================================== */
  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .${BADGE_CLASS} { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 2px; font-size: 12px; line-height: 18px; }
      .${BADGE_CLASS} .pma-pill { display: inline-flex; align-items: center; gap: 5px; padding: 0 8px; border-radius: 10px;
        border: 1px solid rgba(128,128,128,.4); background: rgba(128,128,128,.12); color: inherit; white-space: nowrap; }
      .${BADGE_CLASS} .pma-pill[data-tone="green"] { --pma-dot: #2eb67d; border-color: rgba(46,182,125,.8); background: rgba(46,182,125,.16); }
      .${BADGE_CLASS} .pma-pill[data-tone="amber"] { --pma-dot: #ecb22e; border-color: rgba(236,157,0,.9); background: rgba(236,157,0,.18); }
      .${BADGE_CLASS} .pma-pill[data-tone="red"]   { --pma-dot: #e01e5a; border-color: rgba(224,30,90,.85); background: rgba(224,30,90,.16); }
      .${BADGE_CLASS} .pma-pill[data-tone="unseen"] { border-color: #c4c4c4; background: #fff; color: #1d1c1d; }
      .${BADGE_CLASS} .pma-pill[data-tone="unseen"]::before { display: none; }
      .${BADGE_CLASS} .pma-pill[data-tone]::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--pma-dot); }
    `;
    document.head.appendChild(style);
  }

  /* ======================================================================
   * Badge rendering
   * ====================================================================== */
  // Tooltip for the "Not seen yet" pill.
  const HINT_NO_TIME = 'This message has replies, but Slack has not shown the time of the last one on the page yet. The script does not guess from the reply count.';

  function describe(postedTs, thread) {
    const posted = calendarDays(postedTs);
    const postedText = withTime(`Posted: ${posted === 0 ? 'Today' : daysAgo(posted)}`, postedTs);
    const postedTone = colourFor(posted);

    if (!thread) return { postedText, postedTone, replyText: null, tone: '' }; // Pins tab: posted age only

    if (!thread.hasReplies) {
      return {
        postedText,
        postedTone,
        replyText: posted === 0 ? 'No replies today' : posted === 1 ? 'No replies since yesterday' : `No replies for ${plural(posted)}`,
        tone: colourFor(posted),
      };
    }
    if (thread.lastReplyTs == null) return { postedText, postedTone, replyText: 'Not seen yet', tone: 'unseen', hint: HINT_NO_TIME };

    const since = calendarDays(thread.lastReplyTs);
    return {
      postedText,
      postedTone,
      replyText: withTime(`Last reply: ${since === 0 || withinHour(thread.lastReplyTs) ? recentOrToday(thread.lastReplyTs) : daysAgo(since)}`, thread.lastReplyTs),
      tone: colourFor(since),
    };
  }

  function makePill(text, tone, hint) {
    const el = document.createElement('span');
    el.className = 'pma-pill';
    el.textContent = text;
    if (tone) el.dataset.tone = tone;
    if (hint) el.title = hint;
    return el;
  }

  // Create or update the single badge in `host`, removing any duplicates.
  function upsertBadge(host, key, postedTs, thread) {
    const existing = host.querySelectorAll(`:scope > .${BADGE_CLASS}`);
    existing.forEach((el, i) => { if (i > 0) el.remove(); });
    let badge = existing[0];

    const { postedText, postedTone, replyText, tone, hint } = describe(postedTs, thread);
    const signature = `${key}|${postedText}|${postedTone}|${replyText || ''}|${tone}|${hint || ''}`;
    if (badge && badge.dataset.sig === signature && host.lastElementChild === badge) return;

    if (!badge) {
      badge = document.createElement('div');
      badge.className = BADGE_CLASS;
      badge.setAttribute('data-stringify-ignore', 'true'); // keep out of copied text
    }
    badge.dataset.sig = signature;
    badge.replaceChildren(makePill(postedText, postedTone));
    if (replyText) badge.appendChild(makePill(replyText, tone, hint));
    host.appendChild(badge); // (re)appends so the badge stays last, below the reply bar
  }

  function removeAllBadges(root = document) {
    root.querySelectorAll(`.${BADGE_CLASS}`).forEach((el) => el.remove());
  }

  /* ======================================================================
   * Reading Slack's DOM
   * ====================================================================== */
  function readThread(container) {
    const bar = container.querySelector('[data-qa="reply_bar"]');
    if (!bar) return { hasReplies: false, lastReplyTs: null };
    const last = bar.querySelector('[data-qa="reply_bar_hover_last_reply"][data-ts]');
    const ts = last ? parseFloat(last.getAttribute('data-ts')) : NaN;
    return { hasReplies: true, lastReplyTs: Number.isFinite(ts) ? ts : null };
  }

  function processMainList() {
    const pane = document.querySelector('[data-qa="message_pane"]');
    if (!pane) return 0;
    let count = 0;
    pane.querySelectorAll('[data-qa="message_container"]').forEach((container) => {
      const host = container.querySelector('[data-qa="message_content"]');
      const pinned = container.getAttribute('data-qa-label') === 'pinned'
        && container.getAttribute('data-qa-placeholder') !== 'true';
      if (!host) return;

      const ts = container.getAttribute('data-msg-ts');

      if (!pinned || !ts) {
        host.querySelectorAll(`:scope > .${BADGE_CLASS}`).forEach((el) => el.remove());
        return;
      }
      upsertBadge(host, ts, parseFloat(ts), readThread(container));
      count++;
    });
    return count;
  }

  // Pins tab: items are virtual-list items keyed by message ts, with no reply bar. Only the
  // posted age is shown, because reply data from elsewhere would go stale while the tab is open.
  function processPinsTab() {
    let count = 0;
    document.querySelectorAll('[data-qa="virtual-list-item"][data-item-key]').forEach((item) => {
      const key = item.getAttribute('data-item-key');
      if (!/^\d+\.\d+$/.test(key)) return;
      if (item.querySelector('[data-qa="message_container"]')) return; // main list handled elsewhere
      const host = item.querySelector('[data-qa="message_content"]');
      if (!host) return;
      upsertBadge(host, `pin:${key}`, parseFloat(key), null);
      count++;
    });
    return count;
  }

  /* ======================================================================
   * Scheduling and observation
   * ====================================================================== */
  let observer = null;
  let timer = null;

  function process() {
    clearTimeout(timer); // process() is also called from setInterval: don't orphan a pending debounce
    timer = null;
    // Disconnect while we write so our own edits can never re-trigger us.
    observer.disconnect();
    try {
      if (!isTargetChannel()) {
        removeAllBadges();
      } else {
        injectStyle();
        const a = processMainList();
        const b = processPinsTab();
        log(`processed: ${a} pinned in list, ${b} in Pins tab`);
      }
    } catch (err) {
      console.error('[pinned-message-counters]', err);
    } finally {
      observe();
    }
  }

  function schedule() {
    if (timer !== null) return;
    timer = setTimeout(process, CONFIG.debounceMs);
  }

  // Defence in depth: the observer is disconnected while we write, but ignore badge-only mutations anyway.
  function isOwnMutation(m) {
    const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
    return el !== null && el.closest(`.${BADGE_CLASS}`) !== null;
  }

  function observe() {
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function start() {
    loadSavedChannel();
    registerMenu();
    observer = new MutationObserver((mutations) => {
      if (mutations.every(isOwnMutation)) return;
      schedule();
    });
    observe();
    // Slack switches channels with pushState (no popstate), and the page title carries the channel
    // name, so also watch <title> (it is in <head>, outside the body observer).
    const titleEl = document.querySelector('title');
    if (titleEl) {
      new MutationObserver(schedule).observe(titleEl, { childList: true, characterData: true, subtree: true });
    }
    window.addEventListener('popstate', schedule);
    setInterval(process, CONFIG.refreshIntervalMs); // age counters as time passes
    schedule();
    if (!CONFIG.channelId && !CONFIG.channelName) {
      console.warn('[pinned-message-counters] No channel set. Open the channel and choose "Set this channel" in the Tampermonkey menu.');
    }
    log('started');
  }

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
