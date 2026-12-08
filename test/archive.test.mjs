import test from "node:test";
import assert from "node:assert/strict";
import {
  CATEGORIES,
  UserRequestError,
  addRepository,
  createRepositoryEntry,
  findRepository,
  parseGitHubRepositoryUrl,
  removeRepository,
} from "../scripts/lib/archive-model.mjs";
import { findAddedRepositories, validateCatalogue } from "../scripts/lib/catalogue-validation.mjs";
import { verifyPublicRepository } from "../scripts/lib/public-repository.mjs";
import { buildHealthSnapshot } from "../scripts/lib/health-check.mjs";
import { readFile } from "node:fs/promises";

const catalog = JSON.parse(await readFile(new URL("../data/repositories.json", import.meta.url), "utf8"));

test("the archive starts with 15 repositories split across the five requested categories", () => {
  assert.equal(CATEGORIES.length, 5);
  assert.equal(catalog.length, 15);
  for (const category of CATEGORIES) {
    assert.equal(catalog.filter((repository) => repository.category === category.id).length, 3, category.label);
  }
});

test("parses and canonicalizes a GitHub repository URL", () => {
  assert.deepEqual(parseGitHubRepositoryUrl("https://github.com/Owner/a-repo.git/"), {
    owner: "Owner",
    name: "a-repo",
    slug: "Owner/a-repo",
    url: "https://github.com/Owner/a-repo",
  });
});

test("rejects non-repository links and non-GitHub hosts", () => {
  for (const value of [
    "http://github.com/owner/repo",
    "https://example.com/owner/repo",
    "https://github.com/owner/repo/issues/1",
    "https://github.com/owner/repo?tab=readme",
    "git@github.com:owner/repo.git",
  ]) {
    assert.throws(() => parseGitHubRepositoryUrl(value), UserRequestError, value);
  }
});

test("adds a complete, category-sorted archive entry and rejects duplicates", () => {
  const entry = createRepositoryEntry({
    urlInput: "https://github.com/NewOwner/GreatRepo",
    categoryInput: "Seriously Weird",
    reason: "A delightfully odd programming language.",
    addedAt: "2026-12-08",
  });
  const updated = addRepository(catalog, entry);
  assert.deepEqual(updated.at(-1), entry);
  assert.equal(findRepository(updated, "newowner/greatrepo").description, "A delightfully odd programming language.");
  assert.throws(() => addRepository(updated, { ...entry, slug: "NEWOWNER/GREATREPO" }), UserRequestError);
  assert.throws(
    () => createRepositoryEntry({ urlInput: "https://github.com/owner/repo", categoryInput: "Other", addedAt: "2026-12-08" }),
    /Choose one of the five archive categories/,
  );
});

test("removes an entry by repository slug without changing the rest", () => {
  const updated = removeRepository(catalog, "CHROMIUM/CHROMIUM");
  assert.equal(updated.length, catalog.length - 1);
  assert.equal(findRepository(updated, "chromium/chromium"), null);
  assert.throws(() => removeRepository(updated, "not/in-the-archive"), UserRequestError);
});

test("validates a proposed catalogue and identifies only its new entries", () => {
  const entry = createRepositoryEntry({
    urlInput: "https://github.com/newowner/new-public-project",
    categoryInput: "Seriously Educational",
    reason: "A clear hands-on guide to systems programming.",
    addedAt: "2026-12-08",
  });
  const proposed = addRepository(catalog, entry);
  assert.equal(validateCatalogue(proposed, CATEGORIES), true);
  assert.deepEqual(findAddedRepositories(proposed, catalog), [entry]);
  assert.deepEqual(findAddedRepositories(catalog, proposed), []);
});

test("rejects duplicate, malformed, and unknown-category catalogue entries", () => {
  assert.throws(() => validateCatalogue([...catalog, catalog[0]], CATEGORIES), /duplicate repository/i);
  const wrongSlug = catalog.map((entry, index) => index === 0 ? { ...entry, slug: "someone/else" } : entry);
  assert.throws(() => validateCatalogue(wrongSlug, CATEGORIES), /slug that does not match/);
  const wrongCategory = catalog.map((entry, index) => index === 0 ? { ...entry, category: "other" } : entry);
  assert.throws(() => validateCatalogue(wrongCategory, CATEGORIES), /unknown category/);
  const badDate = catalog.map((entry, index) => index === 0 ? { ...entry, addedAt: "2026-02-30" } : entry);
  assert.throws(() => validateCatalogue(badDate, CATEGORIES), /invalid addedAt date/);
});

