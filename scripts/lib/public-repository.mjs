import { UserRequestError } from "./archive-model.mjs";

const PUBLIC_API_HEADERS = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "totally-useful-repo-archive-request-check",
};

/** Validate a contribution using an anonymous metadata-only request. */
export async function verifyPublicRepository(repository, fetchImpl = fetch) {
  const endpoint = `https://api.github.com/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}`;
  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: "GET",
      headers: { ...PUBLIC_API_HEADERS },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new UserRequestError("GitHub's public repository check could not be reached. Retry the pull request check later.");
  }

  if (response.status === 403 || response.status === 429) {
    throw new UserRequestError("GitHub rate-limited the public metadata check (403/429). This repository was not treated as unavailable; retry the pull request check later.");
  }
  if (response.status === 404 || response.status === 410 || response.status === 451) {
    throw new UserRequestError("GitHub does not show this as a live public repository. Only public repositories can be added.");
  }
  if (!response.ok) {
    throw new UserRequestError(`GitHub could not verify this repository right now (HTTP ${response.status}). Retry the pull request check later.`);
  }

  let metadata;
  try {
    metadata = await response.json();
  } catch {
    throw new UserRequestError("GitHub returned unreadable repository metadata. Please try this request again later.");
  }
  if (metadata?.private !== false || metadata?.visibility !== "public") {
    throw new UserRequestError("Only public GitHub repositories can be added to this archive.");
  }
  return metadata;
}
