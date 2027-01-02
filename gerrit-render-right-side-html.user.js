// ==UserScript==
// @name         Gerrit Render right-side HTML
// @namespace    https://github.com/nevdelap
// @version      1.12.4
// @description  Render the right-hand side of a Gerrit HTML diff in a new tab
// @match        https://*/*
// @homepageURL  https://github.com/nevdelaporg/tampermonkey-userscripts
// @updateURL    https://raw.githubusercontent.com/nevdelaporg/tampermonkey-userscripts/main/gerrit-render-right-side-html.user.js
// @downloadURL  https://raw.githubusercontent.com/nevdelaporg/tampermonkey-userscripts/main/gerrit-render-right-side-html.user.js
// @grant        none
// @run-at       document-start
// ==/UserScript==

(() => {
    'use strict';
    // The header matches every https page, because Tampermonkey cannot match a host by wildcard.
    // Only act on the right host, so no host name has to be written in the repo.
    if (!/^gerrit\./.test(location.hostname)) return;

    const BUTTON_ID = 'tm-render-gerrit-html';
    const STYLE_ID = `${BUTTON_ID}-styles`;
    const UPDATE_INTERVAL_MS = 200;

    let updateScheduled = false;

    function getCurrentRoutePath() {
        let path = window.location.pathname;

        /*
         * Support Gerrit installations using hash-based client-side routing.
         */
        if (window.location.hash.startsWith('#/')) {
            path = window.location.hash
                .slice(1)
                .split('?')[0];
        }

        try {
            return decodeURIComponent(path).replace(/\/+$/, '');
        } catch {
            return path.replace(/\/+$/, '');
        }
    }

    function isHtmlFileUrl() {
        const path = getCurrentRoutePath();

        return /^\/c\/.+\/\+\/.+\.html?$/i.test(path);
    }

    function queryAllDeep(selector, root = document) {
        const results = [...root.querySelectorAll(selector)];

        for (const element of root.querySelectorAll('*')) {
            if (element.shadowRoot) {
                results.push(
                    ...queryAllDeep(selector, element.shadowRoot)
                );
            }
        }

        return results;
    }

    function isVisible(element) {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);

        return (
            rect.width > 0 &&
            rect.height > 0 &&
            style.display !== 'none' &&
            style.visibility !== 'hidden'
        );
    }

    function normaliseLine(line) {
        return line.replace(/ /g, ' ');
    }

    function wait(ms) {
        return new Promise(resolve => window.setTimeout(resolve, ms));
    }

    function findByVisibleText(selector, textFragment) {
        return queryAllDeep(selector)
            .filter(isVisible)
            .find(element => element.textContent?.trim().includes(textFragment));
    }

    function clickShowEntireFile() {
        const control =
            findByVisibleText('a, button, gr-button, paper-button', 'Show Entire File') ||
            findByVisibleText('a, button, gr-button, paper-button', 'Show entire file');

        if (control) {
            control.click();
            return true;
        }

        return false;
    }

    function findContextExpandButtons() {
        const hosts = queryAllDeep('gr-context-controls');
        const buttons = [];

        for (const host of hosts) {
            const root = host.shadowRoot || host;
            buttons.push(...root.querySelectorAll('button'));
        }

        /*
         * Fallback for older Gerrit UIs that render context controls as
         * plain elements instead of the gr-context-controls custom element.
         */
        if (!buttons.length) {
            buttons.push(
                ...queryAllDeep('.contextControl button, .contextControl a')
            );
        }

        return buttons.filter(isVisible);
    }

    /*
     * Gerrit collapses long runs of unchanged lines behind
     * "+N common lines" / "Show Entire File" controls and only renders them
     * into the DOM once expanded. Scraping before expanding produces
     * truncated, malformed HTML, so we force everything open first and let
     * the DOM settle between passes.
     */
    async function expandAllCollapsedContext() {
        clickShowEntireFile();
        await wait(300);

        for (let attempt = 0; attempt < 25; attempt++) {
            const buttons = findContextExpandButtons();

            if (!buttons.length) {
                return;
            }

            buttons.forEach(button => button.click());
            await wait(200);
        }
    }

    function getRightSideHtml() {
        const selectors = [
            'td.content.right .contentText',
            'td.content.right',
            'td.line_content.right',
            '.right .contentText',
            '[data-side="right"] .contentText',
            '[data-side="right"]'
        ];

        for (const selector of selectors) {
            const elements = queryAllDeep(selector)
                .filter(isVisible)
                .filter(element => !element.closest('.contextControl'));

            if (!elements.length) {
                continue;
            }

            const source = elements
                .map(element => element.textContent ?? '')
                .map(normaliseLine)
                .join('\n')
                .trim();

            if (source.includes('<') && source.includes('>')) {
                return source;
            }
        }

        const lines = queryAllDeep('gr-diff-line, .diff-row, tr')
            .map(row => {
                const rightSide = row.querySelector(
                    [
                        'td.content.right',
                        'td.line_content.right',
                        '[data-side="right"]',
                        '.right .contentText'
                    ].join(', ')
                );

                return rightSide?.textContent ?? null;
            })
            .filter(line => line !== null)
            .map(normaliseLine);

        const source = lines.join('\n').trim();

        if (source.includes('<') && source.includes('>')) {
            return source;
        }

        throw new Error(
            'Could not find the right-hand HTML source. Ensure the diff is visible.'
        );
    }

    function confirmRenderingRisk() {
        return window.confirm(
            'Warning: This HTML may run scripts or load external content. ' +
            'Continue only if you have reviewed it and accept the risk.'
        );
    }

    function openHtmlInNewTab(html) {
        const blob = new Blob([html], {
            type: 'text/html;charset=utf-8'
        });

        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');

        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.style.display = 'none';

        document.documentElement.appendChild(link);
        link.click();
        link.remove();

        window.setTimeout(() => {
            URL.revokeObjectURL(url);
        }, 60_000);
    }

    async function renderHtml() {
        if (!isHtmlFileUrl() || !confirmRenderingRisk()) {
            return;
        }

        try {
            await expandAllCollapsedContext();
            openHtmlInNewTab(getRightSideHtml());
        } catch (error) {
            const message =
                error instanceof Error ? error.message : String(error);

            window.alert(`Unable to render HTML:\n\n${message}`);
        }
    }

    function addButtonStyles() {
        if (document.getElementById(STYLE_ID)) {
            return;
        }

        const style = document.createElement('style');

        style.id = STYLE_ID;
        style.textContent = `
            #${BUTTON_ID} {
                position: fixed !important;
                right: 20px !important;
                bottom: 20px !important;
                top: auto !important;
                left: auto !important;
                z-index: 2147483647 !important;

                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                gap: 7px !important;

                margin: 0 !important;
                padding: 10px 16px !important;
                border: 1px solid #1967d2 !important;
                border-radius: 8px !important;

                background:
                    linear-gradient(
                        135deg,
                        #1a73e8,
                        #1967d2
                    ) !important;

                color: #fff !important;
                font: 600 13px Arial, sans-serif !important;
                letter-spacing: 0.1px !important;
                text-transform: none !important;

                cursor: pointer !important;
                user-select: none !important;

                box-shadow:
                    0 3px 8px rgba(26, 115, 232, 0.30),
                    0 1px 2px rgba(0, 0, 0, 0.20) !important;

                transition:
                    transform 140ms ease,
                    box-shadow 140ms ease,
                    filter 140ms ease,
                    border-color 140ms ease !important;
            }

            #${BUTTON_ID}::before {
                content: "↗";
                display: inline-block;
                font-size: 15px;
                line-height: 1;
                transition: transform 140ms ease;
            }

            #${BUTTON_ID}:hover {
                transform: translateY(-2px) scale(1.03);
                filter: brightness(1.08);
                border-color: #174ea6 !important;

                box-shadow:
                    0 7px 16px rgba(26, 115, 232, 0.40),
                    0 2px 4px rgba(0, 0, 0, 0.20) !important;
            }

            #${BUTTON_ID}:hover::before {
                transform: translate(1px, -1px);
            }

            #${BUTTON_ID}:active {
                transform: translateY(1px) scale(0.97);
                filter: brightness(0.92);

                box-shadow:
                    0 2px 4px rgba(26, 115, 232, 0.25),
                    inset 0 2px 4px rgba(0, 0, 0, 0.18) !important;
            }

            #${BUTTON_ID}:focus-visible {
                outline: 3px solid rgba(26, 115, 232, 0.35) !important;
                outline-offset: 3px !important;
            }

            @media (prefers-reduced-motion: reduce) {
                #${BUTTON_ID},
                #${BUTTON_ID}::before {
                    transition: none !important;
                }
            }
        `;

        (document.head || document.documentElement).appendChild(style);
    }

    function createButton() {
        if (!document.documentElement) {
            return;
        }

        if (document.getElementById(BUTTON_ID)) {
            return;
        }

        addButtonStyles();

        const button = document.createElement('button');

        button.id = BUTTON_ID;
        button.type = 'button';
        button.textContent = 'Render HTML';
        button.title = 'Render the proposed HTML file in a new tab';

        button.style.setProperty('position', 'fixed', 'important');
        button.style.setProperty('right', '20px', 'important');
        button.style.setProperty('bottom', '20px', 'important');
        button.style.setProperty('top', 'auto', 'important');
        button.style.setProperty('left', 'auto', 'important');
        button.style.setProperty('z-index', '2147483647', 'important');

        button.addEventListener('click', renderHtml);

        document.documentElement.appendChild(button);
    }

    function removeButton() {
        document.getElementById(BUTTON_ID)?.remove();
    }

    function updateButton() {
        if (isHtmlFileUrl()) {
            createButton();
        } else {
            removeButton();
        }
    }

    function scheduleUpdate() {
        if (updateScheduled) {
            return;
        }

        updateScheduled = true;

        requestAnimationFrame(() => {
            updateScheduled = false;
            updateButton();
        });
    }

    function observePage() {
        if (!document.documentElement) {
            window.setTimeout(observePage, 10);
            return;
        }

        const observer = new MutationObserver(scheduleUpdate);

        observer.observe(document.documentElement, {
            childList: true,
            subtree: true
        });
    }

    /*
     * Run continuously because Gerrit changes routes without loading a new
     * document. This does not depend on Gerrit's navigation events.
     */
    window.setInterval(updateButton, UPDATE_INTERVAL_MS);

    window.addEventListener('popstate', scheduleUpdate);
    window.addEventListener('hashchange', scheduleUpdate);
    window.addEventListener('pageshow', scheduleUpdate);
    window.addEventListener('load', scheduleUpdate);

    document.addEventListener('click', () => {
        scheduleUpdate();

        window.setTimeout(updateButton, 50);
        window.setTimeout(updateButton, 200);
        window.setTimeout(updateButton, 500);
        window.setTimeout(updateButton, 1000);
    }, true);

    observePage();
    updateButton();
})();
