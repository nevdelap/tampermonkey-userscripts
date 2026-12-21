# Slack pinned message aging counters

Script: [`slack-code-review-message-aging.user.js`](../slack-code-review-message-aging.user.js)

A Tampermonkey userscript that shows how long pinned messages in a Slack channel of your choice have been waiting. It adds two compact badges under each pinned message (the Pins tab shows only the Posted badge):

```
Posted: 12 working days ago | Last reply: Friday at 4:05 PM
Posted: 12 working days ago | No replies for 12 working days
Posted: Today       | Not seen yet
```

- Both pills are coloured on the same scale: green for 0–1 days, amber for 2–3 days, red for 4 or more. **Posted** is coloured by how long ago the message was posted, and **Last reply** (or **No replies for N days**) by how long ago the last reply was (or, with no replies, the posted age).
- Day counts are working days in your local time: weekends and Queensland public holidays are not counted (see "Working days" below). "Today" means since midnight. "Yesterday" means the previous day, and when a weekend or public holiday sits in between, the previous working day is shown by its weekday name instead. A message posted on Friday reads "Friday" on Monday, then "2 working days ago" on Tuesday and so on. A last reply in the past hour shows how long ago it was, for example "Last reply: 12 minutes ago" or "Last reply: just now". Anything from today, or from the previous working day (which reads "Yesterday" or its weekday name), that is more than an hour old shows its local clock time as h:mm AM/PM instead, for example "Last reply: Today at 2:15 PM", "Posted: Yesterday at 9:40 AM" or "Last reply: Friday at 4:05 PM" on a Monday. Anything older shows days only. When a weekend or public holiday sits inside the span, the unit reads "working days" instead, for example "Posted: 2 working days ago" on a Tuesday for a Friday post, or "No replies for 3 working days".
- Only pinned messages are decorated. Unpinning removes the badges and pinning adds them.
- The Threads view (the sidebar's Threads) is handled too: the root of each pinned thread from the saved channel gets the badges, with Last reply taken from the newest reply shown under it.
  It needs the channel ID, so a channel set only by `channelName` does nothing there; choose **Set this channel**. If a root is not inside a list item with its replies, only Posted shows.

It runs entirely in your browser. It needs no Slack API token, OAuth or Slack app, and it sends nothing anywhere. It only reads timestamps from the page Slack has already rendered.

## Installation

Follow the general steps in the [README](../README.md#installation), using `slack-code-review-message-aging.user.js`. Then open Slack in the browser (`https://app.slack.com`), go to the channel you want counters in, click the Tampermonkey icon and choose **Set this channel** (see below). It takes effect straight away.

The desktop Slack app is not supported, because it can't run userscripts.

Like every script in the repository, it has `@updateURL` and `@downloadURL` set. See [Updates](../README.md#updates).

## Upgrading from an earlier version

An earlier version of this script had a different `@name`. Tampermonkey identifies a script by its name and namespace, so an existing install does not update in place. Install this version as a new script and **delete the old copy**, or both will run and show two badge rows on each pinned message (each copy draws its own badge).

The `channelName` default is now empty, and the script does nothing until a channel is chosen. If you had set the channel by editing the script, open the channel once and choose **Set this channel** (next section).

## Choosing the channel

The script does nothing until a channel is set.

1. Open the channel in Slack.
2. Click the Tampermonkey icon and choose **Set this channel** under this script.
3. The script saves the workspace and channel IDs from the URL in Tampermonkey's storage, and starts working straight away.

The saved channel is kept in your browser, separate from the script's code, so **script updates do not erase it**. It overrides `workspaceId` and `channelId` in `CONFIG`. **Clear saved channel** in the same menu removes it.

This needs the script to be allowed to use Tampermonkey's storage (`@grant GM_getValue` and `GM_setValue`). That is already in the script.

## Configuration

The `CONFIG` object at the top of the script holds the defaults. Edits there are lost when the script updates, so prefer **Set this channel**. Use `CONFIG` for the other options, or for `channelName` (which has no menu command), knowing you will re-apply those edits after each update.

| Option | Default | Meaning |
| --- | --- | --- |
| `channelName` | `''` | Channel name (without `#`), used only when `channelId` is empty. |
| `workspaceId` | `''` | Only run in this workspace ID (the `T…` part of the Slack URL). Empty disables the restriction. |
| `channelId` | `''` | Only run in this channel ID (the `C…` part of the URL). Empty falls back to matching `channelName`. |
| `amberFromDays` | `2` | Age (days) where amber starts, for both the Posted and Last reply pills. |
| `redFromDays` | `4` | Age (days) where red starts, for both pills. |
| `skipWeekends` | `true` | Leave Saturdays and Sundays out of the day counts. |
| `skipQueenslandHolidays` | `true` | Leave Queensland statewide public holidays out of the day counts. |
| `extraHolidays` | `[]` | More dates to skip, as `'YYYY-MM-DD'` strings, for example the Brisbane Ekka day. |
| `refreshIntervalMs` | `60000` | How often counters are recalculated as time passes. |
| `debounceMs` | `250` | Batching delay for DOM changes. |
| `debug` | `false` | Logs to the browser console with the prefix `[pinned-message-counters]`. |

If no channel is saved or configured, the script does nothing and logs a warning to the browser console. The channel ID is the most reliable check, because it reads the URL instead of the page title. Both IDs are in the URL when you open the channel: `https://app.slack.com/client/<workspaceId>/<channelId>`.

## Working days

The Posted and Last reply counts only count working days, so a message that arrives before a weekend or a public holiday doesn't look overdue when you get back.

- **How it counts:** the age is the number of days from the day of the event up to, but not including, today, leaving out weekends and public holidays. A message posted on Friday is 1 day old on Monday, and 2 days old on Tuesday.
- **Weekday names:** a 1-day-old message reads "Yesterday" when it really was posted yesterday, and otherwise by weekday name ("Friday at 4:05 PM" on a Monday), so "Yesterday" is never wrong. The weekday name is always in English (Australian), to match the rest of the badge, whatever your browser's language is.
- **Never zero on a later day:** any message from an earlier day counts as at least 1 day, so a Saturday post seen on Monday reads "Saturday", not "Today".
- **Queensland holidays** are worked out by the script from the rules in the Queensland Government's Holidays Act, with no network request, so there is no list to update each year: New Year's Day, Australia Day, Good Friday, Easter Saturday, Easter Sunday, Easter Monday, Anzac Day, Labour Day (first Monday in May), the King's Birthday (first Monday in October), Christmas Day and Boxing Day. Holidays that fall on a weekend move to the weekday the Act gives them (Anzac Day moves to Monday only when it falls on a Sunday, and has no extra day when it falls on a Saturday). The weekend dates the official list names are skipped too, so they are left out even with `skipWeekends` set to `false`. The dates were checked against the Queensland Government's [published list](https://www.qld.gov.au/recreation/travel/holidays/public) for 2026 to 2029.
- **Not included:** the Brisbane-only Royal Queensland Show (Ekka) day, other regional show days, and the part-day Christmas Eve holiday (6 pm to midnight). Add a date such as the Ekka Wednesday to `extraHolidays` to skip it.
- **Turning it off:** set `skipWeekends` and `skipQueenslandHolidays` to `false` to count every calendar day.

## How it works

All data comes from stable `data-*` attributes in Slack's rendered DOM, not generated class names.

| Data | Source |
| --- | --- |
| Message list | `[data-qa="message_pane"] [data-qa="message_container"]` |
| Posted time | `data-msg-ts` on the container |
| Pinned | `data-qa-label="pinned"` on the container |
| Has replies | presence of `[data-qa="reply_bar"]` |
| Latest reply time | `data-ts` on `[data-qa="reply_bar_hover_last_reply"]` |
| Channel (when no `channelId`) | the page title, `<channel-name> (Channel) - …`, ignoring Slack's leading `*` (unread) or `!` (mention) |
| Pins tab items | `[data-qa="virtual-list-item"][data-item-key=<ts>]`, or `<channelId>-<ts>` for older pins |
| Threads view | `[data-qa="threads_view"]`, the root `.p-threads_view_root`, its channel from `data-msg-channel-id` (the page address has none), pinned by the class `c-message_kit__background--labels--pinned`, replies `.p-threads_view_reply` in the same list item |

A `MutationObserver` on the page body triggers a debounced pass. The observer is disconnected while the script writes its own badges, so it can't trigger itself, and each message has at most one badge. Slack's virtualised list recycles rows, so every pass recomputes from the row currently on screen.

## Limitations

- **Selectors can break.** These attributes aren't a public API. If Slack changes them, badges disappear (they do not show wrong numbers). Turn on `debug` and re-inspect.
- **A pin can briefly show "No replies" while it renders.** If a pinned message's reply bar has not rendered yet, the badge can show "No replies for N days" (coloured by age) until the next pass, which corrects it within a moment.
- **Only rendered messages are counted.** Slack virtualises the list, so a pinned message that has been scrolled far off-screen and unloaded has no badge until it renders again.
- **Latest reply time depends on the reply bar.** Slack exposes it only through the `data-ts` of the reply bar's "last reply" element. The reply count alone is never used to guess. If the element is missing, the badge says **Not seen yet** (white, uncoloured, with a tooltip explaining why).
- **The Pins tab shows the posted age only.** Its entries render no reply bar, and reply data from the main list would go stale while the tab is open, so no last-reply badge is shown there. The full badge appears on the same message in the Messages tab.
- **Replies are counted as Slack counts them.** A reply broadcast to the channel, or a deleted reply, follows whatever Slack puts in the reply bar. Deleted replies may leave the last-reply time stale until Slack refreshes the bar.
- **Messages are not content-filtered.** Every pinned message in the configured channel is decorated, including pinned announcements that aren't review requests.
- **Browser only.** Time is measured against your computer's clock and time zone.
- **Holidays follow the current Queensland rules.** If the Holidays Act changes how a holiday is observed, the script needs updating.
- **The Threads view is lightly tested.** It was written from the HTML of one pinned and one unpinned thread.
- **The open thread panel is decorated, but untested.** The pinned root message there gets the badges, found inside `threads_flexpane`. The Last reply is the newest reply rendered in the panel, and if none is rendered only Posted shows. If it does not appear, set `debug: true` and check the console.

## Manual test checklist

To test in a different channel, open it and choose **Set this channel**. Turn `debug` on if something looks wrong.

**Setup**
- [ ] Script is enabled in Tampermonkey and Slack is loaded at `app.slack.com`.
- [ ] Before a channel is set, no badges appear and the console shows the "No channel set" warning.
- [ ] Open a channel and choose **Set this channel**: a confirmation appears and pinned messages there show badges without a reload.
- [ ] Choosing **Set this channel** on a page that is not a channel (for example the Home tab) shows a message and saves nothing.
- [ ] After an update to the script (bump `@version` in a test copy), the saved channel still works.
- [ ] **Clear saved channel** stops the badges (unless `CONFIG` sets a channel, in which case the script falls back to that).

**Pinning and unpinning**
- [ ] A pinned message shows both badges under its reply bar.
- [ ] An unpinned message has no badges.
- [ ] Pin a message: badges appear within about a second, without refreshing.
- [ ] Unpin it: badges disappear within about a second.
- [ ] No message ever shows two badge rows.

**Counter values**
- [ ] A message posted within the last hour shows "Posted: Today", and one posted earlier today shows "Posted: Today at 9:40 AM" (the time matches Slack's hover time).
- [ ] A message with no replies shows "No replies for N days" ("No replies today" or "No replies since yesterday", or "No replies since Friday" after a weekend, for the first two days), coloured by its age.
- [ ] A message with replies shows "Last reply: …" matching the newest reply's time in the thread.
- [ ] Colours on both pills: 0–1 days green, 2–3 amber, 4 or more red.
- [ ] The Posted pill is coloured by the message's age, and the Last reply pill by the last reply's age, so they can differ.
- [ ] On the **Pins** tab, the Posted pill is coloured too.
- [ ] Anything from today or yesterday that is more than an hour old shows its clock time, such as "at 2:15 PM", matching the time Slack shows on hover. Under an hour, and anything more than 1 working day old, shows no clock time. The previous working day shows it too (for example "Friday at 4:05 PM" on a Monday). Noon reads "12:xx PM" and midnight reads "12:xx AM".
- [ ] A message posted on Friday reads "Friday" (with its time if over an hour old) on Monday morning, and "2 working days ago" on Tuesday, in both pills. On Saturday it reads "Yesterday".
- [ ] A message posted before a Queensland public holiday weekend (for example the Thursday before Easter) reads "Thursday" on the Tuesday after Easter Monday.
- [ ] A message posted on a Saturday and seen on Monday reads "Saturday", not "Today".
- [ ] With `skipWeekends` and `skipQueenslandHolidays` set to `false`, a Friday post reads "3 days ago" on Monday.
- [ ] A Friday post reads "2 working days ago" on Tuesday and "3 working days ago" on Wednesday. "2 days ago" is only used when no weekend or holiday is in between (a Monday post on Wednesday).
- [ ] A Sunday post reads "Sunday at 10:00 AM" on Tuesday (Sunday is not counted, so the age is 1 and Sunday is not calendar yesterday), not "2 days ago".
- [ ] A reply from 11:59 pm the previous calendar day reads "Last reply: N minutes ago" for its first hour, then "Last reply: Yesterday at 11:59 PM". A reply from 11:59 pm on a Friday reads "Last reply: Friday at 11:59 PM" on Monday morning. A reply from 12:01 am today reads "Last reply: Today at 12:01 AM" late in the evening. Two working days back reads "2 days ago" (or "2 working days ago" when a weekend or holiday is in between) with no clock time.
- [ ] A pinned message with replies whose reply bar has no `data-ts` shows a white "Not seen yet" pill with an explanatory tooltip, not a coloured one.

**New replies**
- [ ] Reply to a pinned, unreplied message: "No replies" changes to "Last reply: just now" in green, without refreshing.
- [ ] Reply to a pinned message that had been red: the badge turns green.

**Navigation**
- [ ] Switch to another channel: no badges appear there.
- [ ] Switch back to the configured channel: badges return, without a page refresh.
- [ ] Use the browser back and forward buttons and the channel switcher (Ctrl+K): same behaviour.
- [ ] Open the **Pins** tab: pinned messages show only the posted badge, with no reply badge.
- [ ] Open a thread in the side panel: the script causes no errors or visible change.

**Scrolling**
- [ ] Scroll up and down through a long history: badges appear as pinned messages render, with no duplicates or flicker.
- [ ] Jump to an old pinned message from the Pins tab: its badge appears.
- [ ] Open a pinned message's thread in the side panel: its root shows Posted and Last reply badges.

**Themes**
- [ ] Switch Slack between light and dark under Preferences, then Themes: badge text is readable and the tints are visible in both.

**Page refresh**
- [ ] Reload the page while in the configured channel: badges reappear after the channel loads.
- [ ] Reload while in another channel and then switch: badges still appear.

**Time passing**
- [ ] Leave the tab open across midnight or past the refresh interval: values update without a reload.

**Performance and safety**
- [ ] With `debug` on, the console shows one `processed:` line per burst of activity, not a continuous stream.
- [ ] The browser's network tab shows no requests from the script.
