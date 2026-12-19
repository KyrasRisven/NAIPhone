# Release setup: main repo and backup repo

This page shows the one-time setup for automatic updates. Two repos take part, and each has its own setup:

- **Main repo:** `MPotts93/NAIPhone`. The releases are here.
- **Backup repo:** `KyrasRisven/NAIPhone`. It holds a copy of the update site.

For the steps of each release, see "Releasing" in [CONTRIBUTING.md](../CONTRIBUTING.md#releasing).

## How it works

1. Someone publishes a release in the main repo.
2. The main repo builds its update site on GitHub Pages. The site holds the newest version of each script.
3. Once an hour, the backup repo reads the releases of the main repo, and builds the same site at its own address.
4. The bridge reads the site of the main repo. If that site does not answer, the bridge reads the site of the backup repo.

## What differs

| | Main repo (MPotts93) | Backup repo (KyrasRisven) |
|---|---|---|
| Holds the releases | Yes | No |
| Workflow that builds the site | "Publish release to Pages" | "Backup site" |
| The site changes | after each release | once an hour, if something changed |
| Pages source "GitHub Actions" | Needed | Needed |
| Variable `BACKUP_OF` | Must not be there | `MPotts93/NAIPhone` |
| Tag rules `v*` and `*-v*` | Needed | Not needed |
| "Draft release" workflow | Used for each release | Not used |
| Site address | `https://mpotts93.github.io/NAIPhone` | `https://kyrasrisven.github.io/NAIPhone` |

Do the main repo first, because the backup repo gets its files from there. You need admin rights on a repo to change its settings.

## Part 1: the main repo (MPotts93)

### 1. Get the files onto `main`

Merge the pull request that holds these files:

- `.github/workflows/draft-release.yml`
- `.github/workflows/pages.yml`
- `.github/workflows/backup-site.yml`
- `tools/pages-site.mjs`

GitHub shows the "Run workflow" button only for workflows on the default branch.

### 2. Turn on GitHub Pages

1. Open **Settings › Pages**.
2. Under "Build and deployment", set **Source** to **GitHub Actions**.

### 3. Allow releases to publish the site

A release runs the workflow on its tag, and GitHub blocks tags by default.

1. Open **Settings › Environments › github-pages**. If it is not in the list, click **New environment** and name it `github-pages`.
2. Under "Deployment branches and tags", choose **Selected branches and tags**.
3. Click **Add deployment branch or tag rule** for each of these rules:

| Ref type | Name pattern | For |
|---|---|---|
| Branch | `main` | runs by hand |
| Tag | `v*` | full releases, such as `v9.1.11` |
| Tag | `*-v*` | app releases, such as `mapr-v1.0.57` |

### 4. Test the site

You can do this before the next release, because the site can use the last one.

1. Open **Actions › Publish release to Pages**.
2. Click **Run workflow**, keep the branch `main`, and start it.
3. When the run is green, open <https://mpotts93.github.io/NAIPhone/latest/latest.json>. It must show `"source": "MPotts93/NAIPhone"` and the tag of the last full release.

### 5. Turn off the backup workflow (optional)

"Backup site" does nothing in the main repo, but it adds a skipped run to the list each hour. To stop this, open **Actions › Backup site**, open the **…** menu, and click **Disable workflow**.

## Part 2: the backup repo (KyrasRisven)

### 1. Get the files onto `main`

Do this after part 1, step 1.

1. Open the front page of the repo, with the branch `main`.
2. Click **Sync fork**, then **Update branch**.

GitHub runs a schedule only from the default branch, so the files must be on `main`.

### 2. Turn on GitHub Pages

1. Open **Settings › Pages**.
2. Under "Build and deployment", set **Source** to **GitHub Actions**.

If the source was a branch before, the old page (the README) goes away with the first run.

### 3. Name the main repo

1. Open **Settings › Secrets and variables › Actions**, and click the **Variables** tab. Do not use the "Secrets" tab.
2. Click **New repository variable**.
3. Name: `BACKUP_OF`. Value: `MPotts93/NAIPhone`.

With this variable, releases in the backup repo no longer change its site.

### 4. Check the environment

1. Open **Settings › Environments › github-pages**.
2. If it uses "Selected branches and tags", make sure that the branch `main` is in the list.

The backup repo needs no tag rules, because the schedule runs on `main`.

### 5. Start the backup

1. Open **Actions › Backup site**. If GitHub shows the workflow as disabled, click **Enable workflow**. GitHub does this for schedules in a fork.
2. Click **Run workflow**, keep the branch `main`, and start it.
3. When the run is green, open <https://kyrasrisven.github.io/NAIPhone/latest/latest.json>. It must show `"source": "MPotts93/NAIPhone"`.

From now on, the workflow runs once an hour by itself. GitHub can start a scheduled run some minutes late.

## Part 3: test it in NovelAI

This test needs the bridge 8.4.31 or newer.

1. Open the User Scripts window, and tap **⬇ Latest release**. The list must say "From mpotts93.github.io/NAIPhone".
2. In the phone, open **Settings › Updates**, clear the field "Primary repo", and save.
3. Tap **⬇ Latest release** again. The list must now say "From kyrasrisven.github.io/NAIPhone".
4. In **Settings › Updates**, tap **↺ Defaults** to restore the normal order.

Each player must install the bridge 8.4.29 or newer once by hand. After that, Tampermonkey updates it.

## After the setup

**For each release, in the main repo:** run **Draft release**, read the draft, and click **Publish release**. You need write access to the main repo for this.

**In the backup repo:** nothing. Only the schedule needs attention. In a public repo, GitHub stops a schedule after 60 days with no activity in the repo. If that happens, open **Actions › Backup site** and click **Enable workflow**.

**To test releases in the backup repo:** delete the variable `BACKUP_OF`, and add the tag rules from part 1, step 3. The repo then works like a main repo. Add the variable again after the test.

## If something fails

| What you see | Cause | Fix |
|---|---|---|
| `Tag "…" is not allowed to deploy to github-pages` | The tag rule is missing | Add `v*` and `*-v*` (part 1, step 3), then run the failed jobs again |
| `Branch "main" is not allowed to deploy to github-pages` | The branch rule is missing | Add the branch `main` to the same list |
| No "Run workflow" button | The file is not on the default branch | Merge it into `main`, or sync the fork |
| "Backup site" is always skipped | `BACKUP_OF` is missing, or it is a secret | Add it on the "Variables" tab |
| `The release … has no .zip file` | The release has no attached file | Attach the zip, then run "Publish release to Pages" by hand |
| `No published full release` | The main repo has no release with a tag such as `v9.1.11` and a zip | Publish a full release first |
| `… does not name version …` in "Draft release" | The first line of the release notes has an old version | Correct the notes file and commit it |
| `latest.json` gives a 404 error | The site was not built yet, or the Pages source is a branch | Set the source to "GitHub Actions", then run the workflow by hand |
