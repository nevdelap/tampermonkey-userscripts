# Slack code review message management

Script: [`slack-code-review-message-management.user.js`](../slack-code-review-message-management.user.js)

A Tampermonkey userscript that adds a **Complete** button under each pinned message in a Slack channel of your choice (for example `#my-channel`). One click does three things to that message:

1. Replaces each `🤪` (`:zany_face:`), `:claude:` or `:waiting-for-review:` emoji in the message text with **Merged.** followed by `:thin-tick:`, or **Reviewed.** after a Jira or Confluence link (a ticket or page is not merged).
2. Adds a `:tickdone:` reaction.
3. Unpins it.

The button appears in the channel's message list, the Pins tab, the thread panel and the Threads view (on the root of a pinned thread from the saved channel, with its channel read from the message). It needs the channel ID, so choose **Set this channel**; a channel set only by `channelName` does nothing there. It sits alongside the badges from [Slack pinned message aging counters](slack-code-review-message-aging.md), and with the blue outline from [Slack highlight pinned reviews waiting for you](slack-code-review-message-current-users-incoming-highlight.md). The scripts work independently.

On **unpinned** messages in the channel list that contain a Gerrit, GitHub, Jira or Confluence link, a **In Review** button does the reverse: it turns any **Merged.** or **Reviewed.** `:thin-tick:` back into `:waiting-for-review:` (a message is never both), adds `:waiting-for-review:` after every review link (Gerrit, GitHub, or any link on `*.atlassian.net`, `jira.*` or `confluence.*`) that does not already have a waiting emoji (`:waiting-for-review:` or `🤪`) right after it, removes your `:tickdone:` reaction if it has one, then pins the message. Gerrit hosts are matched as `gerrit.*`, GitHub as `github.com`, and Jira and Confluence as any link on `*.atlassian.net` (boards, searches and space pages as well as issues and pages), `jira.*` and `confluence.*`; change `reviewLinkHosts` for other hosts. On a message with two or more links, the per-link buttons are numbered by Gerrit change, GitHub pull request or issue number, Jira issue key (`ABC-123`) or Confluence page ID. It is not shown in threads or the Pins tab.

## Installation

Follow the general steps in the [README](../README.md#installation), using `slack-code-review-message-management.user.js`. Then open the channel in Slack in the browser, click the Tampermonkey icon and choose **Set this channel** under this script. The channel is stored separately for each script, so set it here as well as in the aging script.

The desktop Slack app is not supported, because it can't run userscripts.

## Configuration

Edits to `CONFIG` are lost when the script updates, so prefer **Set this channel** for the channel.

| Option | Default | Meaning |
| --- | --- | --- |
| `channelName`, `workspaceId`, `channelId` | `''` | As in the aging script. |
| `waitingEmojiNames` | `['waiting-for-review', 'zany_face', 'claude']` | Emoji names (without colons) to replace. |
| `waitingUnicode` | `['🤪']` | Literal unicode characters to replace. |
| `replacementText` | `'Merged.'` | Bold text put where each waiting emoji was (a space and the emoji follow). |
| `reviewedText` | `'Reviewed.'` | The same, but after a link on one of the `reviewedLinkHosts`. |
| `reviewedLinkHosts` | `[/\.atlassian\.net$/i, /^jira\./i, /^confluence\./i]` | Link hosts (Jira and Confluence) whose links get `reviewedText` instead of `replacementText` when completed. |
| `replacementEmoji` | `'thin-tick'` | Emoji put after that text. |
| `doneReaction` | `'tickdone'` | Reaction added to the message. |
| `maxAgeDays` | `30` | Only messages posted in the last this-many days get buttons. Older ones, pinned or not, are ignored. |
| `buttonLabel` | `'Complete'` | Text on the button. |
| `linkReviewLabel` | `'Review'` | Text on the per-link button that puts a completed link (merged or reviewed) back in review (`Review 167747`). |
| `pinButtonLabel` | `'In Review'` | Text on the pin button. |
| `reviewLinkHosts` | `[/^github\.com$/i, /^gerrit\./i, /\.atlassian\.net$/i, /^jira\./i, /^confluence\./i]` | Link host patterns that get the waiting emoji: GitHub, Gerrit, any link on `*.atlassian.net` (Jira and Confluence, including boards, searches and space pages), and self-hosted `jira.*` and `confluence.*`. |
| `waitingEmoji` | `'waiting-for-review'` | Emoji added after review links. |
| `confirmFirst` | `false` | Ask for confirmation before acting. |
| `cycleDebounceMs` | `1000` | How long after your last click on a waiting emoji the review level is changed in Slack (see Review level). |
| `debug` | `false` | Logs to the browser console with the prefix `[slack-code-review-message-management]`. |

Author lookup failures are always logged to the console with the prefix `[slack-code-review-message-management]`.

## How it works

- **Finding messages:** the same `data-*` attributes as the aging script (`data-qa-label="pinned"` and `data-msg-ts` on message containers, `data-item-key` in the Pins tab). The channel ID comes from the page URL.
- **Making the change:** Slack has no page control for editing a message from a script, so the script calls Slack's web API (`conversations.history`, `chat.update`, `reactions.add`, `pins.remove`, and `emoji.list`, when the waiting emoji's picture is needed) from the Slack page through Tampermonkey's request function (`GM_xmlhttpRequest`, allowed to reach `slack.com` only, which avoids the browser blocking a direct call), using the session token the web client keeps in `localStorage` (`localConfig_v2`) and your `d` cookie. This is your own logged-in session, and nothing is sent to any other host. There is no Slack app or OAuth token.
- **Editing the text:** it edits the message's rich text blocks in place, so links, formatting and mentions are kept, and sets the plain text to match. If the message has no waiting emoji, the text is not touched.
- **Order and failure:** edit, then react, then unpin. If a step fails, an alert says so and the message stays pinned, so you can click the button again. Repeating is safe: an existing reaction is accepted, and an already-removed pin is accepted.

