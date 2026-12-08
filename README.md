# The Archive of Totally Useful Git Repos

A small, community-built catalogue of GitHub repositories worth finding again. The site starts with **15 curated repositories** — three in each of the five shelves — including the examples from the original brief and ten additional picks:

1. Seriously Useful
2. Seriously Entertaining
3. Seriously Huge
4. Seriously Educational
5. Seriously Weird

The ArnoldC example is linked to its live repository, [`lhartikk/ArnoldC`](https://github.com/lhartikk/ArnoldC) (the first character of the owner name is a lowercase **l**). The Eaglercraft example points to [`3kh0/eaglercraft-1.8`](https://github.com/3kh0/eaglercraft-1.8).

## Run the site locally

The website is static and has no runtime dependencies. From the repository root:

```sh
python3 -m http.server 4173 --bind 0.0.0.0
```

Open `http://localhost:4173`. To run the built-in validation tests:

```sh
npm test
```

## How contributions work

- **Add:** choose a category, enter a GitHub repository URL, and explain why it belongs. The site prepares the complete updated catalogue, copies its JSON, and opens GitHub's editor for `data/repositories.json`. Paste the copied catalogue into the editor, choose **Propose changes**, then create the pull request. **No issue is created.**
- **Remove:** choose **Suggest removal** on a card and explain why. The same direct editor flow prepares a catalogue edit that removes only that archive record; it never deletes the linked GitHub repository.
- A GitHub account is required to propose the file change. GitHub creates the contributor's fork/branch and reviewable pull request; the catalogue changes only when that PR is merged. The site also prepares a review note to paste into the PR description.
- The **Validate archive catalogue** PR check validates the catalogue structure and checks newly added repositories through an **unauthenticated, metadata-only** GitHub API request. Changes are reviewed and approved on the pull request itself.
- A merged catalogue edit becomes a complete repository card. Counts are derived from the catalogue and refresh on page load, every five minutes, and when a hidden tab becomes visible.

### Required GitHub settings

Repository code cannot turn on branch protection or grant GitHub permissions by itself. Configure these once for the repository's default branch (currently `main`):

1. Under **Settings → Actions → General**, allow the daily health workflow's `GITHUB_TOKEN` to write repository contents so it can publish the `health-status` branch. The pull-request validation workflow is read-only; no workflow creates PRs on a contributor's behalf.
2. Add a branch protection rule or ruleset for `main`:
   - require pull requests before merging;
   - require at least one approving review and dismiss stale approvals (or require approval of the latest reviewable push);
   - require the **Organization member approval** status check from the `Archive approval guard` workflow;
   - require the **Validate archive catalogue** status check;
   - do not allow bypasses that would skip these requirements.
3. The approval check passes only when the latest commit has an approving review whose GitHub `author_association` is `OWNER` or `MEMBER`. A non-member approval cannot satisfy the check. Give the intended organization-member reviewers sufficient repository access to review; make sure only organization members/teams have merge-capable access (remove outside collaborators with write/maintain/admin access, or restrict branch updates and bypass permissions to the organization's maintainer team).
4. Under **Settings → Pages**, set the build and deployment source to **GitHub Actions**. Merging a change to `main` publishes the static site.

The repository is public so anyone with a GitHub account can propose a change directly as a pull request. The required status checks plus branch protection are what gate merging; please do not skip the GitHub settings above. If organization-wide rules protect every branch, allow the health workflow to update its `health-status` data branch as well.

## Daily repository health check

`.github/workflows/daily-health-check.yml` runs once per day on a single hosted runner and checks one thing for each listed repository: the unauthenticated GitHub public-repository metadata endpoint. It does **not** send a token to archived repositories, clone/download their code, run their workflows, or dispatch work in them. The run writes one small `health.json` snapshot to a separate `health-status` branch, which the website reads as read-only status data.

- `200` with public visibility → available.
- `404`, `410`, or `451` → mark unavailable and grey out the card. GitHub deliberately makes a private repository indistinguishable from a deleted or otherwise hidden repository to anonymous visitors, so the archive calls this **Unavailable publicly** rather than claiming to know which happened.
- `403` or `429` → skip that repository without changing its previous status; there is no retry loop, and it gets another check on the next scheduled day.
- Other transient failures are also skipped and keep the previous result.

This is one batch of lightweight metadata requests, not one Actions workflow per repository. The candidate-public check used for additions is also anonymous and metadata-only.

## Data and implementation

- `data/categories.json` defines the five shelves.
- `data/repositories.json` is the reviewed catalogue rendered by the site and edited by direct contributor pull requests.
- `data/health.json` is the small bundled fallback snapshot for local previews and the first scheduled run.
- `scripts/` contains pull-request catalogue validation, anonymous public-repository checks, and the daily metadata checker. They use Node's built-in APIs; `npm test` runs unit tests without network access.
- The frontend is dependency-free HTML, CSS, and JavaScript so it can be served directly by GitHub Pages.
