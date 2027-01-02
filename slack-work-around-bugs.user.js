// ==UserScript==
// @name         Slack work around bugs
// @namespace    https://github.com/nevdelap
// @version      1.0.1
// @description  Works around bugs in Slack. Disables "Edit message" in the Pins tab, where it fails and leaves Slack stuck.
// @match        https://app.slack.com/client/*
// @run-at       document-idle
// @homepageURL  https://github.com/nevdelaporg/tampermonkey-userscripts
// @updateURL    https://raw.githubusercontent.com/nevdelaporg/tampermonkey-userscripts/main/slack-work-around-bugs.user.js
// @downloadURL  https://raw.githubusercontent.com/nevdelaporg/tampermonkey-userscripts/main/slack-work-around-bugs.user.js
// @grant        none
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  /* ======================================================================
   * CONFIGURATION
   * ====================================================================== */
  const CONFIG = {
    editTooltip: 'Borked: editing from the Pins tab fails and leaves Slack stuck. Edit the message in the channel instead.',
    debug: false,
  };

  const log = (...args) => { if (CONFIG.debug) console.debug('[slack-work-around-bugs]', ...args); };

  /* ======================================================================
   * Bug 1: "Edit message" in the Pins tab
   * ====================================================================== */
  // Choosing it fails, and Slack then stays stuck until some other message is edited somewhere else.
  // The menu is drawn in its own layer, outside the message, so the menu cannot say where it came
  // from. The last click or key press outside any menu is remembered instead: it is on a Pins tab
  // item or it is not. The item is not removed, which would make the menu look different from every
  // other one. It is struck through, given a tooltip, and blocked.
  const STYLE_ID = 'swb-style';
  const DISABLED_ATTR = 'data-swb-disabled';
  const MENU = '.p-message_actions_menu';
  const EDIT_ITEM = `${MENU} [data-qa="edit_message"]`;
  const EDIT_WRAPPER = '[data-qa="edit_message-wrapper"]';
  const IN_A_MENU = `${MENU}, .ReactModal__Overlay`;

  // A Pins tab item is in the channel's tabs area (tabs_content_container), is keyed "<ts>" or
  // "<channelId>-<ts>", and has no message container inside (the channel's own message list uses the
  // same kind of item, with one). The tabs area is what keeps other lists out: the sidebar, search results.
  function pinsItemOf(target) {
    const item = target && target.closest && target.closest('[data-qa="tabs_content_container"] [data-qa="virtual-list-item"][data-item-key]');
    if (!item) return null;
    if (!/^(?:[A-Z0-9]+-)?\d+\.\d+$/.test(item.getAttribute('data-item-key'))) return null;
    return item.querySelector('[data-qa="message_container"]') ? null : item;
  }

  let fromPins = false;
  function noteSource(e) {
    // A target the page has already removed (a button drawn again between pointerdown and click) says
    // nothing about where the click was.
    if (!e.target || !e.target.isConnected) return;
    if (e.target && e.target.closest && e.target.closest(IN_A_MENU)) return; // working the menu itself says nothing new
    fromPins = !!pinsItemOf(e.target);
  }

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      button[${DISABLED_ATTR}] { text-decoration: line-through !important; opacity: 0.5 !important; }
      [${DISABLED_ATTR}] { cursor: not-allowed !important; }
    `;
    document.head.appendChild(style);
  }

  function disable(button) {
    if (button.hasAttribute(DISABLED_ATTR)) return;
    injectStyle();
    button.setAttribute(DISABLED_ATTR, 'true');
    button.setAttribute('aria-disabled', 'true');
    button.title = CONFIG.editTooltip;
    // The tooltip also goes on the row around the button, which is what the pointer is over at the edges.
    const wrapper = button.closest(EDIT_WRAPPER);
    if (wrapper) { wrapper.title = CONFIG.editTooltip; wrapper.setAttribute(DISABLED_ATTR, 'true'); }
    log('disabled Edit message in the Pins tab');
  }

  // Puts an item back, in case Slack reuses the same menu element for a message that is not in the Pins tab.
  function enable(button) {
    if (!button.hasAttribute(DISABLED_ATTR)) return;
    button.removeAttribute(DISABLED_ATTR);
    button.removeAttribute('aria-disabled');
    button.removeAttribute('title');
    const wrapper = button.closest(EDIT_WRAPPER);
    if (wrapper) { wrapper.removeAttribute('title'); wrapper.removeAttribute(DISABLED_ATTR); }
  }

  // Runs as the page changes, so a menu that Slack draws again is dealt with at once.
  function check() {
    document.querySelectorAll(EDIT_ITEM).forEach(fromPins ? disable : enable);
  }

  // Stops the item doing anything, before Slack's own handlers see the event.
  const BLOCKED_EVENTS = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'keydown', 'keyup'];
  function block(e) {
    const key = e.type === 'keydown' || e.type === 'keyup';
    if (key && e.key !== 'Enter' && e.key !== ' ') return;
    const marked = (el) => !!(el && el.closest && el.closest(`[${DISABLED_ATTR}]`));
    let hit = marked(e.target);
    if (!hit && key) {
      // A menu may act on the item it has marked as active instead of the one with focus.
      const active = document.activeElement;
      const id = active && active.getAttribute && active.getAttribute('aria-activedescendant');
      hit = marked(active) || (!!id && marked(document.getElementById(id)));
    }
    if (!hit) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function start() {
    ['pointerdown', 'click', 'contextmenu', 'keydown'].forEach((type) => document.addEventListener(type, noteSource, true));
    BLOCKED_EVENTS.forEach((type) => document.addEventListener(type, block, true));
    new MutationObserver(check).observe(document.body, { childList: true, subtree: true });
    log('started');
  }

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
