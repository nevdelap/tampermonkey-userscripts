# Gerrit Hide Abandoned Related Changes

Script: [`gerrit-hide-abandoned-related-changes.user.js`](../gerrit-hide-abandoned-related-changes.user.js)

Hides abandoned changes in the "Related changes" chain on a Gerrit change page, so the list shows only changes that are still live.

- **Runs on:** any host starting `gerrit.` (the header matches every https page and the script exits unless the host name starts with `gerrit.`). If your Gerrit has a different name, change the host check near the top of the script (see the [README](../README.md#point-a-script-at-your-site)).
- **Needs:** Tampermonkey. No `@grant` permissions, and nothing is sent anywhere.

## Installation

Follow the general steps in the [README](../README.md#installation), using `gerrit-hide-abandoned-related-changes.user.js`.

## How it works

Gerrit's UI is built from web components with shadow DOM, so ordinary selectors can't reach the related-changes list. Twice a second the script:

1. Walks the page, including every open shadow root, looking for `gr-related-change` elements.
2. Reads the `.status` element inside each one. If its text contains `Abandoned`, the script hides the row.
3. It hides the closest `.relatedChangeLine` ancestor, or the `gr-related-change` element itself when there is no such ancestor.

Hiding is visual only (`display: none`). It doesn't change anything in Gerrit.

## Limitations

- **Selectors can break.** It relies on the `gr-related-change` element name and the `.status` and `.relatedChangeLine` classes. If a Gerrit upgrade renames them, nothing is hidden. It fails quietly, with no error message.
- **Hidden rows stay hidden.** The script never un-hides a row. If an abandoned change is restored, it stays hidden until you reload the page.
- **Text matching.** Any status text that contains "Abandoned" matches, so a status that only mentions the word would also be hidden.
- **Polling.** It re-scans every 500 ms rather than reacting to changes, and the scan walks the whole page. A very large page may cost some CPU.
- **Only the related-changes chain.** Abandoned changes elsewhere, such as the dashboard or search results, are left alone.

## Manual test checklist

- [ ] Open a change whose relation chain includes an abandoned change: that row disappears within about a second.
- [ ] Non-abandoned related changes (open, merged) are still shown.
- [ ] A change with no related changes shows no errors in the browser console.
- [ ] Navigate to another change within Gerrit without reloading: abandoned rows in its chain are hidden as well.
- [ ] Reload the page: the behaviour is the same.
