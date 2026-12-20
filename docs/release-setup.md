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
- `.github/workflows/nightly-on-push.yml`
- `tools/pages-site.mjs`
- `tools/nightly-site.mjs`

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

Without nightly builds (part 4), "Backup site" does nothing in the main repo, but it adds a skipped run to the list each hour. To stop this, open **Actions › Backup site**, open the **…** menu, and click **Disable workflow**.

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

## Part 4: nightly builds (optional)

A nightly build is the newest code of a branch, for testers. It needs no release and no tag. It sits in the folder `nightly` of the same Pages site, so the normal updates do not change.

### 1. Turn it on

Do this in the repo that holds the branch. The backup repo works well for this, and the main repo then needs no change.

1. Make sure that `tools/nightly-site.mjs` and the newest workflow files are on `main`.
2. Open **Settings › Secrets and variables › Actions**, and click the **Variables** tab.
3. Click **New repository variable**.
4. Name: `NIGHTLY_BRANCH`. Value: the name of the branch, for example `after-9.1.11`.
5. Open **Actions › Backup site**, click **Run workflow**, keep the branch `main`, and start it.
6. When the run is green, open <https://kyrasrisven.github.io/NAIPhone/nightly/latest/latest.json>. It must show your branch at `"branch"`.

From now on, each push to this branch starts "Backup site" by itself, through the workflow "Nightly on push". For this, the branch must hold the file `nightly-on-push.yml`. "Backup site" also runs once an hour, to find new releases of the main repo. It builds the branch only when there is a new commit or a new release.

Always run "Backup site" on `main`. The other branches are not allowed to publish the site.

When you start a new branch, change the value of `NIGHTLY_BRANCH`. To stop the nightly builds, delete the variable.

### 2. What a tester does

1. Install the nightly bridge from <https://kyrasrisven.github.io/NAIPhone/nightly/latest/NAIPhone-bridge.user.js>, or install a nightly NAIPhone build. Both use `https://kyrasrisven.github.io/NAIPhone/nightly` as the default primary repo and `https://kyrasrisven.github.io/NAIPhone` as the default secondary repo.
2. If you saved custom repos before, open the phone, go to **Settings › Updates**, and tap **↺ Defaults** (or set "Primary repo" to `https://kyrasrisven.github.io/NAIPhone/nightly` and "Secondary repo" to `https://kyrasrisven.github.io/NAIPhone`, and save).
3. Tap **⬇ Latest release** in the User Scripts window, the same as for a release.
4. If the list shows a newer bridge, click its install link.

A nightly build replaces the normal script and uses the same data. Test with a copy of your story, because a bug can damage the data.

To go back to the releases, install the bridge from the normal site again, or save the normal repo address in **Settings › Updates**. The next release is then a normal update. To go back earlier, tick the release by hand in the list.

### 3. The version numbers

The workflow makes the version from the last release and the time (UTC) of the last commit that changed the script:

| Version | Meaning |
|---|---|
| `9.1.11` | the last release |
| `9.1.11.20261219.1432` | a nightly build, commit of December 19, 2026 at 14:32 |
| `9.1.12` | the next release, which replaces each nightly build of 9.1.11 |

- The nightly build uses the version of the last release, also when the source already says 9.1.12.
- A script with no release yet starts with `0.0.0`, for example `0.0.0.20261220.528`.
- The Pages site shows the version in the source next to the nightly version, for example `0.0.0.20261220.528 (from 1.1.0)`.
- An app with no change since its last release keeps its normal version.
- Two builds with different code never have the same version. If the new commit has an older time, the version goes up by one minute.
- If the build or its check fails, the last nightly builds stay. The run shows a warning, and the normal site is not affected.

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
| "Backup site" is always skipped | `BACKUP_OF` and `NIGHTLY_BRANCH` are missing, or they are secrets | Add them on the "Variables" tab |
| The warning `Nightly: the branch … did not build` | The branch does not exist, or `npm run check` fails there | Read the log of the step "Add the nightly builds", then correct the variable or the code |
| `Branch "after-…" is not allowed to deploy to github-pages` | "Backup site" ran on the nightly branch | Run it again, with the branch `main` |
| A push does not start "Backup site" | The branch does not hold `nightly-on-push.yml`, or its name differs from `NIGHTLY_BRANCH` | Merge `main` into the branch, or correct the variable |
| No nightly build for a change | The branch does not hold the last release yet | Merge the release into the branch |
| `The release … has no .zip file` | The release has no attached file | Attach the zip, then run "Publish release to Pages" by hand |
| `No published full release` | The main repo has no release with a tag such as `v9.1.11` and a zip | Publish a full release first |
| `… does not name version …` in "Draft release" | The first line of the release notes has an old version | Correct the notes file and commit it |
| `latest.json` gives a 404 error | The site was not built yet, or the Pages source is a branch | Set the source to "GitHub Actions", then run the workflow by hand |
