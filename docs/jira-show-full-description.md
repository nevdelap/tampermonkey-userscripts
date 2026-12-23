# Jira show full description

Script: [`jira-show-full-description.user.js`](../jira-show-full-description.user.js)

Jira Cloud's new issue view shows a long Description clipped to a fixed height, with a **Show full description** button under it. This script shows the whole description straight away, and hides that button.

- **Runs on:** Jira Cloud's new issue view (`https://*.atlassian.net/*`, except Confluence under `/wiki/`). Jira Data Center and Server use other page markup, so this script does not support them.
- **Needs:** Tampermonkey. No `@grant` permissions, and nothing is sent anywhere.

## Installation

Follow the general steps in the [README](../README.md#installation), using `jira-show-full-description.user.js`.

## How it works

The whole description is already on the page. Jira only clips it: the element with `data-testid="description-field.description-truncation.content"` has a `max-height` (480px) and the button lifts that. The script adds style rules that set `max-height: none` on that element, and hide the toggle button and the row it sits in (the row is matched only at the depth seen on the page: the button, a div, then the row as a child of the content element). Overflow is left as Jira has it: with no maximum height the element simply grows to fit the text. It runs at `document-start`, so the rules are in place before the issue is drawn.

Because it is a style rule, there is nothing to click and nothing to wait for: it does not depend on Jira's own timing, and the script never clicks anything. You can still click into the description to edit it, as before.

## Limitations

- **Selectors can break.** It relies on the two `data-testid` values above. If Jira renames them, the description is collapsed again (the button still works). It fails quietly.
- **The hidden row also holds the fade.** The rule hides the row with the button in it. If Jira draws a fade-out strip elsewhere, it may still show.
- **No way to collapse it again.** The button is hidden, so a long description stays open. Turn the script off to get the old behaviour.
- **Written from one issue.** The two `data-testid` values come from the console output of one issue, and the `overflow` setting was left alone after a first version that changed it was tried on that issue. Other views of an issue (a board's issue panel, for example) may use other values and are not covered.
- **Needs `:has()` to hide the row.** The row with the button is hidden with the `:has()` selector (Chrome 105 and later, and other current browsers). Without it only the button itself is hidden, because the two are separate rules.
- **Style rules can be blocked.** The rules are a `<style>` element on the page, which a strict content security policy could refuse. It works on Jira Cloud today. If it stops, the script would need `@grant GM_addStyle` instead.
- **It runs on every Atlassian Cloud page except Confluence.** The rules only match the two `data-testid` values, so they do nothing elsewhere.

## Manual test checklist

- [ ] Open an issue with a long description: it is shown in full straight away, with no "Show full description" button.
- [ ] Reload the page: the same, with no wait.
- [ ] Open another issue from a link or the board without reloading: its description is in full too.
- [ ] An issue with a short description looks as before.
- [ ] Click into the description to edit it: the editor opens normally.
- [ ] A Confluence page on the same site is unaffected.
