const GITHUB_API = "https://api.github.com";
const API_HEADERS = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "totally-useful-repo-archive-health-check",
};

function findPrevious(previous, slug) {
  const records = previous?.repositories ?? {};
  const key = Object.keys(records).find((candidate) => candidate.toLowerCase() === slug.toLowerCase());
  return key ? records[key] : null;
}

function retainPrevious(previousRecord) {
  return previousRecord ? { ...previousRecord } : null;
}

/**
 * Check only the unauthenticated, public repository-metadata endpoint.
 * There is deliberately no GitHub token, clone, archive download, or workflow dispatch here.
 * GitHub hides private repositories from anonymous callers, so 404 means unavailable publicly
 * (which can include private, deleted, or otherwise hidden repositories).
 */
export async function buildHealthSnapshot(repositories, previous = {}, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now instanceof Date ? options.now : new Date();
  const checkedAt = now.toISOString().slice(0, 10);
  const updatedAt = now.toISOString();
  const oldRecords = previous?.repositories ?? {};
  const nextRecords = {};
  const stats = { public: 0, unavailable: 0, skipped: 0 };

  for (const repository of repositories) {
    const slug = String(repository.slug ?? "").trim();
    const segments = slug.split("/");
    const previousRecord = findPrevious({ repositories: oldRecords }, slug);

    if (segments.length !== 2 || segments.some((segment) => !segment)) {
      if (previousRecord) nextRecords[slug] = retainPrevious(previousRecord);
      stats.skipped += 1;
      continue;
    }

    const [owner, name] = segments;
    const endpoint = `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
    let response;
    try {
      response = await fetchImpl(endpoint, {
        method: "GET",
        headers: { ...API_HEADERS },
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      if (previousRecord) nextRecords[slug] = retainPrevious(previousRecord);
      stats.skipped += 1;
      console.warn(`Health check skipped for ${slug}: ${error?.name ?? "network error"}.`);
      continue;
    }

    if (response.status === 403 || response.status === 429) {
      if (previousRecord) nextRecords[slug] = retainPrevious(previousRecord);
      stats.skipped += 1;
      console.warn(`Health check skipped for ${slug}: GitHub returned ${response.status}; it will be checked on the next scheduled run.`);
      continue;
    }

    if (response.status === 404 || response.status === 410 || response.status === 451) {
      nextRecords[slug] = { state: "unavailable", checkedAt };
      stats.unavailable += 1;
      continue;
    }

    if (!response.ok) {
      if (previousRecord) nextRecords[slug] = retainPrevious(previousRecord);
      stats.skipped += 1;
      console.warn(`Health check skipped for ${slug}: GitHub returned ${response.status}.`);
      continue;
    }

    let metadata;
    try {
      metadata = await response.json();
    } catch {
      if (previousRecord) nextRecords[slug] = retainPrevious(previousRecord);
      stats.skipped += 1;
      console.warn(`Health check skipped for ${slug}: GitHub returned invalid metadata.`);
      continue;
    }

    if (metadata?.private === true || metadata?.visibility !== "public") {
      nextRecords[slug] = { state: "unavailable", checkedAt };
      stats.unavailable += 1;
    } else {
      nextRecords[slug] = { state: "public", checkedAt };
      stats.public += 1;
    }
  }

  return {
    snapshot: {
      schemaVersion: 1,
      updatedAt,
      repositories: nextRecords,
    },
    stats,
  };
}