## Limitations

- Buttons only show on your own messages from the last `maxAgeDays` (30) days, because Slack only lets you edit your own messages and older ones are not of interest. The script loads the authors of that whole window once per channel, with up to 10 `conversations.history` calls of 200 messages each (a channel with more than 2000 messages in the window would miss its oldest ones, so on a very busy channel lower `maxAgeDays`; the same cap applies to a reload after a long gap, such as a laptop asleep overnight on a very busy channel), plus `auth.test` for your user ID, and remembers them per channel, so buttons appear shortly after the page loads. A message newer than the last load triggers one reload, which asks only for what is newer than the last load (less two minutes for clock differences) and adds it to what is known, so a new message costs one call, not a reload of the whole window. Messages it cannot load (for example thread replies) get no button. If the lookup fails (for example a passing network or rate-limit error), a warning is logged and it tries again after 30 seconds, so buttons come back without a page reload.
- It relies on Slack's undocumented session storage layout and on the web API accepting the client token. If Slack changes either, the button shows an alert with the error.
- Only root messages are handled, not pinned thread replies.
- The Threads view is lightly tested: it was written from the HTML of one pinned and one unpinned thread.
- The emoji `thin-tick` and `tickdone` must exist in the workspace.
- Slack marks the edited message "(edited)".

## Manual test checklist

