# tampermonkey-userscripts

A collection of Tampermonkey userscripts. Each script is a single `*.user.js` file in the repository root, and each has its own page in [`docs/`](docs/) with what it does, how it works, its limitations and a manual test checklist.

## Scripts

| Script | Site | What it does | Docs |
| --- | --- | --- | --- |
| [`slack-code-review-message-aging.user.js`](slack-code-review-message-aging.user.js) | Slack | Shows how long pinned messages in a configured Slack channel have been waiting for a reply. | [docs](docs/slack-code-review-message-aging.md) |
| [`gerrit-hide-abandoned-related-changes.user.js`](gerrit-hide-abandoned-related-changes.user.js) | Gerrit | Hides abandoned changes in the related-changes chain. | [docs](docs/gerrit-hide-abandoned-related-changes.md) |
| [`gerrit-render-right-side-html.user.js`](gerrit-render-right-side-html.user.js) | Gerrit | Adds a button that renders the proposed side of an HTML diff in a new tab. | [docs](docs/gerrit-render-right-side-html.md) |
| [`gerrit-review-checkbox-toggle.user.js`](gerrit-review-checkbox-toggle.user.js) | Gerrit | Press `\` to toggle "Mark as reviewed" on a diff page. | [docs](docs/gerrit-review-checkbox-toggle.md) |
| [`jenkins-queue-tooltip-fix.user.js`](jenkins-queue-tooltip-fix.user.js) | Jenkins | Un-clips and reformats queue tooltips so they show the Gerrit change subject. | [docs](docs/jenkins-queue-tooltip-fix.md) |

## Installation

1. Install the [Tampermonkey](https://www.tampermonkey.net/) extension for your browser.
2. In Chrome and Edge, enable **Developer mode** on the extensions page (or "Allow user scripts" on newer versions). Without it, scripts are installed but silently do nothing.
3. Open Tampermonkey's dashboard, choose **Utilities** or the **+** tab, and create a new script.
4. Replace the template with the contents of the script you want, then save with Ctrl+S.
5. Point the script at your site (next section), open that site and reload the page.

Each script's docs page lists anything specific to it, such as its configuration.

### Point a script at your site

To keep site-specific details out of the repository, the Gerrit and Jenkins scripts match hosts by naming convention rather than by full address: the Gerrit scripts run on any host starting `gerrit.`, and the Jenkins script on hosts matching `https://build.dev.*/*`. If your site has a different address, or you want to be stricter, tell Tampermonkey where to run the script:

1. Open the script in the Tampermonkey dashboard and go to its **Settings** tab.
2. Under **User matches**, add your site's address, for example `https://ci.mycompany.example/*`.
3. Save, and reload the site.

These entries stay in your browser and are kept when the script is updated. The Slack script runs on `app.slack.com`, so it needs no address.

**Quick install:** every script has `@downloadURL` set, so you can instead open its raw file on GitHub and click **Install** in Tampermonkey.

## Updates

Manual installs don't update themselves: paste the new version over the old one and save.

All scripts have `@updateURL`, so they can update automatically, but only when the `@version` in the script is bumped. The update links use the raw files on the `main` branch of this repository, so they work while the repository is public.

## Adding a script

1. Add `<site>-<what-it-does>.user.js` to the repository root, with a complete Tampermonkey metadata block.
2. Add a matching `docs/<same-name>.md` covering what it does, installation notes, how it works, limitations and a manual test checklist.
3. Add a row to the table above.
4. Bump `@version` when you change a script that has `@updateURL`.
