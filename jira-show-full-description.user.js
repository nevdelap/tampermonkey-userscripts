// ==UserScript==
// @name         Jira show full description
// @namespace    https://github.com/nevdelap
// @version      1.1.3
// @description  Shows the whole Description of a Jira Cloud issue, instead of the collapsed one with a "Show full description" button.
// @match        https://*.atlassian.net/*
// @exclude      https://*.atlassian.net/wiki/*
// @run-at       document-start
// @homepageURL  https://github.com/nevdelaporg/tampermonkey-userscripts
// @updateURL    https://raw.githubusercontent.com/nevdelaporg/tampermonkey-userscripts/main/jira-show-full-description.user.js
// @downloadURL  https://raw.githubusercontent.com/nevdelaporg/tampermonkey-userscripts/main/jira-show-full-description.user.js
// @grant        none
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  // Jira keeps all of a long description on the page and only clips it: the element below has a
  // max-height, and a button under it ("Show full description") lifts that.
  // This lifts it with a style rule instead, so nothing is clicked and nothing waits for Jira.
  const CONTENT = '[data-testid="description-field.description-truncation.content"]';
  const TOGGLE = '[data-testid="description-field.description-truncation.toggle"]';

  // Two rules, not one list: a browser without :has() drops a whole rule that uses it, and the button
  // should still be hidden there.
  const css = `
    ${CONTENT} { max-height: none !important; }
    ${TOGGLE} { display: none !important; }
    /* The row that holds the button, which may also draw the fade. Only at the depth seen on the page:
       button, a div, then this div as a child of the content. */
    ${CONTENT} > div:has(> div > ${TOGGLE}) { display: none !important; }
  `;

  const style = document.createElement('style');
  style.id = 'jsfd-style';
  style.textContent = css;
  // At document-start there is no <head> yet.
  const attach = () => { if (!style.isConnected) (document.head || document.documentElement).appendChild(style); };
  // If the page removes it, put it back once the page has loaded. The listener goes in first, so it is
  // there even if the first attempt throws.
  document.addEventListener('DOMContentLoaded', attach, { once: true });
  attach();
})();
