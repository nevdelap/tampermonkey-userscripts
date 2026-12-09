# Gerrit Render right-side HTML

Script: [`gerrit-render-right-side-html.user.js`](../gerrit-render-right-side-html.user.js)

Adds a **Render HTML** button to Gerrit file views of `.html` and `.htm` files. Clicking it opens the proposed (right-hand) side of the diff as a rendered page in a new tab, so you can see what the HTML looks like instead of reading its source.

- **Runs on:** any host starting `gerrit.` (the header matches every https page and the script exits unless the host name starts with `gerrit.`), at `document-start`. If your Gerrit has a different name, change the host check near the top of the script (see the [README](../README.md#point-a-script-at-your-site)).
- **Needs:** Tampermonkey. No `@grant` permissions, and nothing is sent anywhere.

## Installation

Follow the general steps in the [README](../README.md#installation), using `gerrit-render-right-side-html.user.js`.

## Usage

1. Open an HTML file in a Gerrit change. The URL looks like `/c/<project>/+/<change>/<patchset>/<file>.html`.
2. A blue **Render HTML** button appears at the bottom right of the page. It is removed when you navigate to anything that isn't an HTML file.
3. Click it and read the warning, then confirm. Cancel if you haven't reviewed the file.
4. The script expands any collapsed unchanged lines, collects the right-hand source, and opens it in a new tab.

## How it works

1. **Button.** A timer (every 200 ms), a `MutationObserver`, and several navigation and click events check whether the current route is an HTML file, and add or remove the button. Both normal and hash-based Gerrit routes are recognised.
2. **Expanding context.** Gerrit hides long runs of unchanged lines behind "Show Entire File" and "+N common lines" controls, and doesn't put them in the page until expanded. The script clicks "Show Entire File", then keeps clicking visible context controls (up to 25 passes, 200 ms apart) until none remain. Without this the rendered page would be missing lines.
3. **Collecting the source.** It tries several selectors for the right-hand diff column across all shadow roots, keeps only visible, non-context-control elements, joins their text with newlines, and checks that the result looks like HTML (contains both `<` and `>`). If none of the selectors work, it falls back to scanning diff rows.
4. **Rendering.** The source becomes a `text/html` Blob, opened in a new tab through a temporary `blob:` URL that is revoked after 60 seconds. The link uses `rel="noopener noreferrer"`.

## Security

Rendering runs whatever the HTML contains, including scripts, and loads any external content it references. The confirmation prompt exists for that reason. Browsers generally give a `blob:` page the origin of the page that created it, so the rendered page may run with Gerrit's origin and could reach your Gerrit session. Only render HTML you have read and trust, and be especially careful with changes from people you don't know.

## Limitations

- **Right side only.** The left (old) side is never rendered.
- **Text, not the file.** The source comes from the text shown in the diff. Anything Gerrit shortens or doesn't display will be missing, and very large files depend on the 25-pass expansion limit.
- **The diff must be on screen.** Only visible elements are used. If the diff hasn't loaded, you get "Unable to render HTML".
- **Selectors can break.** It relies on Gerrit's diff class names and `data-side` attributes, which are not a public API.
- **Popup blockers.** The new tab is opened after an asynchronous step, so a browser may block it. Allow popups for the Gerrit site if nothing opens.
- **Polling.** The button check runs every 200 ms, on top of the observer and event handlers.

## Manual test checklist

- [ ] On an HTML file in a change, the **Render HTML** button appears at the bottom right.
- [ ] On a non-HTML file, a change overview or the dashboard, the button is absent.
- [ ] Navigating from an HTML file to a non-HTML file (and back) removes and restores the button without reloading.
- [ ] Click and cancel the warning: nothing happens.
- [ ] Click and confirm: a new tab opens showing the rendered right-hand version.
- [ ] A file with long unchanged sections renders completely, with no missing sections.
- [ ] Opening the button on a diff that hasn't loaded shows the error message and doesn't break the page.
- [ ] Allow popups if the new tab was blocked, then retry.
