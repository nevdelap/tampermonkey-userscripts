// ==UserScript==
// @name         Jenkins Queue Tooltip Fix
// @namespace    https://github.com/nevdelap
// @version      5.0.3
// @description  Un-clip and reformat the Gerrit build-parameter tooltip on Jenkins queue items
// @match        https://*/*
// @homepageURL  https://github.com/nevdelaporg/tampermonkey-userscripts
// @updateURL    https://raw.githubusercontent.com/nevdelaporg/tampermonkey-userscripts/main/jenkins-queue-tooltip-fix.user.js
// @downloadURL  https://raw.githubusercontent.com/nevdelaporg/tampermonkey-userscripts/main/jenkins-queue-tooltip-fix.user.js
// @grant        GM_addStyle
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';
  // The header matches every https page, because Tampermonkey cannot match a host by wildcard.
  // Only act on the right host, so no host name has to be written in the repo.
  if (!/^build\.dev\./.test(location.hostname)) return;

  function parseParams(raw) {
    const map = {};
    raw.replace(/^Build Parameters:\s*/, '').split('\n').forEach((line) => {
      const i = line.indexOf('=');
      if (i === -1) return;
      map[line.slice(0, i)] = line.slice(i + 1);
    });
    return map;
  }

  function formatTooltip(map) {
    return map.GERRIT_CHANGE_SUBJECT || '(no subject)';
  }

  GM_addStyle(`
    /* Jenkins appends this tooltip's popper inside the build-list card
       instead of <body> (data-tooltip-append-to-parent="true"), and
       .jenkins-card__content has overflow:auto for its own scrolling,
       which clips the popper. Letting it overflow is the only change
       needed - the popper's own absolute positioning is already correct,
       so there's no need to fight Popper.js's own position updates. */
    .jenkins-card__content {
      overflow: visible !important;
    }

    .tippy-box[data-theme="tooltip"] {
      background: #ffffff !important;
      color: #1f2328 !important;
      opacity: 1 !important;
      max-width: 480px !important;
      max-height: 70vh !important;
      overflow-y: auto !important;
      font-family: ui-monospace, "SF Mono", Menlo, monospace !important;
      font-size: 12px !important;
      line-height: 1.5 !important;
      box-shadow: 0 4px 16px rgba(0,0,0,.25) !important;
      border: 1px solid #d0d7de !important;
      border-radius: 6px !important;
      padding: 10px 12px !important;
      white-space: pre-wrap !important;
    }
    .tippy-box[data-theme="tooltip"] .tippy-content {
      white-space: pre-wrap !important;
      padding: 0 !important;
    }

    /* Cursor-following tooltip for the commit-subject text (native
       title="" attribute on the divs wrapping each gerrit change link -
       e.g. the change-number links). Styled to match the tippy fix above. */
    #jtt-cursor-tooltip {
      position: fixed;
      z-index: 999999;
      background: #ffffff;
      color: #1f2328;
      border: 1px solid #d0d7de;
      border-radius: 6px;
      box-shadow: 0 4px 16px rgba(0,0,0,.25);
      padding: 6px 10px;
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-size: 12px;
      line-height: 1.4;
      white-space: pre-wrap;
      max-width: 400px;
      pointer-events: none;
      display: none;
    }
  `);

  const cursorTooltip = document.createElement('div');
  cursorTooltip.id = 'jtt-cursor-tooltip';
  document.body.appendChild(cursorTooltip);

  const CURSOR_OFFSET_X = 14;
  const CURSOR_GAP_Y = 10;

  function positionCursorTooltip(x, y) {
    const rect = cursorTooltip.getBoundingClientRect();
    let left = x + CURSOR_OFFSET_X;
    // Sit above the cursor (bottom edge CURSOR_GAP_Y above it) instead of
    // below, so the tooltip never sits directly under the mouse. Fall back
    // to below only if there's not enough room above.
    let top = y - rect.height - CURSOR_GAP_Y;
    if (top < 8) top = y + CURSOR_GAP_Y + 10;
    left = Math.min(left, window.innerWidth - rect.width - 8);
    top = Math.min(top, window.innerHeight - rect.height - 8);
    cursorTooltip.style.left = `${Math.max(8, left)}px`;
    cursorTooltip.style.top = `${Math.max(8, top)}px`;
  }

  function initNativeTitleTooltip(el) {
    if (el.dataset.jttInit) return;
    el.dataset.jttInit = '1';
    if (el.hasAttribute('tooltip')) return; // already has its own working tippy tooltip - don't add a second one
    const text = el.getAttribute('title');
    if (!text) return;
    el.removeAttribute('title'); // suppress the native browser tooltip
    el.dataset.nativeTooltip = text;

    el.addEventListener('mouseenter', (e) => {
      cursorTooltip.textContent = el.dataset.nativeTooltip;
      cursorTooltip.style.display = 'block';
      positionCursorTooltip(e.clientX, e.clientY);
    });
    el.addEventListener('mousemove', (e) => {
      positionCursorTooltip(e.clientX, e.clientY);
    });
    el.addEventListener('mouseleave', () => {
      cursorTooltip.style.display = 'none';
    });
  }

  function scanForNativeTitles(root) {
    if (!root.querySelectorAll) return;
    root.querySelectorAll('.app-builds-container div[title]').forEach(initNativeTitleTooltip);
  }

  function tryFormat(content) {
    const raw = content.textContent || '';
    // Match loosely (not just an exact "Build Parameters:" prefix) so any
    // tippy tooltip carrying these Gerrit params gets caught, however
    // Jenkins happens to have prefixed/wrapped it.
    if (!raw.includes('GERRIT_CHANGE_SUBJECT')) return;
    const formatted = formatTooltip(parseParams(raw));
    if (content.textContent !== formatted) content.textContent = formatted;
  }

  function findRoots(node) {
    if (node.nodeType !== 1) return [];
    return node.matches?.('[data-tippy-root]')
      ? [node]
      : Array.from(node.querySelectorAll?.('[data-tippy-root]') || []);
  }

  function elevateRow(root) {
    if (root._jttElevated) return;
    root._jttElevated = true;
    // Each build row (.app-builds-container__item) has position:relative +
    // z-index:0, which makes it its own stacking context - later rows in
    // DOM order paint over earlier ones at the same z-index, capping this
    // tooltip (even at its own z-index:9999) inside its row's context.
    // Temporarily raise just this row above its siblings while open.
    const item = root.closest('.app-builds-container__item');
    if (item) {
      root._ownerItem = item;
      root._ownerItemPrevZ = item.style.zIndex;
      item.style.zIndex = '9999';
    }
  }

  const observer = new MutationObserver((mutations) => {
    // Reformat every currently-open tippy tooltip unconditionally, rather
    // than only ones freshly inserted this batch: Jenkins sometimes
    // populates a tippy's text in a later mutation than the one that
    // inserts the root node, which addedNodes-only handling would miss
    // and leave showing the raw, unformatted dump.
    document.querySelectorAll('[data-tippy-root]').forEach((root) => {
      const content = root.querySelector('.tippy-content');
      if (content) tryFormat(content);
      elevateRow(root);
    });

    for (const m of mutations) {
      m.addedNodes.forEach((node) => {
        if (node.nodeType === 1) scanForNativeTitles(node);
      });
      m.removedNodes.forEach((node) => {
        findRoots(node).forEach((root) => {
          if (root._ownerItem) {
            root._ownerItem.style.zIndex = root._ownerItemPrevZ || '';
          }
        });
      });
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });

  scanForNativeTitles(document);
})();
