// ==UserScript==
// @name         Gerrit Review Checkbox Toggle
// @namespace    http://tampermonkey.net/
// @version      1.9.3
// @description  Press \ to toggle the "Mark as reviewed" checkbox on Gerrit diff pages
// @author       You
// @match        https://*/*
// @homepageURL  https://github.com/nevdelaporg/tampermonkey-userscripts
// @updateURL    https://raw.githubusercontent.com/nevdelaporg/tampermonkey-userscripts/main/gerrit-review-checkbox-toggle.user.js
// @downloadURL  https://raw.githubusercontent.com/nevdelaporg/tampermonkey-userscripts/main/gerrit-review-checkbox-toggle.user.js
// @grant        none
// ==/UserScript==

(function () {
  'use strict';
  // The header matches every https page, because Tampermonkey cannot match a host by wildcard.
  // Only act on the right host, so no host name has to be written in the repo.
  if (!/^gerrit\./.test(location.hostname)) return;

  function searchShadowRoot(root) {
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) {
        const checkbox = el.shadowRoot.querySelector('input[type="checkbox"][aria-label="file reviewed"]');
        if (checkbox) return checkbox;
        const found = searchShadowRoot(el.shadowRoot);
        if (found) return found;
      }
    }
    return null;
  }

  function isDiffPage() {
    return /\/c\/.+\/\+\/\d+\/\d+\/.+/.test(window.location.pathname);
  }

  window.addEventListener('keyup', function (e) {
    if (e.key !== '\\') return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const tag = document.activeElement?.tagName;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
    if (document.activeElement?.isContentEditable) return;

    if (!isDiffPage()) return;

    const checkbox = searchShadowRoot(document.body);
    if (checkbox) checkbox.click();
  }, true);

})();
