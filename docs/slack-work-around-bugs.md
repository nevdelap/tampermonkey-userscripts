# Slack work around bugs

Script: [`slack-work-around-bugs.user.js`](../slack-work-around-bugs.user.js)

A Tampermonkey userscript that works around bugs in Slack's web client. Each workaround is a numbered section below, and new ones are added here as they turn up. It has no buttons and little to configure (see Configuration).

- **Runs on:** the Slack web client (`https://app.slack.com/client/*`).
- **Needs:** Tampermonkey. No `@grant` permissions, and nothing is sent anywhere.

## Installation

Follow the general steps in the [README](../README.md#installation), using `slack-work-around-bugs.user.js`. There is no channel to set.

## Configuration

The `CONFIG` block at the top of the script:

| Setting | Default | Meaning |
| --- | --- | --- |
| `editTooltip` | "Borked: editing from the Pins tab fails and leaves Slack stuck. Edit the message in the channel instead." | The tooltip on the disabled **Edit message** item. |
| `debug` | `false` | Log to the console (as `console.debug`, so turn on the Verbose level) each time an item is disabled. |

## Workarounds

### 1. "Edit message" in the Pins tab

**The bug:** in the Pins tab, choosing **Edit message** in a message's **More actions** menu fails, and Slack then stays stuck until some other message is edited somewhere else.

**The workaround:** in the Pins tab only, the **Edit message** item is struck through, dimmed, given a tooltip that says it is borked, and blocked, so choosing it does nothing. It is not removed, so the menu looks the same as every other message menu. Everywhere else (the channel's message list, the thread panel, the Threads view) editing is untouched.

**How it works**

- The menu is drawn in its own layer (`.p-message_actions_menu`, inside a `ReactModal`), outside the message, so it cannot tell where it was opened from. The script instead remembers the last click, right-click or key press made outside any menu, and whether it was on a Pins tab item. A Pins tab item is a `virtual-list-item` inside the channel's tabs area (`data-qa="tabs_content_container"`) whose `data-item-key` is `<ts>` or `<channelId>-<ts>` and that holds no `message_container` (the message list's items hold one). The tabs area keeps other lists out: the channel sidebar, and search results (which are not list items at all).
- A `MutationObserver` on the page looks for the **Edit message** item (`[data-qa="edit_message"]`) each time the page changes. When the last click was in the Pins tab it marks the item (`data-swb-disabled`, `aria-disabled`, a `title` on the button and on its row). When the last click was not, it removes those marks, in case Slack reuses the same element.
- A style rule draws the strike-through, dimming and `not-allowed` cursor.
- Capture-phase listeners on the document (pointer, mouse, click and the Enter and Space keys) stop events on a marked item before Slack's own handlers see them. For a key press the focused item, and the one named by `aria-activedescendant`, are checked as well, in case the menu acts on its "active" item. Other keys, such as the arrows, still move around the menu. A click whose target the page has already removed is ignored when working out where the click was.

## Limitations

- **Selectors can break.** It relies on `.p-message_actions_menu`, `data-qa="edit_message"` and `data-qa="edit_message-wrapper"`, which are not a public API. If Slack renames them, the item is no longer disabled (the bug returns). It fails quietly.
- **Only the "More actions" menu is covered.** If the Pins tab has another way to edit (a pencil on the hover toolbar, or a keyboard shortcut) it is not blocked. If you find one, turn on `debug` and note what it is, so it can be added here.
- **The source is the last click.** If the menu is opened without a click, right-click or key press outside a menu (unusual), the script uses what it last saw.
- **The Pins tab is recognised by where it is and the shape of its items.** If Slack changes the tabs area or the item keys, Edit message is no longer disabled there. Other lists that show messages (Saved items, Activity, canvas comments) were not checked: they are expected to be outside the tabs area, so Edit message is left alone in them, but that is not confirmed.
- **The tooltip is the browser's.** It is a `title`, so it appears after a short hover, not at once.
- **Written from one menu.** The selectors come from the console output of one menu in one private channel in one browser. A direct message or a public channel may be laid out differently.

## Manual test checklist

Turn `debug` on if something looks wrong; the console then shows "disabled Edit message in the Pins tab".

- [ ] In the Pins tab, open **More actions** on a message you posted: **Edit message** is struck through and dimmed.
- [ ] Hover it: the tooltip says it is borked.
- [ ] Click it: nothing happens and the menu stays as it was. Slack does not get stuck.
- [ ] With the keyboard (arrow to it, Enter or Space): nothing happens. The arrows still move through the menu.
- [ ] Right-click a pinned message in the Pins tab, if that opens the same menu: the same item is disabled.
- [ ] The other items in that menu (copy link, unpin, and so on) still work.
- [ ] In the channel's message list, the same **Edit message** item is normal and works.
- [ ] Open the menu in the Pins tab, close it, then open it on a message in the list: the item is normal.
- [ ] Open the menu in the list, close it, then open it in the Pins tab: the item is disabled.
- [ ] A message in the thread panel can still be edited.
- [ ] In the search page, **Edit message** on one of your own results is normal (if it can be chosen there).
- [ ] In Saved items and in Activity, if they offer **Edit message**, it is normal.
- [ ] The Pins tab of a public channel and of a direct message: **Edit message** is disabled there too.
