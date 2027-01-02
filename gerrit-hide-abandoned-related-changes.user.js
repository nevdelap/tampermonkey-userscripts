// ==UserScript==
// @name         Gerrit Hide Abandoned Related Changes
// @namespace    http://tampermonkey.net/
// @version      1.0.3
// @description  Hide Abandoned changes in the Gerrit relation chain
// @author       You
// @match        https://*/*
// @homepageURL  https://github.com/nevdelaporg/tampermonkey-userscripts
// @updateURL    https://raw.githubusercontent.com/nevdelaporg/tampermonkey-userscripts/main/gerrit-hide-abandoned-related-changes.user.js
// @downloadURL  https://raw.githubusercontent.com/nevdelaporg/tampermonkey-userscripts/main/gerrit-hide-abandoned-related-changes.user.js
// @grant        none
// ==/UserScript==

(function () {
  'use strict';
  // The header matches every https page, because Tampermonkey cannot match a host by wildcard.
  // Only act on the right host, so no host name has to be written in the repo.
  if (!/^gerrit\./.test(location.hostname)) return;

  function findRelatedChanges(root, found) {
    for (const el of root.querySelectorAll('*')) {
      if (el.tagName === 'GR-RELATED-CHANGE') found.push(el);
      if (el.shadowRoot) findRelatedChanges(el.shadowRoot, found);
    }
    return found;
  }

  function hideAbandoned() {
    for (const change of findRelatedChanges(document.body, [])) {
      const status = change.shadowRoot?.querySelector('.status');
      if (!status || !status.textContent.includes('Abandoned')) continue;
      const line = change.closest('.relatedChangeLine') || change;
      if (line.style.display !== 'none') line.style.display = 'none';
    }
  }

  setInterval(hideAbandoned, 500);

})();
