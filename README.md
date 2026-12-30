# tampermonkey-userscripts

A collection of Tampermonkey userscripts. Each script is a single `*.user.js` file in the repository root, and each has its own page in [`docs/`](docs/) with what it does, how it works, its limitations and a manual test checklist.

## Scripts

| Script | Site | What it does | Docs |
| --- | --- | --- | --- |
| [`slack-code-review-message-aging.user.js`](slack-code-review-message-aging.user.js) | Slack | Shows how long pinned messages in a configured Slack channel have been waiting for a reply. | [docs](docs/slack-code-review-message-aging.md) |
| [`slack-code-review-message-management.user.js`](slack-code-review-message-management.user.js) | Slack | Adds Complete (swaps the waiting emoji for "Merged." or, after a Jira or Confluence link, "Reviewed.", reacts, unpins) and In Review (pins, adds the waiting emoji after Gerrit, GitHub, Jira and Confluence links) buttons to messages in a configured channel. | [docs](docs/slack-code-review-message-management.md) |
| [`slack-code-review-message-current-users-incoming-highlight.user.js`](slack-code-review-message-current-users-incoming-highlight.user.js) | Slack | Outlines pinned messages: blue when someone else mentions you, red when you posted them. | [docs](docs/slack-code-review-message-current-users-incoming-highlight.md) |
| [`slack-code-review-message-reviewed-mark.user.js`](slack-code-review-message-reviewed-mark.user.js) | Slack | Adds a Mark reviewed button to the pinned messages highlighted for you, remembers when you pressed it, and flags the message again if anyone replies afterwards. | [docs](docs/slack-code-review-message-reviewed-mark.md) |
| [`slack-work-around-bugs.user.js`](slack-work-around-bugs.user.js) | Slack | Works around bugs in Slack. First one: disables "Edit message" in the Pins tab, where it fails and leaves Slack stuck. | [docs](docs/slack-work-around-bugs.md) |
| [`gerrit-hide-abandoned-related-changes.user.js`](gerrit-hide-abandoned-related-changes.user.js) | Gerrit | Hides abandoned changes in the related-changes chain. | [docs](docs/gerrit-hide-abandoned-related-changes.md) |
| [`gerrit-render-right-side-html.user.js`](gerrit-render-right-side-html.user.js) | Gerrit | Adds a button that renders the proposed side of an HTML diff in a new tab. | [docs](docs/gerrit-render-right-side-html.md) |
| [`gerrit-review-checkbox-toggle.user.js`](gerrit-review-checkbox-toggle.user.js) | Gerrit | Press `\` to toggle "Mark as reviewed" on a diff page. | [docs](docs/gerrit-review-checkbox-toggle.md) |
| [`jenkins-queue-tooltip-fix.user.js`](jenkins-queue-tooltip-fix.user.js) | Jenkins | Un-clips and reformats queue tooltips so they show the Gerrit change subject. | [docs](docs/jenkins-queue-tooltip-fix.md) |
| [`jira-show-full-description.user.js`](jira-show-full-description.user.js) | Jira | Shows the whole Description of an issue instead of the collapsed one with a "Show full description" button. | [docs](docs/jira-show-full-description.md) |

## Installation

1. Install the [Tampermonkey](https://www.tampermonkey.net/) extension for your browser.
2. In Chrome and Edge, enable **Developer mode** on the extensions page (or "Allow user scripts" on newer versions). Without it, scripts are installed but silently do nothing.
3. Open Tampermonkey's dashboard, choose **Utilities** or the **+** tab, and create a new script.
4. Replace the template with the contents of the script you want, then save with Ctrl+S.
5. Point the script at your site (next section), open that site and reload the page.

Each script's docs page lists anything specific to it, such as its configuration.

### Point a script at your site

To keep site-specific details out of the repository, the Gerrit and Jenkins scripts do not name your hosts. Their header matches every https page (`@match https://*/*`), because Tampermonkey cannot match a host by wildcard, and the first line of the script exits unless the host name fits a naming convention: `gerrit.` for the Gerrit scripts and `build.dev.` for the Jenkins script. If your site is named differently, edit that line near the top of the script, for example:

```js
if (!/^ci\.mycompany\.example$/.test(location.hostname)) return;
```

Edits in the Tampermonkey editor are lost when the script updates itself, so redo the edit after an update, or turn off updates for that script. Tampermonkey's **User matches** setting cannot widen the match here, because the header already matches every https page and the host check is what filters.

The Slack scripts run on `app.slack.com`, so they need no address.

**Quick install:** every script has `@downloadURL` set, so you can instead open its raw file on GitHub and click **Install** in Tampermonkey.

## Updates

Manual installs don't update themselves: paste the new version over the old one and save.

All scripts have `@updateURL`, so they can update automatically, but only when the `@version` in the script is bumped. The update links use the raw files on the `main` branch of this repository, so they work while the repository is public.

## Adding a script

1. Add `<site>-<what-it-does>.user.js` to the repository root, with a complete Tampermonkey metadata block.
2. Add a matching `docs/<same-name>.md` covering what it does, installation notes, how it works, limitations and a manual test checklist.
3. Add a row to the table above.
4. Bump `@version` when you change a script that has `@updateURL`.
