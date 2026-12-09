# Jenkins Queue Tooltip Fix

Script: [`jenkins-queue-tooltip-fix.user.js`](../jenkins-queue-tooltip-fix.user.js)

Fixes the tooltips on the Jenkins build queue and build list, where they were clipped, hard to read, and full of raw build parameters. The tooltip now shows the Gerrit change subject in a readable box.

- **Runs on:** hosts whose name starts with `build.dev.` (the header matches every https page and the script exits on other hosts). If your Jenkins has a different address, change the host check near the top of the script (see the [README](../README.md#point-a-script-at-your-site)).
- **Needs:** Tampermonkey (it uses `GM_addStyle`). Nothing is sent anywhere.

## Installation

Follow the general steps in the [README](../README.md#installation), using `jenkins-queue-tooltip-fix.user.js`.

## What it changes

- **Un-clips tooltips.** Jenkins places the tooltip inside the build-list card, whose own scrolling cuts it off. The script lets that card overflow so the tooltip is fully visible.
- **Shows the commit subject.** The queue-item tooltip normally dumps every build parameter. When it contains `GERRIT_CHANGE_SUBJECT`, the script replaces the text with just that value, or `(no subject)` if it is empty.
- **Readable styling.** Tooltips get a white background, dark monospace text, a border and shadow, a maximum width of 480 px, and scrolling for tall content.
- **Stays above later rows.** While a tooltip is open, its build row is raised so later rows don't paint over it, and it is put back when the tooltip closes.
- **Cursor-following tooltips for titles.** Elements inside the build list that use a native `title` attribute (such as the Gerrit change links) lose the browser's slow native tooltip and get a styled one that follows the cursor and sits above it. Elements that already have their own tooltip are left alone.

## How it works

A `MutationObserver` on the page body re-checks every open tooltip on each change, because Jenkins sometimes fills in a tooltip's text after inserting its container. New elements are scanned for `title` attributes, and removed tooltips restore their row's original stacking order. Styles are added once through `GM_addStyle`.

## Limitations

- **Only the subject is shown.** The other build parameters are hidden from this tooltip. If you need them, you'd have to change `formatTooltip` in the script.
- **Light styling only.** The tooltip colours are fixed white and dark text, so they don't follow a dark Jenkins theme.
- **Global style change.** Making `.jenkins-card__content` overflow applies to every card the script runs on, not only the queue, and could affect cards that depended on that clipping.
- **Relies on Jenkins internals.** It depends on the tippy tooltip markup (`[data-tippy-root]`, `.tippy-box[data-theme="tooltip"]`), the `.app-builds-container` classes and the `GERRIT_CHANGE_SUBJECT` parameter name. Jenkins upgrades or different job parameters can break it.
- **Whole-page observer.** The observer runs on every page change, including text changes, and re-scans open tooltips each time.
- **One cursor tooltip.** Only one cursor-following tooltip exists at a time, and only for `div[title]` elements inside `.app-builds-container`.

## Manual test checklist

- [ ] Hover a queue item: the tooltip is fully visible (not cut off) and shows the Gerrit change subject.
- [ ] A queue item without a subject shows `(no subject)`.
- [ ] Hover items near the bottom of the list: the tooltip is not hidden under the rows below it.
- [ ] Hover a Gerrit change link in the build list: a styled tooltip follows the cursor above it, and the native browser tooltip does not appear.
- [ ] Move the mouse away: the tooltip disappears and the row's stacking returns to normal.
- [ ] Other Jenkins pages that use cards still look and scroll as before.