1. Set the channel, reload, and check each pinned message in the channel has a **Complete** button, and unpinned messages do not.
2. Pin a test message with two Gerrit links, each followed by `:waiting-for-review:`. Check the buttons are **Complete** buttons showing each change number, and **Complete all**. Click the second one: only the second link gets `Merged. ✔`, the message stays pinned, and the buttons become a **Complete** and a **Review** for the changes. Click the **Review** button: the waiting emoji is back. Complete both one at a time: after the last, the reaction is added and the pin is gone.
3. Post an unpinned test message with a Jira link (`.../browse/ABC-123`) and a Confluence link (`.../wiki/spaces/X/pages/12345`). Check it gets **In Review**, and that clicking it pins the message and puts `:waiting-for-review:` after both links. Pinned with two links, the buttons read **Complete ABC-123** and **Complete 12345**.
4. Pin a test message containing `:waiting-for-review:` and `🤪`, click **Complete**, and check both became `Merged. ✔`, the `:tickdone:` reaction is there and the pin is gone.
5. Pin a test message with a Gerrit link and a Jira link, each followed by `:waiting-for-review:`. Click **Complete all**: the Gerrit link gets **Merged.** `✔` and the Jira link gets **Reviewed.** `✔`, both bold. Put one back with **Review ABC-123** or **In Review**: the waiting emoji returns for either word. A message with only a Jira link completed with the single **Complete** button reads **Reviewed.** `✔`.
6. Repeat on a message with a link and bold text, and check the formatting is kept.
7. Click it on a pinned message with no waiting emoji: only the reaction and unpin should happen.
8. Check that messages from other people, pinned or not, have no button.
9. Check the button also appears in the Pins tab and in the thread panel.
10. With the aging script on as well, check the badges and button both show and nothing flickers.
11. Click a waiting emoji three times quickly: each click shows the next level in place of the emoji, pulsing (two eyes, then 🤪, then one eye again), and no edit is made. Click it twice and wait: one edit, to level 3 from level 1.
12. Write a pinned message with two review links, each followed by a description and then the waiting emoji at the end of its line (not straight after the link): both get a **Complete N** button, and each one changes only its own emoji. **Review N** puts that link's emoji back, after the description.
13. A link with another review link, or a line break and some description, between it and a waiting emoji gets no button for that emoji.
14. A link followed by `:claude:` gets its own **Complete N** button, and Complete turns it into **Merged.** and the tick. Clicking a waiting emoji on your own pinned message cycles one eye, two eyes, `🤪`, `:claude:`, then back to one eye. A Confluence short link (`/wiki/x/RgCgY`) is labelled by its code (`RgCgY`, same case as in the link), not by its place in the message.
15. Check the look of the buttons: **In Review** and the per-link **Review** buttons are clear (a thin grey border, no grey fill, a light shade on hover), the same as the **Mark reviewed** button, and **Complete** stays solid green.

## One of each

- A message never has more than one button row. The script keeps the first correct one and removes any others, found at any depth, and a second copy of the script uses the same marker, so it cannot add another. If you installed the script under an earlier name, delete the old copy in Tampermonkey: Tampermonkey treats a renamed script as a new one, and both copies would act on every click.
- A second click while an action is running is ignored.
- The edits never put a second `Merged. :thin-tick:` or `:waiting-for-review:` next to one that is already there.

## Completing one link at a time

When a pinned message has two or more review links (Gerrit, GitHub, Jira or Confluence), each link gets its own button. A link that is waiting has **Complete 167746**, **Complete 167747** and so on: it turns only that link's waiting emoji into **Merged.** `:thin-tick:` (**Reviewed.** for a Jira or Confluence link), and the message stays pinned. A link that is merged has **Review 167746** and so on, which put the waiting emoji back for that link only. The number is the Gerrit change number, the GitHub pull request or issue number, the Jira issue key (such as `ABC-123`, from `/browse/ABC-123`) the Confluence page ID (from `/pages/12345`) or short link code (`RgCgY`, from `/wiki/x/RgCgY`, in the same case as in the link) in the link; if none can be read from the URL, it is the link's place among the message's links. **Complete all** (shown while two or more links are waiting) does everything at once.

When the last waiting emoji is merged one link at a time, the `:tickdone:` reaction is added and the message is unpinned, as **Complete all** does. If every link is merged but the message is still pinned, a plain **Complete** finishes it. With one link in the message there is just **Complete**.

If the links in the message no longer match the buttons (the message was edited), nothing is changed and an alert says to reload Slack.

### Which emoji belongs to which link

A link's waiting emoji usually comes straight after it (`link :waiting-for-review:`), but it may also come after a description on the same line (`link Adds the summary job. :waiting-for-review:`). The emoji belongs to the **nearest review link before it**, when **no other review link and no line break are between them** (and, in a bulleted list, they are in the same list item). So in a message like

```
Merge 3rd. <gerrit link> Adds the summary job, which fails. :waiting-for-review:
Merge 2nd. <gerrit link> Makes the summary model filterable. :waiting-for-review:
```