test("the suggestion form routes directly to GitHub's catalogue editor, never to a new issue", async () => {
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const workflow = await readFile(new URL("../.github/workflows/archive-pull-request.yml", import.meta.url), "utf8");
  assert.match(app, /\/edit\/main\/data\/repositories\.json/);
  assert.match(app, /window\.open\(GITHUB_EDITOR_URL/);
  assert.doesNotMatch(app, /\/issues\/new|createIssueLink/);
  assert.match(html, /no issue is created/i);
  assert.match(html, /Propose changes/);
  assert.match(workflow, /contents:\s*read/);
  assert.doesNotMatch(workflow, /^\s+issues:/m);
  assert.doesNotMatch(workflow, /pull-requests:\s*write|GITHUB_TOKEN/);
});

test("addition validation checks public metadata without sending credentials", async () => {
  let requested;
  await verifyPublicRepository(
    parseGitHubRepositoryUrl("https://github.com/owner/public-repo"),
    async (url, options) => {
      requested = { url, options };
      return new Response(JSON.stringify({ private: false, visibility: "public" }), { status: 200 });
    },
  );
  assert.match(requested.url, /^https:\/\/api\.github\.com\/repos\/owner\/public-repo$/);
  assert.equal("Authorization" in requested.options.headers, false);
});

test("addition validation refuses repositories that are not publicly visible", async () => {
  await assert.rejects(
    verifyPublicRepository(
      parseGitHubRepositoryUrl("https://github.com/owner/private-repo"),
      async () => new Response(JSON.stringify({ message: "Not Found" }), { status: 404 }),
    ),
    /live public repository/,
  );
});

test("daily checks gray unavailable repositories and retain state after 403/429", async () => {
  const previous = {
    repositories: {
      "owner/rate-limited": { state: "public", checkedAt: "2026-12-07" },
      "owner/forbidden": { state: "unavailable", checkedAt: "2026-12-06" },
      "owner/transient": { state: "public", checkedAt: "2026-12-05" },
    },
  };
  const requested = [];
  const responseFor = (url) => {
    if (url.endsWith("/owner/live")) return new Response(JSON.stringify({ private: false, visibility: "public" }), { status: 200 });
    if (url.endsWith("/owner/private")) return new Response(JSON.stringify({ private: true, visibility: "private" }), { status: 200 });
    if (url.endsWith("/owner/missing")) return new Response("Not Found", { status: 404 });
    if (url.endsWith("/owner/rate-limited")) return new Response("Rate limited", { status: 429 });
    if (url.endsWith("/owner/forbidden")) return new Response("Forbidden", { status: 403 });
    return new Response("Unavailable", { status: 502 });
  };
  const { snapshot, stats } = await buildHealthSnapshot(
    ["live", "private", "missing", "rate-limited", "forbidden", "transient"].map((name) => ({ slug: `owner/${name}` })),
    previous,
    {
      now: new Date("2026-12-08T07:30:00.000Z"),
      fetchImpl: async (url, options) => {
        requested.push({ url, options });
        return responseFor(url);
      },
    },
  );

  assert.equal(snapshot.repositories["owner/live"].state, "public");
  assert.equal(snapshot.repositories["owner/private"].state, "unavailable");
  assert.equal(snapshot.repositories["owner/missing"].state, "unavailable");
  assert.deepEqual(snapshot.repositories["owner/rate-limited"], previous.repositories["owner/rate-limited"]);
  assert.deepEqual(snapshot.repositories["owner/forbidden"], previous.repositories["owner/forbidden"]);
  assert.deepEqual(snapshot.repositories["owner/transient"], previous.repositories["owner/transient"]);
  assert.deepEqual(stats, { public: 1, unavailable: 2, skipped: 3 });
  assert.equal(requested.every(({ options }) => !("Authorization" in options.headers)), true);
  assert.equal(snapshot.updatedAt, "2026-12-08T07:30:00.000Z");
});
