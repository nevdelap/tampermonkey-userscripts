# Slack mark pinned reviews as reviewed

Script: [`slack-code-review-message-reviewed-mark.user.js`](../slack-code-review-message-reviewed-mark.user.js)

A Tampermonkey userscript that lets you mark a pinned review message as reviewed, and tells you when it needs you again. It works on the messages that [Slack highlight pinned reviews waiting for you](slack-code-review-message-current-users-incoming-highlight.md) outlines in blue (pinned messages from other people that mention you), in the channel's message list, the Pins tab, the thread panel and the Threads view.

Each such message gets a small row with a **Mark reviewed** button. There are three states:

| State | What you see | How it gets there |
| --- | --- | --- |
| Not marked | **Mark reviewed** | The starting state. |
| Reviewed | a green "✓ Reviewed 30 Dec, 14:40" and **Unmark** | You pressed **Mark reviewed**. |
| Needs attention | an amber "● New reply since you reviewed (30 Dec, 14:40)" and **Mark reviewed** | Someone replied after you marked it. Press the button again to mark it reviewed again. |

- **Needs:** the highlight script, version 1.2.0 or later, and Tampermonkey. This script adds nothing to a message the highlight script has not outlined in blue, so it needs no channel, member ID or Slack token of its own, and it sends nothing anywhere.
- **Runs on:** the Slack web client (`https://app.slack.com/client/*`).

## Installation

Follow the general steps in the [README](../README.md#installation), using `slack-code-review-message-reviewed-mark.user.js`, and make sure the highlight script is installed and has its channel set. There is nothing to set in this script. The Tampermonkey menu has **Forget all reviewed marks**.

## Configuration

The `CONFIG` block at the top of the script:

| Setting | Default | Meaning |
| --- | --- | --- |
| `keepDays` | `90` | Marks older than this many days are forgotten. |
| `debounceMs` | `250` | Wait after the page changes before the rows are looked at again. |
| `debug` | `false` | Log to the console (as `console.debug`, so turn on the Verbose level). |

## How it works

- **Which messages:** the highlight script sets `data-phn-incoming="incoming"` on a message that is pinned, from someone else and mentions you (`own`, for your own, gets no row). This script looks for that attribute and adds its row to each such message. A row on a message that stops being highlighted is removed.
- **Where the row goes:** just above the aging counters script's row of pills when that is on the message, otherwise at the end of the message. It is not put inside the pills' row, because the aging script rewrites that row's contents every minute, which would wipe it.
- **Keeping Slack out of the button:** the click, mouse and pointer events, and the Enter and Space keys, stop at the button, so pressing it does not also open the thread or activate a Pins tab item.
- **Stored:** in Tampermonkey's storage for this script (one JSON entry, kept across reloads and Slack sessions), one entry per message, keyed by channel and message time. It holds when you pressed the button (`markedAt`, your clock), the Slack time of the newest reply you had seen (`baseline`), and whether a newer reply has been seen since (`attention`). Entries older than `keepDays` are dropped when the script starts. It is read again on every pass and before each button press, so another Slack tab's changes show up and are not overwritten.
- **Telling that someone replied:** the newest reply's Slack time is compared with `baseline`. It comes from the reply bar under the message (`reply_bar_hover_last_reply`, as the aging script reads it), or in the thread panel and the Threads view from the highest message time among the thread's replies. When you press the button the baseline is the newest reply time shown. If none can be seen, it is the time of the click, so that only replies from then on count.
- **Needs attention is kept:** the first time a newer reply is seen, `attention` is saved in the entry. The Pins tab may not show reply information, and the saved flag makes it show the same state as the message list.

## Limitations

- **Any reply counts, including yours.** The script does not know who wrote the newest reply, so a reply from you after you marked it also makes it ask for attention. Press **Mark reviewed** again.
- **It needs the highlight script.** If that is off, turned off for the channel or older than 1.2.0, no rows appear. A message it does not outline in blue gets no row, including one with no mention of you.
- **Slack does not always draw the time of the last reply.** The aging script has a hint for the same thing. When the reply bar is there but the time is not, the script cannot tell a new reply and the state stays "reviewed". Whether this is common is the first thing to find out in use. If it is, the reply count in the reply bar (it rises with every reply) can be stored as a second signal.
- **Your clock against Slack's.** When no reply time is known at the moment you press the button, the baseline is the click time on your computer's clock. If it is behind Slack's by some seconds, a reply from up to that long before the click is counted as new, and the row turns amber at once.
- **Replies are seen only when drawn.** Slack draws the reply time when the message is on screen in a view that shows it. The Pins tab may not. A reply that arrives while a message is off screen is noticed the next time it is drawn with its reply information. In the Pins tab a mark made with no reply information uses the time of the click.
- **A deleted reply does not undo "needs attention".** Press **Mark reviewed** to clear it.
- **The state is stored in your browser profile for this script.** It does not follow you to another browser or computer.
- **Selectors can break.** `data-qa="reply_bar"`, `reply_bar_hover_last_reply` and the `data-phn-incoming` attribute are not a public API. If Slack renames them, the state stays "reviewed" and never asks for attention again. It fails quietly. Turn on `debug` to see which messages got a row.
- **Written from one view.** The reply selectors come from the aging script and the message list. They have not been checked in the Pins tab.

## Manual test checklist

Turn `debug` on if something looks wrong.

- [ ] A pinned message from someone else that mentions you, and is outlined in blue, has a **Mark reviewed** button. A message of yours, or one that is not outlined, has none.
- [ ] Press it: it shows "✓ Reviewed" with today's time, and an **Unmark** button. Reload the page: it still does.
- [ ] Press **Unmark**: back to **Mark reviewed**.
- [ ] Mark a message reviewed, then have someone (or another account) reply in its thread: the row turns amber, "New reply since you reviewed", within a few seconds in the message list.
- [ ] Press **Mark reviewed** again on it: green again, and the next reply turns it amber once more.
- [ ] A reply made before you pressed the button does not turn it amber.
- [ ] Mark one in the Pins tab: the row shows in the Pins tab and in the message list. After a reply arrives, the Pins tab shows amber too, once the message list has been drawn since.
- [ ] The row also appears and works in the thread panel and in the Threads view.
- [ ] With the aging counters script on, the row sits just above the row of pills, and survives that script's refresh (about once a minute) without blinking or losing a click.
- [ ] In the Pins tab, pressing the button (with the mouse and with Enter) does not open the thread or select the item.
- [ ] Switch to another channel and back: the marks are kept.
- [ ] **Forget all reviewed marks** in the Tampermonkey menu clears them all.
- [ ] Both light and dark themes keep the text readable.
