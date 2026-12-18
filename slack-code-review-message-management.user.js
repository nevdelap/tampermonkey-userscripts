// ==UserScript==
// @name         Slack code review message management
// @namespace    https://github.com/nevdelap
// @version      1.2.2
// @description  Adds "Complete" to your pinned messages in a configured channel (unpins, one bold "Merged. :thin-tick:", adds :tickdone:) and "In Review" to your unpinned messages with Gerrit or GitHub links (pins, bolds the subject line, adds :waiting-for-review: after the links, removes :tickdone:).
// @match        https://app.slack.com/client/*
// @run-at       document-idle
// @homepageURL  https://github.com/nevdelap/tampermonkey-userscripts
// @updateURL    https://raw.githubusercontent.com/nevdelap/tampermonkey-userscripts/main/slack-code-review-message-management.user.js
// @downloadURL  https://raw.githubusercontent.com/nevdelap/tampermonkey-userscripts/main/slack-code-review-message-management.user.js
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @connect      slack.com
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

    // Emoji that mean "waiting for review". Each one in the message is replaced by `replacement`.
    waitingEmojiNames: ['waiting-for-review', 'zany_face'], // :zany_face: is the unicode 🤪
    waitingUnicode: ['🤪'],

    // The message text that takes the place of each waiting emoji: text, then an emoji.
    replacementText: 'Merged.', // shown in bold, followed by a space and the emoji
    replacementEmoji: 'thin-tick',

    // Reaction added to the message.
    doneReaction: 'tickdone',

    // "In Review" button on unpinned messages: pins the message and adds :waiting-for-review: after
    // every link whose host matches one of these patterns (unless it already has one). The button only
    // shows on messages that have such a link. Gerrit hosts are named gerrit.<something>, as in the
    // other scripts in this repository.
    reviewLinkHosts: [/^github\.com$/i, /^gerrit\./i],
    pinButtonLabel: 'In Review',
    // Beside a link that was completed on its own: puts the waiting emoji back for that link ("Review 2").
    linkReviewLabel: 'Review',
    waitingEmoji: 'waiting-for-review',

    // Only messages posted in the last this-many days get buttons.
    maxAgeDays: 14,

    buttonLabel: 'Complete',
    // Ask "OK?" before doing anything.
    confirmFirst: false,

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
      alert('Saved. Your messages in this channel will now have Complete and In Review buttons.');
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
  const ACTIONS_CLASS = 'pmm-actions';
  const STYLE_ID = 'pmm-style';
  const CYCLE_CLASS = 'pmm-cycle';
  const INLINE_CLASS = 'pmm-inline';
  const BUSY_CLASS = 'pmm-busy';
  const BADGES_CLASS = 'pma-badge'; // the row the aging counters script draws
  const log = (...args) => { if (CONFIG.debug) console.debug('[pinned-message-merged]', ...args); };

  function isTargetChannel() {
    const m = location.pathname.match(/^\/client\/([^/]+)(?:\/([^/]+))?/);
    if (!m) return false;
    if (CONFIG.workspaceId && m[1] !== CONFIG.workspaceId) return false;
    if (CONFIG.channelId) return m[2] === CONFIG.channelId;
    if (!CONFIG.channelName) return false;
    const title = document.title.replace(/^[*!\s]+/, '').toLowerCase();
    return title.startsWith(`${CONFIG.channelName.toLowerCase()} (`);
  }

  // The channel ID of the page, for API calls (the URL always has it, even when matching by name).
  const pageChannelId = () => (location.pathname.match(/^\/client\/[^/]+\/([^/]+)/) || [])[1] || '';

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .${ACTIONS_CLASS} { display: flex; gap: 6px; margin: 4px 0 2px; }
      .${ACTIONS_CLASS}.${INLINE_CLASS} { display: inline-flex; align-self: center; vertical-align: middle; margin: 0; }
      .${ACTIONS_CLASS} button { cursor: pointer; padding: 0 9px; border-radius: 4px; font: inherit; font-size: 12px;
        font-weight: 400; line-height: 18px; color: inherit; border: 1px solid rgba(128,128,128,.7);
        background: rgba(128,128,128,.14); box-shadow: 0 1px 1px rgba(0,0,0,.18); }
      .${ACTIONS_CLASS} button:hover { background: rgba(128,128,128,.3); }
      .${ACTIONS_CLASS} button:active { box-shadow: none; transform: translateY(1px); }
      .${ACTIONS_CLASS} button:focus-visible { outline: 2px solid #1d9bd1; outline-offset: 1px; }
      .${ACTIONS_CLASS}[data-kind="merged"] button { background: #007a5a; border-color: #007a5a; color: #fff; }
      .${ACTIONS_CLASS}[data-kind="merged"] button:hover { background: #148567; }
      .${ACTIONS_CLASS}[data-kind="merged"] button[data-action="review"] { background: rgba(128,128,128,.14); border-color: rgba(128,128,128,.7); color: inherit; }
      .${ACTIONS_CLASS}[data-kind="merged"] button[data-action="review"]:hover { background: rgba(128,128,128,.3); }
      .${ACTIONS_CLASS} button:disabled { cursor: default; opacity: .6; box-shadow: none; transform: none; }
      .${BUSY_CLASS} { cursor: progress !important; animation: pmm-pulse .7s ease-in-out infinite alternate; }
      @keyframes pmm-pulse { from { opacity: .2; } to { opacity: .7; } }
      ${LEVEL_ATTRS().map((a) => `.${CYCLE_CLASS} [data-stringify-emoji="${a}"]`).join(', ')} { cursor: pointer; }
    `;
    document.head.appendChild(style);
  }

  /* ======================================================================
   * Slack web API, using the logged-in browser session
   * ====================================================================== */
  // The web client keeps its session token in localStorage. The "d" cookie goes along with the
  // request because the call is made from the Slack page itself. Nothing is sent anywhere else.
  function sessionInfo() {
    const raw = localStorage.getItem('localConfig_v2');
    if (!raw) throw new Error('Could not find the Slack session in this browser.');
    const teams = JSON.parse(raw).teams || {};
    const wsId = (location.pathname.match(/^\/client\/([^/]+)/) || [])[1];
    const withToken = Object.values(teams).filter((t) => t && t.token);
    const team = teams[wsId] || withToken.find((t) => t.enterprise_id === wsId || t.id === wsId) || (withToken.length === 1 ? withToken[0] : null);
    if (!team || !team.token) throw new Error('Could not find the Slack token for this workspace.');
    return { token: team.token, base: `${(team.url || `${location.origin}/`).replace(/\/$/, '')}/api/` };
  }

  // Sent through Tampermonkey's request function when it is available: it is not subject to the
  // page's CORS rules, which block a plain fetch to the workspace's own address ("Failed to fetch").
  // It sends your Slack cookies for slack.com along with the request. Falls back to fetch.
  function postForm(url, body) {
    if (typeof GM_xmlhttpRequest === 'function') {
      return new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
          method: 'POST',
          url,
          data: body.toString(),
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          timeout: 30000,
          onload: (r) => {
            if (r.status < 200 || r.status >= 300) reject(new Error(`HTTP ${r.status}`));
            else {
              try { resolve(JSON.parse(r.responseText)); } catch (e) { reject(new Error('reply was not JSON')); }
            }
          },
          onerror: () => reject(new Error(`network error calling ${url}`)),
          ontimeout: () => reject(new Error(`timed out calling ${url}`)),
        });
      });
    }
    return fetch(url, { method: 'POST', body, credentials: 'include' }).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    });
  }

  async function slackApi(method, params) {
    const { token, base } = sessionInfo();
    const body = new URLSearchParams({ token });
    Object.entries(params).forEach(([k, v]) => body.set(k, typeof v === 'string' ? v : JSON.stringify(v)));
    let data;
    try {
      data = await postForm(base + method, body);
    } catch (err) {
      throw new Error(`${method}: ${err.message}`);
    }
    if (!data.ok) {
      const err = new Error(`${method}: ${data.error}`);
      err.slackError = data.error;
      throw err;
    }
    return data;
  }

  /* ======================================================================
   * Rewriting the message
   * ====================================================================== */
  const isWaitingEmoji = (el) => el.type === 'emoji' && CONFIG.waitingEmojiNames.includes(el.name);
  const replacementElements = () => [
    { type: 'text', text: CONFIG.replacementText, style: { bold: true } },
    { type: 'text', text: ' ' },
    { type: 'emoji', name: CONFIG.replacementEmoji },
  ];

  // True when the last real element of `out` (skipping whitespace-only text) is the given emoji.
  function endsWithEmoji(out, name) {
    let k = out.length - 1;
    while (k >= 0 && out[k].type === 'text' && out[k].text.trim() === '') k--;
    return k >= 0 && out[k].type === 'emoji' && out[k].name === name;
  }

  // Complete turns each waiting emoji into "Merged. :thin-tick:", so every link ends with its own.
  // A run with nothing between (two waiting emoji, or a repeated Merged. :thin-tick:) becomes one.
  function trimTrailingSpace(out) {
    while (out.length && out[out.length - 1].type === 'text' && out[out.length - 1].text.trim() === '') out.pop();
    const last = out[out.length - 1];
    if (last && last.type === 'text') {
      const text = last.text.replace(/[ \t]+$/, '');
      if (text === '') out.pop(); else out[out.length - 1] = { ...last, text };
    }
  }

  // Walk rich_text elements. Returns { elements, changed }.
  function rewriteElements(elements, state = {}) {
    let changed = false;
    const out = [];
    const mergedSuffix = new RegExp(`${escapeRe(CONFIG.replacementText)}\\s*$`, 'i');
    const isTick = (el) => !!el && el.type === 'emoji' && el.name === CONFIG.replacementEmoji;
    // Index of the last element that is not blank text, before position `i`.
    const lastReal = (i) => {
      let k = i;
      while (k >= 0 && out[k].type === 'text' && out[k].text.trim() === '') k--;
      return k;
    };
    // Every link keeps its own Merged. tick. Only a run with nothing between (two waiting emoji in a
    // row, or a repeated Merged. tick) becomes a single one.
    const waiting = () => {
      const k = lastReal(out.length - 1);
      if (k >= 0 && isTick(out[k])) trimTrailingSpace(out);
      else {
        const last = out[out.length - 1];
        if (last && !(last.type === 'text' && /\s$/.test(last.text))) out.push({ type: 'text', text: ' ' });
        out.push(...replacementElements());
      }
      changed = true;
    };
    for (const el of elements) {
      if (isWaitingEmoji(el)) {
        waiting();
      } else if (el.type === 'text' && CONFIG.waitingUnicode.some((u) => el.text.includes(u))) {
        // Split the text around each unicode emoji, keeping the element's style.
        const pattern = new RegExp(`(${CONFIG.waitingUnicode.map(escapeRe).join('|')})`);
        for (const part of el.text.split(pattern)) {
          if (part === '') continue;
          if (CONFIG.waitingUnicode.includes(part)) waiting();
          else out.push({ ...el, text: part });
        }
        changed = true;
      } else if (isTick(el)) {
        // An existing tick after "Merged." text stays, unless it directly repeats the one before it.
        const k = lastReal(out.length - 1);
        if (k >= 0 && out[k].type === 'text' && mergedSuffix.test(out[k].text)) {
          const orig = out[k];
          const before = orig.text.replace(mergedSuffix, '');
          const k2 = before.trim() === '' ? lastReal(k - 1) : -1;
          if (k2 >= 0 && isTick(out[k2])) {
            out.length = k;
            trimTrailingSpace(out);
            changed = true;
          } else {
            out.push(el);
          }
        } else {
          out.push(el);
        }
      } else if (Array.isArray(el.elements)) {
        const inner = rewriteElements(el.elements, state);
        out.push(inner.changed ? { ...el, elements: inner.elements } : el);
        changed = changed || inner.changed;
      } else {
        out.push(el);
      }
    }
    return { elements: out, changed };
  }

  // Same on the plain mrkdwn text (the notification and fallback text).
  function rewriteText(text) {
    const lead = '[ \\t]*';
    const parts = [
      `${lead}\\*?${escapeRe(CONFIG.replacementText)}\\*?[ \\t]*:${escapeRe(CONFIG.replacementEmoji)}:`,
      ...CONFIG.waitingEmojiNames.map((n) => `${lead}:${escapeRe(n)}:`),
      ...CONFIG.waitingUnicode.map((u) => `${lead}${escapeRe(u)}`),
    ];
    const unit = `(?:${parts.join('|')})`;
    // A run of these with nothing else between becomes one Merged.; each link keeps its own.
    return text.replace(new RegExp(`${unit}(?:${unit})*`, 'gi'),
      (m) => `${m.match(/^[ \t]*/)[0]}*${CONFIG.replacementText}* :${CONFIG.replacementEmoji}:`);
  }

  /* ---- Adding the waiting emoji after review links ---- */
  function isReviewUrl(url) {
    try {
      const host = new URL(url).hostname;
      return CONFIG.reviewLinkHosts.some((re) => re.test(host));
    } catch (e) {
      return false;
    }
  }

  // True when what follows a link already starts with a waiting emoji (optionally after spaces).
  function followedByWaiting(next, afterNext) {
    if (!next) return false;
    if (isWaitingEmoji(next)) return true;
    if (next.type !== 'text') return false;
    if (CONFIG.waitingUnicode.some((u) => next.text.trimStart().startsWith(u))) return true;
    return next.text.trim() === '' && !!afterNext && isWaitingEmoji(afterNext);
  }

  // Walk rich_text elements, adding the waiting emoji after each review link that lacks one.
  function addWaitingAfterLinks(elements) {
    let changed = false;
    const out = [];
    elements.forEach((el, i) => {
      if (Array.isArray(el.elements)) {
        const inner = addWaitingAfterLinks(el.elements);
        out.push(inner.changed ? { ...el, elements: inner.elements } : el);
        changed = changed || inner.changed;
        return;
      }
      out.push(el);
      if (el.type === 'link' && isReviewUrl(el.url) && !followedByWaiting(elements[i + 1], elements[i + 2])) {
        out.push({ type: 'text', text: ' ' }, { type: 'emoji', name: CONFIG.waitingEmoji });
        changed = true;
      }
    });
    return { elements: out, changed };
  }

  // Same on the mrkdwn text, where links look like <url> or <url|label>.
  function addWaitingToText(text) {
    const waitingRe = new RegExp(`^\\s*(?::(?:${CONFIG.waitingEmojiNames.join('|')}):|${CONFIG.waitingUnicode.join('|')})`);
    return text.replace(/<(https?:[^|>]+)(?:\|[^>]*)?>/g, (match, url, offset) => {
      if (!isReviewUrl(url)) return match;
      return waitingRe.test(text.slice(offset + match.length)) ? match : `${match} :${CONFIG.waitingEmoji}:`;
    });
  }

  /* ---- Turning "Merged. :thin-tick:" back into the waiting emoji (they are mutually exclusive) ---- */
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // Walk rich_text elements. Each thin-tick emoji that follows "Merged." text is replaced, together
  // with that text, by the waiting emoji. A thin-tick with no "Merged." before it is left alone.
  function revertMerged(elements) {
    let changed = false;
    const out = [];
    const suffix = new RegExp(`${escapeRe(CONFIG.replacementText)}\\s*$`, 'i');
    for (const el of elements) {
      if (Array.isArray(el.elements)) {
        const inner = revertMerged(el.elements);
        out.push(inner.changed ? { ...el, elements: inner.elements } : el);
        changed = changed || inner.changed;
      } else if (el.type === 'emoji' && el.name === CONFIG.replacementEmoji) {
        // Look back over whitespace-only text, then for the "Merged." text.
        let k = out.length - 1;
        while (k >= 0 && out[k].type === 'text' && out[k].text.trim() === '') k--;
        if (k >= 0 && out[k].type === 'text' && suffix.test(out[k].text)) {
          const orig = out[k];
          const before = orig.text.replace(suffix, '');
          out.length = k; // drop the spaces and the Merged. text
          if (before !== '') out.push({ ...orig, text: before });
          const last = out[out.length - 1];
          if (last && !(last.type === 'text' && /\s$/.test(last.text))) out.push({ type: 'text', text: ' ' });
          if (!endsWithEmoji(out, CONFIG.waitingEmoji)) out.push({ type: 'emoji', name: CONFIG.waitingEmoji });
          changed = true;
        } else {
          out.push(el);
        }
      } else {
        out.push(el);
      }
    }
    return { elements: out, changed };
  }

  function revertMergedText(text) {
    const re = new RegExp(`\\*?${escapeRe(CONFIG.replacementText)}\\*?\\s*:${escapeRe(CONFIG.replacementEmoji)}:`, 'gi');
    return text.replace(re, `:${CONFIG.waitingEmoji}:`);
  }

  /* ---- Merging one link at a time ---- */
  const sameUrl = (a, b) => {
    try { return new URL(a).href === new URL(b).href; } catch (e) { return a === b; }
  };

  // True when any waiting emoji is left in these rich_text elements.
  function hasWaiting(elements) {
    return elements.some((el) => isWaitingEmoji(el)
      || (el.type === 'text' && CONFIG.waitingUnicode.some((u) => el.text.includes(u)))
      || (Array.isArray(el.elements) && hasWaiting(el.elements)));
  }

  // Edit what directly follows the review link number `state.index` (counting every Gerrit or GitHub
  // link in the message, in order): the waiting emoji becomes "Merged. :thin-tick:", or with
  // `state.revert` the "Merged. :thin-tick:" becomes the waiting emoji. The link must have the URL the
  // button was drawn for, or the message changed and nothing is edited.
  function editLinkElements(elements, state) {
    let changed = false;
    const out = [];
    const mergedText = CONFIG.replacementText.toLowerCase();
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (Array.isArray(el.elements)) {
        const inner = editLinkElements(el.elements, state);
        out.push(inner.changed ? { ...el, elements: inner.elements } : el);
        changed = changed || inner.changed;
        continue;
      }
      out.push(el);
      if (!(el.type === 'link' && isReviewUrl(el.url)) || state.n++ !== state.index) continue;
      if (!sameUrl(el.url, state.url)) throw new Error('The links in this message have changed since the button was drawn. Reload Slack and try again.');
      state.found = true;
      let j = i + 1;
      while (j < elements.length && elements[j].type === 'text' && elements[j].text.trim() === '') j++;
      const gap = elements.slice(i + 1, j);
      const next = elements[j];
      if (state.revert) {
        // "Merged." text, optional spaces, then the tick.
        if (!(next && next.type === 'text' && next.text.trim().toLowerCase() === mergedText)) continue;
        let k = j + 1;
        while (k < elements.length && elements[k].type === 'text' && elements[k].text.trim() === '') k++;
        if (!(elements[k] && elements[k].type === 'emoji' && elements[k].name === CONFIG.replacementEmoji)) continue;
        out.push(...gap);
        if (gap.length === 0) out.push({ type: 'text', text: ' ' });
        out.push({ type: 'emoji', name: CONFIG.waitingEmoji });
        i = k;
        changed = true;
        continue;
      }
      let k = j;
      while (k < elements.length && isWaitingEmoji(elements[k])) k++;
      const lead = next && next.type === 'text' ? next.text.match(/^\s*/)[0] : '';
      const unicode = k === j && next && next.type === 'text'
        ? CONFIG.waitingUnicode.find((u) => next.text.slice(lead.length).startsWith(u)) : null;
      if (k > j || unicode) {
        out.push(...gap);
        if (gap.length === 0 && lead === '') out.push({ type: 'text', text: ' ' });
        else if (lead !== '') out.push({ type: 'text', text: lead });
        out.push(...replacementElements());
        if (unicode) {
          const rest = next.text.slice(lead.length + unicode.length);
          if (rest !== '') out.push({ ...next, text: rest });
          i = j;
        } else {
          i = k - 1;
        }
        changed = true;
      }
    }
    return { elements: out, changed };
  }

  // Same on the mrkdwn text, where links look like <url> or <url|label>.
  function mergeLinkText(text, link, revert = false) {
    const token = [...CONFIG.waitingEmojiNames.map((n) => `:${escapeRe(n)}:`), ...CONFIG.waitingUnicode.map(escapeRe)].join('|');
    const run = revert
      ? new RegExp(`^(\\s*)\\*?${escapeRe(CONFIG.replacementText)}\\*?\\s*:${escapeRe(CONFIG.replacementEmoji)}:`, 'i')
      : new RegExp(`^(\\s*)(?:${token})+`);
    const linkRe = /<(https?:[^|>]+)(?:\|[^>]*)?>/g;
    let n = 0;
    let m;
    while ((m = linkRe.exec(text))) {
      if (!isReviewUrl(m[1]) || n++ !== link.index) continue;
      if (!sameUrl(m[1], link.url)) return text;
      const end = m.index + m[0].length;
      const r = text.slice(end).match(run);
      if (!r) return text;
      const put = revert ? `:${CONFIG.waitingEmoji}:` : `*${CONFIG.replacementText}* :${CONFIG.replacementEmoji}:`;
      return `${text.slice(0, end)}${r[1] || ' '}${put}${text.slice(end + r[0].length)}`;
    }
    return text;
  }

  async function fetchMessage(channel, ts) {
    const data = await slackApi('conversations.history', { channel, latest: ts, inclusive: 'true', limit: '1' });
    const msg = (data.messages || [])[0];
    if (!msg || msg.ts !== ts) throw new Error('Could not load the message (is it a thread reply?).');
    return msg;
  }

  /* ---- Only your own recent messages get buttons ---- */
  // Slack only lets you edit your own messages, and only messages from the last CONFIG.maxAgeDays days
  // are considered. The authors of that whole window are loaded with one call (a few at most), not one
  // call per message, and remembered per channel.
  const LOOKUP_RETRY_MS = 30000; // wait before trying a failed author lookup again
  let myUserId = null;
  const windows = new Map(); // channel -> { own: Set of ts, seen: Set of ts, fetchedAt, loading }

  async function getMyUserId() {
    if (!myUserId) myUserId = (await slackApi('auth.test', {})).user_id;
    return myUserId;
  }

  const cutoffTs = () => Date.now() / 1000 - CONFIG.maxAgeDays * 86400;
  const isRecent = (ts) => parseFloat(ts) >= cutoffTs();

  async function loadWindow(channel, win) {
    const me = await getMyUserId();
    const own = new Set();
    const seen = new Set();
    let cursor = '';
    for (let page = 0; page < 10; page++) { // 10 x 200 messages is far more than two weeks of one channel
      const params = { channel, oldest: String(cutoffTs()), limit: '200' };
      if (cursor) params.cursor = cursor;
      const data = await slackApi('conversations.history', params);
      (data.messages || []).forEach((m) => {
        seen.add(m.ts);
        if (m.user === me) own.add(m.ts);
      });
      cursor = (data.response_metadata || {}).next_cursor || '';
      if (!data.has_more || !cursor) break;
    }
    win.own = own;
    win.seen = seen;
    win.fetchedAt = Date.now();
    win.retryAt = 0;
  }

  // True when the message is recent and yours. False while the window is loading (no button yet): the
  // scan re-runs when the load finishes. A message newer than the last load triggers one reload.
  function isOwn(ts) {
    if (!isRecent(ts)) return false;
    const channel = pageChannelId();
    let win = windows.get(channel);
    if (!win) {
      win = { own: new Set(), seen: new Set(), fetchedAt: 0, retryAt: 0, loading: false };
      windows.set(channel, win);
    }
    const needsLoad = Date.now() >= win.retryAt
      && (win.fetchedAt === 0 || (!win.seen.has(ts) && parseFloat(ts) * 1000 > win.fetchedAt - 5000));
    if (needsLoad && !win.loading) {
      win.loading = true;
      loadWindow(channel, win)
        .catch((err) => {
          console.warn('[pinned-message-merged] author lookup failed -', err.message);
          // Try again later: not at once (no tight loop), and not never (a passing error must not leave
          // the channel without buttons). A rescan is scheduled for when the wait is over.
          win.retryAt = Date.now() + LOOKUP_RETRY_MS;
          setTimeout(schedule, LOOKUP_RETRY_MS + 100);
        })
        .finally(() => { win.loading = false; schedule(); });
    }
    return win.own.has(ts);
  }


  /* ---- First line of a review message: people, then a bold subject ---- */
  // The first line of a review message is a list of people (mentions) and a subject. Any part of the
  // subject that is not bold is made bold. A line with no mention is left alone, since there is then
  // nothing to tell the subject from.
  function boldSubject(blockElements) {
    const unchanged = { elements: blockElements, changed: false };
    const first = blockElements[0];
    if (!first || first.type !== 'rich_text_section') return unchanged;
    const els = first.elements || [];
    const isPerson = (el) => el.type === 'user' || el.type === 'usergroup' || el.type === 'broadcast';
    const isGlue = (el) => el.type === 'text' && /^(?:[\s,&]|\band\b)*$/i.test(el.text);
    let i = 0;
    let people = 0;
    while (i < els.length && (isPerson(els[i]) || isGlue(els[i]))) {
      if (isPerson(els[i])) people++;
      i++;
    }
    if (!people) return unchanged;

    const out = els.slice(0, i);
    let changed = false;
    let started = false; // true once subject content has been seen
    let ended = false; // true once the first line has ended
    for (let j = i; j < els.length; j++) {
      const el = els[j];
      if (ended) { out.push(el); continue; }
      if (el.type === 'text') {
        const nl = el.text.indexOf('\n');
        const line = nl === -1 ? el.text : el.text.slice(0, nl);
        const rest = nl === -1 ? '' : el.text.slice(nl);
        if (nl !== -1) ended = true;
        const lead = started ? '' : line.match(/^[\s,:;&–—-]*/)[0]; // separator before the subject
        const core = line.slice(lead.length).replace(/\s+$/, '');
        const trail = line.slice(lead.length + core.length) + rest;
        if (core === '' || (el.style && el.style.bold)) {
          if (core !== '') started = true;
          out.push(el);
          continue;
        }
        started = true;
        changed = true;
        if (lead) out.push({ ...el, text: lead });
        out.push({ ...el, text: core, style: { ...el.style, bold: true } });
        if (trail) out.push({ ...el, text: trail });
      } else if (el.type === 'link') {
        started = true;
        if (el.style && el.style.bold) out.push(el);
        else { out.push({ ...el, style: { ...el.style, bold: true } }); changed = true; }
      } else {
        out.push(el);
      }
    }
    if (!changed) return unchanged;
    return { elements: [{ ...first, elements: out }, ...blockElements.slice(1)], changed: true };
  }

  // The same on the plain mrkdwn text, where mentions look like <@U123>. Left alone if the subject
  // already has any bold in it (the rich text is what Slack shows; this is the fallback copy).
  function boldSubjectText(text) {
    const nl = text.indexOf('\n');
    const line = nl === -1 ? text : text.slice(0, nl);
    const rest = nl === -1 ? '' : text.slice(nl);
    const m = line.match(/^((?:\s|,|&amp;|&|and\b|<@[UW][A-Z0-9]+(?:\|[^>]*)?>|<!subteam\^[A-Z0-9]+(?:\|[^>]*)?>|<!(?:here|channel|everyone)(?:\|[^>]*)?>)+)([:;,–—-]?\s*)(.*?)(\s*)$/i);
    if (!m || !/<[@!]/.test(m[1]) || m[3] === '' || m[3].includes('*')) return text;
    return `${m[1]}${m[2]}*${m[3]}*${m[4]}${rest}`;
  }

  // Applies one edit to a message. `mapBlock(elements, index)` returns { elements, changed } for each
  // rich text block. Only sends a change to Slack if something differs. Returns true if it did.
  async function editMessage(channel, ts, msg, newText, mapBlock) {
    let changed = newText !== (msg.text || '');
    let blocks = null;
    if (Array.isArray(msg.blocks)) {
      blocks = msg.blocks.map((b, i) => {
        if (b.type !== 'rich_text') return b;
        const r = mapBlock(b.elements || [], i);
        if (!r.changed) return b;
        changed = true;
        return { ...b, elements: r.elements };
      });
    }
    if (!changed) return false;
    const params = { channel, ts, text: newText, parse: 'none' };
    if (blocks) params.blocks = blocks;
    await slackApi('chat.update', params);
    log('edited', ts);
    return true;
  }

  // `link` is null for all of the message, or { index, url } for one review link.
  async function markMerged(channel, ts, link = null) {
    const msg = await fetchMessage(channel, ts);

    // 1. Edit the message, only if it has a waiting emoji or a repeated Merged. tick.
    if (!link) {
      await editMessage(channel, ts, msg, rewriteText(msg.text || ''), (els) => rewriteElements(els));
    } else {
      const state = { n: 0, index: link.index, url: link.url, found: false, left: false };
      await editMessage(channel, ts, msg, mergeLinkText(msg.text || '', link), (els) => {
        const r = editLinkElements(els, state);
        state.left = state.left || hasWaiting(r.elements);
        return r;
      });
      if (!state.found) throw new Error('Could not find that link in the message. Reload Slack and try again.');
      if (state.left) return; // other links are still in review: stay pinned, no reaction
    }

    // 2. React. Already reacted is fine.
    try {
      await slackApi('reactions.add', { channel, timestamp: ts, name: CONFIG.doneReaction });
    } catch (err) {
      if (err.slackError !== 'already_reacted') throw err;
    }

    // 3. Unpin last, so a failure above leaves the message pinned and the button still there to retry.
    try {
      await slackApi('pins.remove', { channel, timestamp: ts });
    } catch (err) {
      if (err.slackError !== 'no_pin') throw err;
    }
  }

  // Turn the Merged. :thin-tick: after one review link back into the waiting emoji.
  async function reviewLink(channel, ts, link) {
    const msg = await fetchMessage(channel, ts);
    const state = { n: 0, index: link.index, url: link.url, found: false, revert: true };
    await editMessage(channel, ts, msg, mergeLinkText(msg.text || '', link, true), (els) => editLinkElements(els, state));
    if (!state.found) throw new Error('Could not find that link in the message. Reload Slack and try again.');
  }

  async function pinForReview(channel, ts) {
    const msg = await fetchMessage(channel, ts);

    // 1. Edit the message: "Merged. :thin-tick:" becomes the waiting emoji (waiting and merged are
    // mutually exclusive), any review link still lacking one gets it, and the subject on the first
    // line is made bold.
    const text = boldSubjectText(addWaitingToText(revertMergedText(msg.text || '')));
    const firstRich = (msg.blocks || []).findIndex((b) => b.type === 'rich_text');
    await editMessage(channel, ts, msg, text, (els, i) => {
      const reverted = revertMerged(els);
      const added = addWaitingAfterLinks(reverted.elements);
      const bold = i === firstRich ? boldSubject(added.elements) : { elements: added.elements, changed: false };
      return { elements: bold.elements, changed: reverted.changed || added.changed || bold.changed };
    });

    // 2. Remove your done reaction, if it is there.
    try {
      await slackApi('reactions.remove', { channel, timestamp: ts, name: CONFIG.doneReaction });
    } catch (err) {
      if (err.slackError !== 'no_reaction') throw err;
    }

    // 3. Pin last, so a failure above leaves it unpinned and the button there to retry.
    try {
      await slackApi('pins.add', { channel, timestamp: ts });
    } catch (err) {
      if (err.slackError !== 'already_pinned') throw err;
    }
  }

  /* ---- Review level: click the waiting emoji on a message in review to cycle it ---- */
  // One waiting emoji is a normal review, two is a more thorough review, and 🤪 asks for a sanity check.
  // Clicking cycles one -> two -> 🤪 -> one. Each "run" of adjacent waiting emoji in a message (for
  // example the one after each link) is cycled on its own: the run you click, counted in reading order.
  const sanityElement = () => ({ type: 'emoji', name: 'zany_face', unicode: '1f92a' });
  const levelElements = (level) => (level === 3 ? [sanityElement()]
    : Array.from({ length: level }, () => ({ type: 'emoji', name: CONFIG.waitingEmoji })));
  const levelOfRun = (run) => (run.some((el) => el.name === 'zany_face') ? 3 : Math.min(run.length, 2));
  const nextLevel = (level) => (level % 3) + 1;

  // Text elements holding a literal 🤪 are split so that each one is an emoji element of its own.
  function splitUnicode(elements) {
    const out = [];
    for (const el of elements) {
      if (el.type === 'text' && CONFIG.waitingUnicode.some((u) => el.text.includes(u))) {
        const pattern = new RegExp(`(${CONFIG.waitingUnicode.map(escapeRe).join('|')})`);
        for (const part of el.text.split(pattern)) {
          if (part === '') continue;
          out.push(CONFIG.waitingUnicode.includes(part) ? sanityElement() : { ...el, text: part });
        }
      } else {
        out.push(el);
      }
    }
    return out;
  }

  // `state` is { n: runs seen so far, target: the run to cycle }, shared across all blocks.
  function cycleRun(elements, state) {
    const list = splitUnicode(elements);
    const out = [];
    let changed = false;
    for (let i = 0; i < list.length;) {
      const el = list[i];
      if (isWaitingEmoji(el)) {
        let j = i;
        while (j < list.length && isWaitingEmoji(list[j])) j++;
        const run = list.slice(i, j);
        if (state.n++ === state.target) {
          state.found = levelOfRun(run);
          if (state.found === state.expect) { out.push(...levelElements(nextLevel(state.found))); changed = true; } else out.push(...run);
        }
        else out.push(...run);
        i = j;
      } else if (Array.isArray(el.elements)) {
        const inner = cycleRun(el.elements, state);
        out.push(inner.changed ? { ...el, elements: inner.elements } : el);
        changed = changed || inner.changed;
        i++;
      } else {
        out.push(el);
        i++;
      }
    }
    return { elements: changed ? out : elements, changed };
  }

  function cycleRunText(text, target, expect) {
    const tokens = [...CONFIG.waitingEmojiNames.map((n) => `:${escapeRe(n)}:`), ...CONFIG.waitingUnicode.map(escapeRe)];
    let n = 0;
    return text.replace(new RegExp(`(?:${tokens.join('|')})+`, 'g'), (run) => {
      if (n++ !== target) return run;
      const level = /zany_face|🤪/.test(run) ? 3 : Math.min((run.match(new RegExp(`:${escapeRe(CONFIG.waitingEmoji)}:`, 'g')) || []).length, 2);
      if (level !== expect) return run;
      const next = nextLevel(level);
      return next === 3 ? ':zany_face:' : `:${CONFIG.waitingEmoji}:`.repeat(next);
    });
  }

  async function cycleLevel(channel, ts, target, expect) {
    const msg = await fetchMessage(channel, ts);
    const state = { n: 0, target, expect, found: null };
    const done = await editMessage(channel, ts, msg, cycleRunText(msg.text || '', target, expect), (els) => cycleRun(els, state));
    if (!done) {
      throw new Error(`Could not match that emoji with the message (it has ${state.n} group(s) of review emoji, you clicked group ${target + 1}${state.found ? `, which is level ${state.found} in the message but level ${expect} on screen` : ''}). Reload Slack and try again.`);
    }
  }

  const LEVEL_ATTRS = () => [...CONFIG.waitingEmojiNames.map((n) => `:${n}:`), ...CONFIG.waitingUnicode];
  const outermostEmoji = (el) => {
    let top = el;
    for (let p = el.parentElement && el.parentElement.closest('[data-stringify-emoji]'); p; p = p.parentElement && p.parentElement.closest('[data-stringify-emoji]')) top = p;
    return top;
  };

  // Which run of adjacent waiting emoji (in reading order) the clicked emoji belongs to: its index, and
  // the emoji of that run, as { index, run }.
  // The text rendered between two nodes, ignoring zero-width characters.
  const textBetween = (a, b) => {
    const range = document.createRange();
    range.setStartAfter(a);
    range.setEndBefore(b);
    return range.toString().replace(/[\u200b-\u200d\ufeff]/g, '');
  };

  // The Gerrit and GitHub links of a message, in order, each with whether a waiting emoji follows it.
  function reviewLinkInfo(host) {
    const attrs = LEVEL_ATTRS();
    const ticks = Array.from(host.querySelectorAll(`[data-stringify-emoji=":${CONFIG.replacementEmoji}:"]`))
      .filter((t) => outermostEmoji(t) === t && !t.closest('[data-qa*="reaction"]'));
    const anchors = Array.from(host.querySelectorAll('a[href]'))
      .filter((a) => isReviewUrl(a.href) && !a.closest(`.${ACTIONS_CLASS}, .${BADGES_CLASS}, [data-qa*="reaction"], [data-qa*="attachment"]`));
    const emoji = Array.from(host.querySelectorAll('[data-stringify-emoji]'))
      .filter((s) => attrs.includes(s.getAttribute('data-stringify-emoji'))
        && outermostEmoji(s) === s && !s.closest('[data-qa*="reaction"]'));
    const follows = (a, s) => (a.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING) && !a.contains(s);
    return anchors.map((a, index) => ({
      index,
      href: a.href,
      merged: ticks.some((t) => follows(a, t) && textBetween(a, t).trim().toLowerCase() === CONFIG.replacementText.toLowerCase()),
      waiting: emoji.some((s) => (a.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING)
        && !a.contains(s) && textBetween(a, s).trim() === ''),
    }));
  }

  // What identifies a review link on its button: the Gerrit change number (.../+/167746 or .../c/167746)
  // or the GitHub pull request or issue number (.../pull/123). Falls back to its place in the message.
  function reviewNumber(url, index) {
    const m = url.match(/\/\+\/(\d+)/) || url.match(/\/c\/(\d+)/) || url.match(/\/(?:pull|issues)\/(\d+)/);
    return m ? m[1] : String(index + 1);
  }

  // The buttons for a pinned message. With one link, or none, a single Complete. With two or more:
  // for each link, Complete N while it is waiting and Review N once it is merged (N is its Gerrit change
  // or GitHub pull request number), then Complete all while two or more are waiting, or Complete when none is.
  function mergedButtons(host) {
    const whole = { label: CONFIG.buttonLabel, link: null, action: 'complete',
      title: 'Unpin, replace the waiting emoji with "Merged." and add the done reaction' };
    const links = reviewLinkInfo(host);
    if (links.length < 2) return [whole];
    const buttons = [];
    for (const l of links) {
      const link = { index: l.index, url: l.href };
      if (l.waiting) {
        buttons.push({ label: `${CONFIG.buttonLabel} ${reviewNumber(l.href, l.index)}`, link, action: 'complete',
          title: `Replace the waiting emoji after ${reviewNumber(l.href, l.index)} with "Merged.": ${l.href}` });
      } else if (l.merged) {
        buttons.push({ label: `${CONFIG.linkReviewLabel} ${reviewNumber(l.href, l.index)}`, link, action: 'review', run: reviewLink,
          title: `Put the waiting emoji back after ${reviewNumber(l.href, l.index)}: ${l.href}` });
      }
    }
    const waiting = links.filter((l) => l.waiting).length;
    if (waiting >= 2) buttons.push({ ...whole, label: `${CONFIG.buttonLabel} all`, title: `${whole.title}, for every link` });
    else if (waiting === 0) buttons.push(whole);
    return buttons;
  }

  function runIndexOf(host, clicked) {
    const attrs = LEVEL_ATTRS();
    const spans = Array.from(host.querySelectorAll('[data-stringify-emoji]'))
      .filter((s) => attrs.includes(s.getAttribute('data-stringify-emoji'))
        && outermostEmoji(s) === s && !s.closest('[data-qa*="reaction"]'));
    // Two emoji are in the same run when no text at all (not even a space) is rendered between them.
    // Comparing the text between them, not their position in the page, copes with any wrapper elements.
    const runs = [];
    for (const s of spans) {
      const last = runs[runs.length - 1];
      if (last && textBetween(last[last.length - 1], s) === '') last.push(s); // nothing between: same run
      else runs.push([s]);
    }
    const index = runs.findIndex((r) => r.includes(clicked));
    const run = index < 0 ? [] : runs[index];
    const sanity = run.some((s) => ['🤪', ':zany_face:'].includes(s.getAttribute('data-stringify-emoji')));
    return { index, run, level: sanity ? 3 : Math.min(run.length, 2) };
  }

  async function onEmojiClick(event) {
    const hit = event.target.closest && event.target.closest('[data-stringify-emoji]');
    if (!hit) return;
    const span = outermostEmoji(hit);
    if (!LEVEL_ATTRS().includes(span.getAttribute('data-stringify-emoji'))) return;
    const host = span.closest(`.${CYCLE_CLASS}`); // only your own messages that are in review
    if (!host || span.closest('[data-qa*="reaction"]')) return;
    const row = scopeOf(host).querySelector(`.${ACTIONS_CLASS}`);
    if (!row) return;
    event.preventDefault();
    event.stopPropagation();
    const ts = row.dataset.ts;
    if (busy.has(ts)) return;
    const { index: target, run, level } = runIndexOf(host, span);
    log('cycle', ts, 'run', target);
    if (target < 0) return;
    busy.add(ts);
    // Show at once that something is happening: the emoji pulse while the change goes through. The
    // pulse ends when Slack has redrawn the message (the emoji are replaced) or, at the latest, a few
    // seconds after the change was accepted, whatever Slack does with the page. A hard stop covers a
    // call that never answers. The `finally` below always removes it.
    run.forEach((s) => s.classList.add(BUSY_CLASS));
    const clear = () => run.forEach((s) => s.classList.remove(BUSY_CLASS));
    const hardStop = setTimeout(clear, 20000);
    try {
      await cycleLevel(pageChannelId(), ts, target, level);
      // Wait briefly for Slack's redraw: it replaces the emoji, so they leave the page.
      for (let waited = 0; waited < 3000 && run.every((s) => s.isConnected); waited += 100) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    } catch (err) {
      console.error('[pinned-message-merged]', err);
      clear();
      alert(`Could not change the review level: ${err.message}`);
    } finally {
      clearTimeout(hardStop);
      clear();
      busy.delete(ts);
    }
  }

  /* ======================================================================
   * Button
   * ====================================================================== */
  const KINDS = {
    merged: { label: () => CONFIG.buttonLabel, run: markMerged, confirm: 'Mark this message as merged, unpin it and react?',
      title: 'Unpin, replace the waiting emoji with "Merged." and add the done reaction' },
    pin: { label: () => CONFIG.pinButtonLabel, run: pinForReview, confirm: 'Pin this message and mark its review links as waiting?',
      title: 'Pin, and add the waiting emoji after Gerrit and GitHub links that lack it' },
  };

  const busy = new Set(); // messages with an action in progress

  async function onClick(event, kind, channel, ts, spec) {
    event.preventDefault();
    event.stopPropagation();
    const button = event.currentTarget;
    if (busy.has(ts)) return;
    if (CONFIG.confirmFirst && !confirm(KINDS[kind].confirm)) return;
    busy.add(ts);
    button.disabled = true;
    button.textContent = 'Working…';
    try {
      await (spec.run || KINDS[kind].run)(channel, ts, spec.link);
      button.textContent = 'Done';
    } catch (err) {
      console.error('[pinned-message-merged]', err);
      button.disabled = false;
      button.textContent = spec.label;
      alert(`Could not finish: ${err.message}\n\nThe pin state was left as it was. Parts of the change may already have been made.`);
    } finally {
      busy.delete(ts);
    }
  }


  // The element that holds a whole message: the buttons, the reactions bar and the message text are all inside it.
  const scopeOf = (host) => host.closest('[data-qa="message_container"], [data-qa="virtual-list-item"]') || host;

  // Slack's own "add reaction" button at the end of the reactions bar (not the one in the hover toolbar).
  // Messages with no reactions have no bar, so there is nothing to sit beside.
  const findAddReaction = (scope) => Array.from(scope.querySelectorAll('[data-qa="add_reaction_button"], .c-reaction_add'))
    .find((b) => !b.closest('[data-qa="message_actions"], .c-message_actions__container, .c-message_actions__group')) || null;

  function ensureButton(host, ts, kind = 'merged') {
    host.classList.toggle(CYCLE_CLASS, kind === 'merged'); // the waiting emoji is clickable only in review
    const scope = scopeOf(host);
    // With the aging counters script's badges (Posted, Last reply) present, the button goes inside
    // that row, after the badges, so the message needs no extra line. Otherwise it goes after the
    // add reaction button.
    const badges = host.querySelector(`.${BADGES_CLASS}`) || scope.querySelector(`.${BADGES_CLASS}`);
    const anchor = badges ? null : findAddReaction(scope);
    // Never more than one row per message: look at any depth (a second copy of this script uses the
    // same class, so it is covered too), keep the first correct one and remove every other. A row is
    // correct when it is right after the add reaction button, or, with no such button, last in the host.
    const rows = Array.from(scope.querySelectorAll(`.${ACTIONS_CLASS}`));
    const inRightPlace = (r) => (badges ? r.parentElement === badges && badges.lastElementChild === r
      : anchor ? r.previousElementSibling === anchor : r.parentElement === host);
    const specs = kind === 'merged' ? mergedButtons(host)
      : [{ label: KINDS[kind].label(), title: KINDS[kind].title, link: null }];
    const sig = specs.map((b) => `${b.action || ''}|${b.label}|${b.link ? b.link.url : ''}`).join('\n');
    const keep = rows.find((r) => r.dataset.ts === ts && r.dataset.kind === kind && r.dataset.sig === sig && inRightPlace(r));
    rows.forEach((r) => { if (r !== keep) r.remove(); });
    if (keep) return;
    const row = document.createElement('div');
    row.className = ACTIONS_CLASS;
    row.dataset.ts = ts;
    row.dataset.kind = kind;
    row.dataset.sig = sig;
    row.setAttribute('data-stringify-ignore', 'true');
    const channel = pageChannelId();
    for (const spec of specs) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = spec.label;
      button.title = spec.title;
      if (spec.action) button.dataset.action = spec.action;
      button.addEventListener('click', (e) => onClick(e, kind, channel, ts, spec));
      row.appendChild(button);
    }
    if (badges) {
      row.classList.add(INLINE_CLASS);
      badges.appendChild(row);
    } else if (anchor) {
      row.classList.add(INLINE_CLASS);
      anchor.insertAdjacentElement('afterend', row);
    } else {
      host.appendChild(row);
    }
    log('button placed', kind, ts, badges ? 'after the badges' : anchor ? 'after the add reaction button' : 'at the end of the message');
  }

  const removeRows = (root = document) => {
    root.querySelectorAll(`.${ACTIONS_CLASS}`).forEach((el) => el.remove());
    root.querySelectorAll(`.${CYCLE_CLASS}`).forEach((el) => el.classList.remove(CYCLE_CLASS));
  };
  const removeRowsIn = (host) => {
    scopeOf(host).querySelectorAll(`.${ACTIONS_CLASS}`).forEach((el) => el.remove());
    host.classList.remove(CYCLE_CLASS);
  };
  /* ======================================================================
   * Reading Slack's DOM (same attributes as the aging counters script)
   * ====================================================================== */
  const isPinnedContainer = (c) => c.getAttribute('data-qa-label') === 'pinned'
    && c.getAttribute('data-qa-placeholder') !== 'true';

  const hasReviewLink = (container) => Array.from(container.querySelectorAll('a[href]'))
    .some((a) => isReviewUrl(a.href));

  // Pinned messages get the Merged button. With `allowPin`, unpinned messages that contain a review
  // link get the In Review button.
  function decorateContainers(root, allowPin) {
    let count = 0;
    root.querySelectorAll('[data-qa="message_container"][data-msg-ts]').forEach((container) => {
      const host = container.querySelector('[data-qa="message_content"]');
      if (!host) return;
      const ts = container.getAttribute('data-msg-ts');
      if (!isOwn(ts)) {
        removeRowsIn(host);
      } else if (isPinnedContainer(container)) {
        ensureButton(host, ts, 'merged');
        count++;
      } else if (allowPin && container.getAttribute('data-qa-placeholder') !== 'true' && hasReviewLink(container)) {
        ensureButton(host, ts, 'pin');
        count++;
      } else {
        removeRowsIn(host);
      }
    });
    return count;
  }

  function processMainList() {
    const pane = document.querySelector('[data-qa="message_pane"]');
    return pane ? decorateContainers(pane, true) : 0;
  }

  function processThreadPane() {
    let count = 0;
    document.querySelectorAll('[data-qa="threads_flexpane"]').forEach((panel) => { count += decorateContainers(panel, false); });
    return count;
  }

  // Pins tab: every item in it is pinned, keyed by "<ts>" or "<channelId>-<ts>".
  function processPinsTab() {
    let count = 0;
    document.querySelectorAll('[data-qa="virtual-list-item"][data-item-key]').forEach((item) => {
      const m = item.getAttribute('data-item-key').match(/^(?:([A-Z0-9]+)-)?(\d+\.\d+)$/);
      if (!m || (m[1] && CONFIG.channelId && m[1] !== CONFIG.channelId)) return;
      if (item.querySelector('[data-qa="message_container"]')) return;
      const host = item.querySelector('[data-qa="message_content"]');
      if (!host) return;
      if (!isOwn(m[2])) { removeRowsIn(host); return; }
      ensureButton(host, m[2]);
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
    clearTimeout(timer);
    timer = null;
    observer.disconnect(); // our own edits must not re-trigger us
    try {
      if (!isTargetChannel()) {
        removeRows();
      } else {
        injectStyle();
        log(`buttons: ${processMainList()} in list, ${processPinsTab()} in Pins tab, ${processThreadPane()} in thread pane`);
      }
    } catch (err) {
      console.error('[pinned-message-merged]', err);
    } finally {
      observe();
    }
  }

  function schedule() {
    if (timer !== null) return;
    timer = setTimeout(process, CONFIG.debounceMs);
  }

  // Other scripts (the aging counters) also write into message hosts. Only our own rows are ignored,
  // and we never move our row once placed, so the two scripts cannot trigger each other in a loop.
  function isOwnMutation(m) {
    const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
    return el !== null && el.closest(`.${ACTIONS_CLASS}`) !== null;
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
    const titleEl = document.querySelector('title');
    if (titleEl) {
      new MutationObserver(schedule).observe(titleEl, { childList: true, characterData: true, subtree: true });
    }
    window.addEventListener('popstate', schedule);
    document.addEventListener('click', onEmojiClick, true);
    schedule();
    if (!CONFIG.channelId && !CONFIG.channelName) {
      console.warn('[pinned-message-merged] No channel set. Open the channel and choose "Set this channel" in the Tampermonkey menu.');
    }
    log('started');
  }

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
