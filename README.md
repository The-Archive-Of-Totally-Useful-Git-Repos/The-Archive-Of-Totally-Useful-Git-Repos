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

- **Add:** choose a category and enter a GitHub repository URL with **Add a GitHub repo!**. The site opens a pre-filled issue. Once the issue is submitted, GitHub Actions validates the category and URL, checks that the candidate is publicly visible using an **unauthenticated metadata-only request**, and opens a PR that adds a complete structured record to `data/repositories.json`.
- **Remove:** choose **Suggest removal** on a card and give a reason. Submitting the pre-filled issue opens a PR that removes that complete record. Nothing is deleted from the linked GitHub repository.
- Both issue templates are also available directly in GitHub. Edits to a request issue are revalidated and update its request PR.
- The PR changes the same JSON catalogue the website renders, so a merged request becomes a full repository card with its category, description, URL, and date — not just a line of text. Counts are derived from that catalogue and refresh on page load and every five minutes while the page is open.

### Required GitHub settings

Repository code cannot turn on branch protection or grant GitHub permissions by itself. Configure these once for the repository's default branch (currently `main`):

1. **Enable Issues.** The website hands contributors to a pre-filled GitHub issue; a GitHub account is required to submit it, after which the bot opens the PR.
2. Under **Settings → Actions → General**, allow the repository's GitHub Actions to use a read/write `GITHUB_TOKEN`, and enable **Allow GitHub Actions to create and approve pull requests**. The request workflow uses this token only to edit this archive repository and open the generated PR.
3. After these workflows have landed on the default branch, add a branch protection rule or ruleset for it (the required check is not available until the approval workflow has run once):
   - require pull requests before merging;
   - require at least one approving review and dismiss stale approvals (or require approval of the latest reviewable push);
   - require the **Organization member approval** status check from the `Archive approval guard` workflow;
   - do not allow bypasses that would skip these requirements.
4. The approval check passes only when the latest commit has an approving review whose GitHub `author_association` is `OWNER` or `MEMBER`. A non-member approval cannot satisfy the check. Give the intended organization-member reviewers sufficient repository access to review; make sure only organization members/teams have merge-capable access (remove outside collaborators with write/maintain/admin access, or restrict branch updates and bypass permissions to the organization's maintainer team).
5. Under **Settings → Pages**, set the build and deployment source to **GitHub Actions**. Merging a change to `main` publishes the static site.

The repository is public so anyone with a GitHub account can suggest a change. The required status check plus branch protection is what gates merging; please do not skip the GitHub settings above. If organization-wide rules protect every branch, allow the health workflow to update its `health-status` data branch as well.

## Daily repository health check

`.github/workflows/daily-health-check.yml` runs once per day on a single hosted runner and checks one thing for each listed repository: the unauthenticated GitHub public-repository metadata endpoint. It does **not** send a token to archived repositories, clone/download their code, run their workflows, or dispatch work in them. The run writes one small `health.json` snapshot to a separate `health-status` branch, which the website reads as read-only status data.

- `200` with public visibility → available.
- `404`, `410`, or `451` → mark unavailable and grey out the card. GitHub deliberately makes a private repository indistinguishable from a deleted or otherwise hidden repository to anonymous visitors, so the archive calls this **Unavailable publicly** rather than claiming to know which happened.
- `403` or `429` → skip that repository without changing its previous status; there is no retry loop, and it gets another check on the next scheduled day.
- Other transient failures are also skipped and keep the previous result.

This is one batch of lightweight metadata requests, not one Actions workflow per repository. The candidate-public check used for additions is also anonymous and metadata-only.

## Data and implementation

- `data/categories.json` defines the five shelves.
- `data/repositories.json` is the reviewed catalogue rendered by the site and edited by request PRs.
- `data/health.json` is the small bundled fallback snapshot for local previews and the first scheduled run.
- `scripts/` contains the issue-to-PR processor and the daily metadata checker. Both use Node's built-in APIs; `npm test` runs the unit tests without network access.
- The frontend is dependency-free HTML, CSS, and JavaScript so it can be served directly by GitHub Pages.