each link has its own **Complete 166751** and **Complete 166899**. A waiting emoji with a line break and some other text between it and a link, or another review link, does not belong to that link. (An emoji that is the only thing on the next line, with nothing at all between, still counts as straight after the link.) A link in a quote or code block does not take an emoji from the next block. The **In Review** button does not add a second waiting emoji to a link that already has one on its line. If a link has its own emoji straight after it and a second waiting emoji later on the same line, both count as that link's: **Complete N** changes the one straight after it first and, pressed again, the later one, and **Review N** shows only when both are done. **Complete all**, and **In Review** on a whole message, change every waiting emoji (or every **Merged.** tick) in the message, wherever it is.

## One Merged. or Reviewed. per link, and the subject line

Messages completed before this feature keep `Merged.` after a Jira or Confluence link; completing again leaves them as they are. The words are only recognised as whole words, so a text that merely ends in "unreviewed." before a tick is not touched.

- **Complete** turns every waiting emoji into its own **Merged.** `:thin-tick:`, so each review link ends up with one. The word depends on the nearest review link before the emoji (a link to a Slack message or another site is not counted): **Reviewed.** after a Jira or Confluence link (see `reviewedLinkHosts`), otherwise **Merged.** (also when no link comes before the emoji). A run with nothing between (two waiting emoji in a row, or a repeated **Merged.** `:thin-tick:`) becomes a single one.
- **In Review** also checks the first line of the message, which should be a list of people (mentions) followed by a subject, for example `@alice @bob: Fix the load job`. Any part of the subject that is not bold is made bold. The people and a separator such as `:` or `,` are left alone, and only the first line is touched. If the first line has no mention, nothing is bolded, because there is nothing to tell the subject from.

## Review level

On one of your own pinned (in review) messages, click a waiting emoji to cycle the level of review expected:

| Shown | Meaning |
| --- | --- |
| `:waiting-for-review:` | A normal review. |
| `:waiting-for-review::waiting-for-review:` | A more thorough review. |
| `🤪` | A sanity check. |
| `:claude:` | Review it with Claude. |

A `:claude:` anywhere in one of your pinned messages counts as a waiting emoji, so **Complete** turns it into **Merged.** too, even if you only used it as decoration.

Each click moves to the next one and wraps from `:claude:` back to one. Clicks are debounced: each click shows at once, pulsing in place of the real emoji, what the message will look like (one eye, two eyes, `🤪` or `:claude:`), and the message is edited once, `cycleDebounceMs` (1 second) after your last click, going straight to the level you ended on. If you click all the way round to where you started, nothing is changed. When a message has a waiting emoji after each of several links, each group is cycled on its own: the group you click. The pointer turns into a hand over the emoji only on messages where this works. Clicks on the emoji in the reactions bar are ignored.

Clicks made while an edit is going through carry on from the level that edit is setting; click the pulsing emoji to carry on. The pulse stops, and the real emoji come back, when Slack has redrawn the message with the new level, or at most about 3 seconds after the change was accepted (it also stops when the change fails, and an alert appears). The change takes two calls to Slack, to read the message and then to edit it, plus the time Slack takes to redraw. The pulsing copy of the waiting emoji is drawn from a copy of its markup that the script remembers (in Tampermonkey storage, per emoji name) whenever a waiting emoji has been on the page, so it also works when the message shows `🤪` and no eye is visible; until one has been seen it uses the emoji's picture from Slack's emoji list (one `emoji.list` call, at most once per page load, and again after a failed attempt), and only if that fails the text `:waiting-for-review:`.

It finds the emoji on the page through the `data-stringify-emoji` attribute Slack puts on them, and counts groups in reading order to know which one you clicked. If a click does nothing, turn on `debug` and look for `cycle` lines in the console.

## Where the buttons sit

When the aging counters script's badges (Posted, Last reply) are on the message, the button sits at the right end of that row, so it takes no extra line. Otherwise, when a message has reactions, the button sits just to the right of Slack's add reaction button at the end of the reactions bar. A message with no reactions has no reactions bar, so the button goes at the end of the message instead. The reactions bar is found through `data-qa="add_reaction_button"` or the `c-reaction_add` class; the hover toolbar's own add reaction button is ignored. With `debug` on, the console says which place each button went.

If the group you click does not match the message as Slack holds it (a different count of groups, or a different level), nothing is changed and an alert says so; reloading Slack fixes it. Two emoji in a row count as one group when no text, not even a space, is rendered between them, whatever elements Slack wraps them in.
