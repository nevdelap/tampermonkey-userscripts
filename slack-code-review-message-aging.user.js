// ==UserScript==
// @name         Slack pinned message aging counters
// @namespace    https://github.com/nevdelap
// @version      1.9.2
// @description  Shows "days since posted" and "days since last reply" badges under pinned messages in a configured channel.
// @match        https://app.slack.com/client/*
// @run-at       document-idle
// @homepageURL  https://github.com/nevdelaporg/tampermonkey-userscripts
// @updateURL    https://raw.githubusercontent.com/nevdelaporg/tampermonkey-userscripts/main/slack-code-review-message-aging.user.js
// @downloadURL  https://raw.githubusercontent.com/nevdelaporg/tampermonkey-userscripts/main/slack-code-review-message-aging.user.js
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

    // Count only working days in the day counts, so a message posted on Friday reads "Yesterday" on
    // Monday. Set skipWeekends or skipQueenslandHolidays to false to count those days again.
    skipWeekends: true,
    // Skip Queensland statewide public holidays. They are worked out in the script (no network), from
    // the rules at https://www.qld.gov.au/recreation/travel/holidays/public
    // Not included: the Brisbane-only Royal Queensland Show day and the part-day Christmas Eve holiday.
    // Add any other dates to skip (for example the Ekka day) as 'YYYY-MM-DD' strings.
    skipQueenslandHolidays: true,
    extraHolidays: [],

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

  const log = (...args) => { if (CONFIG.debug) console.debug('[pinned-message-counters]', ...args); };

  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  // Queensland statewide public holidays for a year, as 'YYYY-MM-DD' keys, following the Holidays Act
  // 1983 rules published by the Queensland Government:
  //   https://www.qld.gov.au/recreation/travel/holidays/public
  // The dates this produces were checked against that page for 2026 to 2029, including the weekend
  // dates it lists (Easter Saturday and Sunday, and a New Year's Day, Christmas Day, Boxing Day or
  // Anzac Day that falls on a weekend), so they are skipped even with skipWeekends turned off.
  const pad2 = (n) => String(n).padStart(2, '0');
  const dayKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

  function easterSunday(y) { // anonymous Gregorian algorithm
    const a = y % 19, b = Math.floor(y / 100), c = y % 100;
    const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    return new Date(y, month - 1, ((h + l - 7 * m + 114) % 31) + 1);
  }

  const holidayCache = new Map(); // year -> Set of day keys

  function queenslandHolidays(y) {
    if (holidayCache.has(y)) return holidayCache.get(y);
    const days = new Set();
    const add = (month, day, offset = 0) => days.add(dayKey(new Date(y, month, day + offset)));
    // The date itself if it is a weekday, otherwise moved forward by shiftSat or shiftSun days. With
    // alsoOnTheDay a weekend date is kept as well, because the official list names both days.
    const observed = (month, day, shiftSat, shiftSun, alsoOnTheDay = false) => {
      const dow = new Date(y, month, day).getDay();
      const shift = dow === 6 ? shiftSat : dow === 0 ? shiftSun : 0;
      add(month, day, shift);
      if (alsoOnTheDay && shift !== 0) add(month, day);
    };
    const firstMonday = (month) => {
      const first = new Date(y, month, 1).getDay();
      return 1 + ((8 - first) % 7);
    };

    observed(0, 1, 2, 1, true); // New Year's Day: Saturday -> also Monday 3rd, Sunday -> also Monday 2nd
    observed(0, 26, 2, 1);  // Australia Day: Saturday or Sunday -> following Monday
    const easter = easterSunday(y);
    for (const offset of [-2, -1, 0, 1]) { // Good Friday, Easter Saturday, Easter Sunday, Easter Monday
      days.add(dayKey(new Date(y, easter.getMonth(), easter.getDate() + offset)));
    }
    observed(3, 25, 0, 1);  // Anzac Day: Sunday -> Monday, Saturday has no extra day
    add(4, firstMonday(4)); // Labour Day: first Monday in May
    add(9, firstMonday(9)); // King's Birthday: first Monday in October
    observed(11, 25, 2, 2, true); // Christmas Day: Saturday -> also Monday 27th, Sunday -> also Tuesday 27th
    observed(11, 26, 2, 2, true); // Boxing Day: Saturday -> also Monday 28th, Sunday -> also Tuesday 28th

    holidayCache.set(y, days);
    return days;
  }

  function isSkippedHoliday(d) {
    if (CONFIG.extraHolidays.includes(dayKey(d))) return true;
    return CONFIG.skipQueenslandHolidays && queenslandHolidays(d.getFullYear()).has(dayKey(d));
  }

  // Age in days, in local time. 0 means "Today" (since local midnight). Otherwise it is the number of
  // days from the day of the event up to, but not including, today, leaving out weekends and Queensland
  // public holidays (see CONFIG). It is never less than 1 for an earlier day, so a Saturday post seen on Monday
  // reads "Yesterday", not "Today". Days are stepped with setDate, which is safe across daylight saving.
  function ageInDays(tsSeconds) {
    const from = startOfDay(new Date(tsSeconds * 1000));
    const to = startOfDay(new Date());
    if (to <= from) return 0;
    let n = 0;
    for (const d = new Date(from); d < to; d.setDate(d.getDate() + 1)) {
      const weekday = d.getDay();
      const weekend = weekday === 0 || weekday === 6;
      if (CONFIG.skipWeekends && weekend) continue;
      if (isSkippedHoliday(d)) continue;
      n++;
    }
    return Math.max(1, n);
  }
  // "N days", or "N working days" when a skipped weekend or public holiday sits inside the span, so the
  // number is smaller than the calendar days that have passed.
  const calendarDays = (tsSeconds) => Math.round(
    (startOfDay(new Date()) - startOfDay(new Date(tsSeconds * 1000))) / 86400000);
  const plural = (n, tsSeconds) => `${n} ${tsSeconds !== undefined && calendarDays(tsSeconds) > n ? 'working day' : 'day'}${n === 1 ? '' : 's'}`;
  // True when the event was on the calendar day before today.
  function isCalendarYesterday(tsSeconds) {
    const yesterday = startOfDay(new Date());
    yesterday.setDate(yesterday.getDate() - 1);
    return startOfDay(new Date(tsSeconds * 1000)).getTime() === yesterday.getTime();
  }
  // The previous working day reads "Yesterday", unless a weekend or holiday sits between it and today
  // (so yesterday was not that day), in which case it reads as the weekday name, e.g. "Friday".
  // The weekday name is always English (Australian), like the rest of the badge text, whatever the
  // browser's language is. `lower` gives "yesterday" for use mid-sentence.
  const weekdayName = (tsSeconds) => new Date(tsSeconds * 1000).toLocaleDateString('en-AU', { weekday: 'long' });
  const previousDayLabel = (tsSeconds, lower = false) => (isCalendarYesterday(tsSeconds)
    ? (lower ? 'yesterday' : 'Yesterday') : weekdayName(tsSeconds));
  const daysAgo = (n, tsSeconds) => (n === 1 ? previousDayLabel(tsSeconds) : `${plural(n, tsSeconds)} ago`);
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
  const withTime = (text, tsSeconds, days) => (
    !withinHour(tsSeconds) && days <= 1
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
    const posted = ageInDays(postedTs);
    const postedText = withTime(`Posted: ${posted === 0 ? 'Today' : daysAgo(posted, postedTs)}`, postedTs, posted);
    const postedTone = colourFor(posted);

    if (!thread) return { postedText, postedTone, replyText: null, tone: '' }; // Pins tab: posted age only

    if (!thread.hasReplies) {
      return {
        postedText,
        postedTone,
        replyText: posted === 0 ? 'No replies today' : posted === 1 ? `No replies since ${previousDayLabel(postedTs, true)}` : `No replies for ${plural(posted, postedTs)}`,
        tone: colourFor(posted),
      };
    }
    if (thread.lastReplyTs == null) return { postedText, postedTone, replyText: 'Not seen yet', tone: 'unseen', hint: HINT_NO_TIME };

    const since = ageInDays(thread.lastReplyTs);
    return {
      postedText,
      postedTone,
      replyText: withTime(`Last reply: ${since === 0 || withinHour(thread.lastReplyTs) ? recentOrToday(thread.lastReplyTs) : daysAgo(since, thread.lastReplyTs)}`, thread.lastReplyTs, since),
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

  const THREADS_VIEW = '[data-qa="threads_view"]';
  // The Threads view has no data-qa-label, but gives a pinned message a class.
  const isPinnedContainer = (c) => (c.getAttribute('data-qa-label') === 'pinned'
    || c.classList.contains('c-message_kit__background--labels--pinned'))
    && c.getAttribute('data-qa-placeholder') !== 'true';

  function removeAllBadges(root = document) {
    // The Threads view is handled on its own, whatever the page address says.
    root.querySelectorAll(`.${BADGE_CLASS}`).forEach((el) => { if (!el.closest(THREADS_VIEW)) el.remove(); });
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
      const pinned = isPinnedContainer(container);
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

  // Open thread panel (`threads_flexpane`): it shows the pinned root message as a message container
  // with the replies below it as further containers (no reply bar). The last reply is the newest
  // container in the panel, so the search never leaves the panel and cannot pick up main-list
  // messages or Pins tab items. If no replies are rendered, only the Posted pill is shown.
  function processThreadPane() {
    let count = 0;
    document.querySelectorAll('[data-qa="threads_flexpane"]').forEach((panel) => {
      const all = panel.querySelectorAll('[data-qa="message_container"][data-msg-ts]');
      all.forEach((container) => {
        const host = container.querySelector('[data-qa="message_content"]');
        if (!host) return;
        const ts = container.getAttribute('data-msg-ts');
        const pinned = isPinnedContainer(container);
        if (!pinned) {
          host.querySelectorAll(`:scope > .${BADGE_CLASS}`).forEach((el) => el.remove());
          return;
        }
        const rootTs = parseFloat(ts);
        let lastReplyTs = null;
        all.forEach((o) => {
          const t = parseFloat(o.getAttribute('data-msg-ts'));
          if (t > rootTs && (lastReplyTs === null || t > lastReplyTs)) lastReplyTs = t;
        });
        upsertBadge(host, `thread:${ts}`, rootTs, lastReplyTs === null ? null : { hasReplies: true, lastReplyTs });
        count++;
      });
    });
    return count;
  }

  // Threads view: the root of each thread, when it is pinned and in the saved channel. The channel
  // comes from the message (data-msg-channel-id), because the page address has none. The thread's
  // replies are the other messages in the same list item, so the last reply is the newest of those.
  function processThreadsView() {
    const view = document.querySelector(THREADS_VIEW);
    if (!view) return 0;
    const wsMatch = location.pathname.match(/^\/client\/([^/]+)/);
    const inWorkspace = !!wsMatch && (!CONFIG.workspaceId || wsMatch[1] === CONFIG.workspaceId);
    let count = 0;
    view.querySelectorAll('[data-qa="message_container"].p-threads_view_root').forEach((container) => {
      const host = container.querySelector('[data-qa="message_content"]');
      const ts = container.getAttribute('data-msg-ts');
      if (!host || !ts) return;
      const wanted = inWorkspace && CONFIG.channelId && isPinnedContainer(container)
        && container.getAttribute('data-msg-channel-id') === CONFIG.channelId;
      if (!wanted) {
        host.querySelectorAll(`:scope > .${BADGE_CLASS}`).forEach((el) => el.remove());
        return;
      }
      const rootTs = parseFloat(ts);
      const item = container.closest('[data-qa="virtual-list-item"]'); // the thread's root and replies are in one list item
      let lastReplyTs = null;
      if (item) item.querySelectorAll('[data-qa="message_container"].p-threads_view_reply[data-msg-ts]').forEach((o) => {
        const t = parseFloat(o.getAttribute('data-msg-ts'));
        if (t > rootTs && (lastReplyTs === null || t > lastReplyTs)) lastReplyTs = t;
      });
      upsertBadge(host, `threads-view:${ts}`, rootTs, lastReplyTs === null ? null : { hasReplies: true, lastReplyTs });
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
      // Newer pins are keyed by the bare ts, older ones by "<channelId>-<ts>".
      const m = key.match(/^(?:([A-Z0-9]+)-)?(\d+\.\d+)$/);
      if (!m || (m[1] && CONFIG.channelId && m[1] !== CONFIG.channelId)) return; // another channel's item
      if (item.querySelector('[data-qa="message_container"]')) return; // main list handled elsewhere
      const host = item.querySelector('[data-qa="message_content"]');
      if (!host) return;
      upsertBadge(host, `pin:${m[2]}`, parseFloat(m[2]), null);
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
        const c = processThreadPane();
        log(`processed: ${a} pinned in list, ${b} in Pins tab, ${c} in thread pane`);
      }
      if (document.querySelector(THREADS_VIEW)) {
        injectStyle();
        log(`processed: ${processThreadsView()} pinned in Threads view`);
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
