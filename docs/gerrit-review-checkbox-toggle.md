# Gerrit Review Checkbox Toggle

Script: [`gerrit-review-checkbox-toggle.user.js`](../gerrit-review-checkbox-toggle.user.js)

Press `\` (backslash) on a Gerrit diff page to toggle the "Mark as reviewed" checkbox for the file you are looking at, without reaching for the mouse.

- **Runs on:** any host starting `gerrit.` (the header matches every https page and the script exits unless the host name starts with `gerrit.`). If your Gerrit has a different name, change the host check near the top of the script (see the [README](../README.md#point-a-script-at-your-site)).
- **Needs:** Tampermonkey. No `@grant` permissions, and nothing is sent anywhere.

## Installation

Follow the general steps in the [README](../README.md#installation), using `gerrit-review-checkbox-toggle.user.js`.

## Usage

Open a file's diff (the URL looks like `/c/<project>/+/<change>/<patchset>/<file>`), then press `\`. The checkbox is clicked exactly as if you had clicked it, so Gerrit saves the reviewed state as normal.

## How it works

On `keyup` the script:

1. Ignores any key other than `\`, and ignores it when Ctrl, Cmd or Alt is held.
2. Ignores it while an `<input>`, `<textarea>` or `<select>` has focus, or while an editable element has focus, so typing a backslash in a comment doesn't toggle anything.
3. Ignores it on pages that aren't a diff page.
4. Searches every open shadow root for `input[type="checkbox"][aria-label="file reviewed"]` and clicks it.

If no checkbox is found, nothing happens.

## Limitations

- **Typing in Gerrit's own text boxes.** The focus check uses `document.activeElement`, which reports the outer component rather than an input inside its shadow DOM. If Gerrit's comment editor works that way, a backslash typed there could also toggle the checkbox. If you hit this, tell us so the check can be made deeper.
- **Selector can break.** It relies on the checkbox's `aria-label="file reviewed"`. If Gerrit changes that label, the shortcut stops working, with no error.
- **No feedback of its own.** The only sign is the checkbox changing. Nothing is shown if no checkbox was found.
- **Keyboard layouts.** The key is matched as the character `\`, which may need a different key combination on non-US layouts.
- **Fires on key release.** The toggle happens on `keyup`, so holding the key doesn't repeat it.

## Manual test checklist

- [ ] On a file diff, pressing `\` toggles the "Mark as reviewed" checkbox, and pressing it again toggles it back.
- [ ] The reviewed state is still correct after reloading the page.
- [ ] Pressing `\` with Ctrl, Cmd or Alt held does nothing.
- [ ] Typing `\` in the search box does nothing to the checkbox.
- [ ] Typing `\` in a comment text box: the checkbox does not toggle (see the first limitation).
- [ ] On a change overview page or a dashboard, pressing `\` does nothing.
