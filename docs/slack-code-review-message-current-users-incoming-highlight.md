# Slack highlight pinned reviews waiting for you

Script: [`slack-code-review-message-current-users-incoming-highlight.user.js`](../slack-code-review-message-current-users-incoming-highlight.user.js)

A Tampermonkey userscript that outlines the pinned messages in a Slack channel of your choice. A pinned message gets a **blue** outline when it **mentions you** (for example `@you`) in its text and **was not posted by you**: a review someone is waiting on you for. A pinned message **you posted** gets a **red** outline: your own review requests still waiting. The outline is a rounded line around the whole message, in the channel's message list, the Pins tab, the thread panel and the Threads view.

It does one thing and has no buttons. It sits alongside [Slack pinned message aging counters](slack-code-review-message-aging.md) and [Slack code review message management](slack-code-review-message-management.md), and the three scripts work independently.

## Installation

Follow the general steps in the [README](../README.md#installation), using `slack-code-review-message-current-users-incoming-highlight.user.js`. Then open the channel in Slack in the browser, click the Tampermonkey icon and choose **Set this channel** under this script. The channel is stored separately for each script, so set it here as well as in the other two.

The desktop Slack app is not supported, because it can't run userscripts.

## Configuration

Edits to `CONFIG` are lost when the script updates, so prefer **Set this channel** for the channel. `myNames` and `myUserIds` can only be set in `CONFIG`, so redo them after an update.

| Option | Default | Meaning |
| --- | --- | --- |
| `channelName`, `workspaceId`, `channelId` | `''` | As in the other scripts. |
| `myUserIds` | `[]` | Extra member IDs (`U…`, or `W…` on Enterprise Grid, where a mention can carry the organisation-wide ID instead of the workspace one) that count as you. Your own ID is read from the Slack session in the browser, so this is only needed if that fails (the console then shows a warning). |
| `myNames` | `[]` | Names as they read in a mention, without the `@`, in any letter case, used for mentions that carry no ID and for recognising your own messages by the sender name Slack shows. Add the name Slack shows beside your own messages (for example your full name). |
| `highlightOwn` | `true` | Outline the pinned messages you posted yourself in red. `false` leaves them plain (they are never blue). |
| `debounceMs` | `250` | Batching delay for DOM changes. |
| `debug` | `false` | Logs to the browser console with the prefix `[slack-code-review-message-current-users-incoming-highlight]`. |

## How it works

- **Finding messages:** the same `data-*` attributes as the other Slack scripts (`data-qa-label="pinned"` and `data-msg-ts` on message containers, `data-item-key` in the Pins tab). It needs no Slack API token and sends nothing anywhere.
- **Threads view:** the page address of the Threads view has no channel, so each thread's root message (the one with the class `p-threads_view_root`) is checked on its own. It counts when its `data-msg-channel-id` is the saved channel and it has Slack's pinned class (`c-message_kit__background--labels--pinned`), because this view has no `data-qa-label`. The replies shown under a root are not highlighted. It needs the channel ID, so a channel set only by `channelName` does not work there; choose **Set this channel**.
- **You:** your member ID is read from the Slack session the web client keeps in `localStorage` (`localConfig_v2`, the same place the management script reads its token from), so the script works for whoever is logged in without setting anything. Nothing is sent anywhere. The ID is looked up again after 30 seconds if it was not found, and is kept per workspace.
- **Mentions:** it looks at the mention elements inside the message text (`.c-member_slug`, or any element marked as a mention or carrying a member ID) and compares the member ID with yours. Anything that carries a member ID without being a mention in the text is skipped: the reply bar, avatars, the sender name, reactions, tooltips and attachments. A mention with no ID is compared by name with `myNames`.
- **Highlighting:** it sets a `data-phn-incoming` attribute on the message (the value `incoming` is blue, `own` is red) and a style rule draws a 2px rounded line as an overlay (`::after`) on top of the message, inside its edges (a line drawn by the message itself is covered at the left and right by Slack's own message elements in the Pins tab). It is an attribute, not a class, because Slack rewrites the class of its own elements when it redraws them. Two highlighted messages that touch (within 2px, in the same pane) share one line: the lower one leaves out its top line, using `data-phn-above` and `data-phn-below`, which the script sets from the messages' positions on each pass and again 600ms later and on window resize, because Slack can move rows without any change the script sees. Every pass recomputes from what is on screen, so unpinning a message or removing the mention takes the highlight off. Touching messages share a line only when they are the same colour; a blue one next to a red one each keep their own line. **A new outline is invisible at first and then fades in** (`data-phn-ready` is not yet set): when a channel loads, Slack is still placing the list items, so two messages that will touch are not touching yet and would each draw a full line, a double line, until they are joined. The script re-measures every 100 ms and shows the outlines once two measurements in a row see every highlighted message with the same size and the same gap to the one before it (scrolling changes neither), or after 1.5 seconds at the most. If working out the shared edges ever fails, the outlines are shown anyway and the error is logged. The shared edges are still re-measured later (after 600 ms and on resize), so a layout that moves after the outlines show is still corrected. Once shown, an outline fades in over a quarter of a second (not when your system asks for reduced motion). So an outline appears a fraction of a second after its message does, and the same happens to messages that scroll into view. If a double line still shows once the outlines are visible, the two messages are more than 2px apart on your layout, which is not a timing problem. Note it down with the two messages' positions (in the console, `el.getBoundingClientRect()` on each of the two elements that have a `data-phn-incoming` attribute shows the gap between one's `bottom` and the other's `top`).
- **Aging badges:** in the message list and the open thread panel (not the Pins tab) the aging counters script's pills sit at the very bottom of the message, so a highlighted message gets 6px of space under them (`padding-bottom` on the `pma-badge` row) to keep the line off the pills. The Pins tab already has room. Without the aging script there is no pill row, so nothing is added and the line sits against the message text.
- **Pins tab filter:** in the Pins tab of the channel a **Mine and for me only** button takes the place of the "Pinned messages" title at the top. When it is on, only the pinned messages you posted (red) or that ask you to review (blue) are shown, with a count such as `3 of 8 shown`. The outlines are set on every pinned message whether the filter is on or not. The on/off state is saved in Tampermonkey's storage, so it stays as it was when you go to another place in Slack and back, or reload. Slack places every item in the list itself, so the script hides the other items and moves the rest up (and shortens the list) with rules in a style element of its own, which are rewritten on every pass; nothing in Slack is changed, and turning the filter off puts everything back.

## Limitations

- **Selectors and the session layout can break.** The mention and sender selectors, and the `localStorage` entry that holds your member ID, are not a public API. If Slack changes them, highlights disappear (they do not appear on the wrong messages). Turn on `debug` and re-inspect.
- **Any mention counts.** It cannot tell a reviewer mention from any other mention of you in the same message.
- **Your own messages are recognised by the sender's member ID when Slack gives one, otherwise by the name shown, matched against `myNames`.** The sender ID normally makes `myNames` unnecessary. If neither matches (for example Slack shows only a name that is not in `myNames`), your own pinned message that mentions you is outlined in blue instead of red. A sender inside a quoted or shared message is ignored.
- **A message that continues a run from you has no name on it.** Slack leaves the sender off a message that follows another from the same person within a few minutes. The script then uses the sender of the nearest message above it that has one, within the message list or the thread panel. It cannot do this when the message above is not drawn: not yet, or because you scrolled it out of the list (the red goes away until you scroll back), and it does not do it in the Pins tab (its items are a list of separate pins, not a run of messages) or in the Threads view, which mixes many threads in one list. In the Threads view a root message with no sender is not recognised as yours.
- **The Pins tab filter needs every pinned message drawn.** Slack draws only the items near the part of the list you are looking at. The filter moves items up and shortens the list, so it works only when all of the pinned messages are drawn (a pin list that fits in what Slack draws, which is the usual case). Otherwise the button shows `list too long to filter, showing all` and the list is left as Slack draws it.
- **Only rendered messages are highlighted.** Slack virtualises the list, so a message scrolled far off-screen is not marked until it renders again.
- **The thread panel is untested.** The Threads view was written from the HTML of one pinned and one unpinned thread, and has had less testing than the message list.

## Manual test checklist

Turn `debug` on if something looks wrong.

**Setup**
- [ ] Before a channel is set, nothing is highlighted and the console shows the "No channel set" warning.
- [ ] Open a channel and choose **Set this channel**: a confirmation appears and matching messages are highlighted without a reload.
- [ ] With nothing set in `CONFIG`, it still highlights messages that mention you, and the console shows no "Could not read your member ID" warning. If it does, add your ID to `myUserIds`.
- [ ] **Clear saved channel** removes the highlights.

**Highlighting**
- [ ] On the Threads view (the sidebar's Threads), a pinned thread from the saved channel that mentions you is outlined; a pinned thread from another channel, or an unpinned one, is not.
- [ ] A pinned message from someone else that mentions you is highlighted in the channel list and in the Pins tab.
- [ ] A pinned message from someone else that does not mention you is not highlighted, even if it mentions other people.
- [ ] An unpinned message that mentions you is not highlighted.
- [ ] Pin and unpin a mentioning message: the highlight appears and goes within about a second.
- [ ] A pinned message you posted is outlined in red, whether or not it mentions anyone, in the channel list, the Pins tab, the thread panel and the Threads view.
- [ ] A pinned message you posted that mentions you is red, not blue.
- [ ] Hover a blue and a red message: the toolbar (emoji, reply, and so on) is drawn over the outline, not under it.
- [ ] Post two pinned review requests in a row within a few minutes (the second has no name shown in the list): both are red, in the message list and in the open thread panel.
- [ ] A pinned message from someone else that follows another message from that person (no name shown) is not red.
- [ ] A red message directly above or below a blue one: each keeps its own full line, and two red ones share one line.
- [ ] With `highlightOwn` set to `false`, your own pinned messages are not outlined.
- [ ] Both light and dark themes show the outline and keep the text readable.
- [ ] The outline is complete on all four sides in the message list and in the Pins tab, with the sides as thick as the top and bottom.
- [ ] Two highlighted messages one above the other show a single line between them, not a double line.
- [ ] On a fresh load of the channel and when switching to it, two highlighted messages one above the other never show a double line, even for a moment. The outlines fade in within about a second of the messages, and do not flash in.
- [ ] With your system set to reduce motion, outlines appear without the fade.
- [ ] With the aging counters script on, there is a gap between the pills and the bottom line in the message list, in the Pins tab and in the open thread panel.
- [ ] Make the window narrow so the Pins tab or thread panel covers the message list: highlighted items in the panel and in the list do not lose a line against each other.
- [ ] A pinned message from someone else that you only replied to in its thread (your avatar in the reply bar, no mention) is not highlighted.
- [ ] A pinned message from someone else that you pinned (a "Pinned by you" label) but that does not mention you is not highlighted.
- [ ] After images load or the window is resized, touching messages still show one line, not two.
- [ ] Edit a message to remove the mention: the highlight goes.
- [ ] Switching to another channel leaves no highlights behind.
- [ ] Open the Pins tab: a **Mine and for me only** button is at the top in place of the "Pinned messages" title and the list looks as before, outlines included.
- [ ] Press it: only red and blue messages remain, with a small space between a red and a blue one, while neighbours of the same colour touch and share one line, as in the message list, the count is right, and the outlines are still there.
- [ ] Scroll the list, open another channel and come back, switch to another tab of the channel panel and back, then reload Slack: the filter is still on, and still off if you left it off.
- [ ] Press it again: every pinned message is back in its old place.
- [ ] In another channel there is no bar and the Pins tab is untouched.
- [ ] With a pin list much taller than the panel (many pins), turning the filter on shows `list too long to filter, showing all` and nothing is hidden or moved.
- [ ] With the filter on, an image or the aging pills growing a kept message does not leave an overlap or a gap.
