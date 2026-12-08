import { readFileSync } from "node:fs";
import {
  CATEGORIES,
  UserRequestError,
  addRepository,
  createRepositoryEntry,
  detectArchiveRequest,
  findRepository,
  parseGitHubRepositoryUrl,
  removeRepository,
  resolveCategory,
} from "./lib/archive-model.mjs";
import { verifyPublicRepository } from "./lib/public-repository.mjs";

const API_ROOT = "https://api.github.com";
const API_HEADERS = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "totally-useful-repo-archive-workflow",
};
const PR_COMMENT_MARKER = "<!-- archive-request-pull-request -->";
const ERROR_COMMENT_MARKER = "<!-- archive-request-validation -->";

class GitHubApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
  }
}

const token = process.env.GITHUB_TOKEN;
const repositoryName = process.env.GITHUB_REPOSITORY;
const eventPath = process.env.GITHUB_EVENT_PATH;
if (!token || !repositoryName || !eventPath) {
  throw new Error("This script must run in its GitHub Actions workflow context.");
}

const [owner, repo] = repositoryName.split("/");
if (!owner || !repo || repositoryName.split("/").length !== 2) {
  throw new Error("GITHUB_REPOSITORY must use the owner/repository format.");
}

async function githubApi(path, { method = "GET", body } = {}) {
  const response = await fetch(`${API_ROOT}${path}`, {
    method,
    headers: {
      ...API_HEADERS,
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (response.status === 204) return null;
  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    throw new GitHubApiError(response.status, payload?.message ?? `GitHub API returned HTTP ${response.status}.`);
  }
  return payload;
}

function decodeContent(file) {
  if (!file || file.type !== "file" || typeof file.content !== "string") {
    throw new Error("The archive catalog is missing or is not a file.");
  }
  try {
    return JSON.parse(Buffer.from(file.content.replace(/\s/g, ""), "base64").toString("utf8"));
  } catch {
    throw new Error("The archive catalog is not valid JSON.");
  }
}

async function getCatalog(branch) {
  const query = new URLSearchParams({ ref: branch });
  const file = await githubApi(`/repos/${owner}/${repo}/contents/data/repositories.json?${query}`);
  const repositories = decodeContent(file);
  if (!Array.isArray(repositories)) throw new Error("The archive catalog must contain a JSON array.");
  return { repositories, sha: file.sha };
}

async function getOptionalBranchFile(branch) {
  const query = new URLSearchParams({ ref: branch });
  try {
    return await githubApi(`/repos/${owner}/${repo}/contents/data/repositories.json?${query}`);
  } catch (error) {
    if (error instanceof GitHubApiError && error.status === 404) return null;
    throw error;
  }
}

async function getRef(refName) {
  try {
    return await githubApi(`/repos/${owner}/${repo}/git/ref/${refName}`);
  } catch (error) {
    if (error instanceof GitHubApiError && error.status === 404) return null;
    throw error;
  }
}

async function ensureRequestBranch(branchName, baseSha) {
  const existing = await getRef(`heads/${branchName}`);
  if (existing) return existing;
  try {
    return await githubApi(`/repos/${owner}/${repo}/git/refs`, {
      method: "POST",
      body: { ref: `refs/heads/${branchName}`, sha: baseSha },
    });
  } catch (error) {
    // If a duplicate event raced the branch creation, reuse the new branch.
    if (error instanceof GitHubApiError && error.status === 422) {
      const raced = await getRef(`heads/${branchName}`);
      if (raced) return raced;
    }
    throw error;
  }
}

function sameCatalog(first, second) {
  return JSON.stringify(first) === JSON.stringify(second);
}

async function writeCatalogToBranch(branchName, currentFile, updatedRepositories, issueNumber) {
  if (currentFile) {
    const existing = decodeContent(currentFile);
    if (sameCatalog(existing, updatedRepositories)) return;
  }
  await githubApi(`/repos/${owner}/${repo}/contents/data/repositories.json`, {
    method: "PUT",
    body: {
      message: `Archive request: update repositories for issue #${issueNumber}`,
      content: Buffer.from(`${JSON.stringify(updatedRepositories, null, 2)}\n`, "utf8").toString("base64"),
      ...(currentFile?.sha ? { sha: currentFile.sha } : {}),
      branch: branchName,
    },
  });
}

async function upsertIssueComment(issueNumber, marker, message) {
  const comments = await githubApi(`/repos/${owner}/${repo}/issues/${issueNumber}/comments?per_page=100`);
  const botComment = comments.find((comment) => comment.user?.type === "Bot" && comment.body?.includes(marker));
  const body = `${marker}\n\n${message}`;
  if (botComment) {
    await githubApi(`/repos/${owner}/${repo}/issues/comments/${botComment.id}`, { method: "PATCH", body: { body } });
  } else {
    await githubApi(`/repos/${owner}/${repo}/issues/${issueNumber}/comments`, { method: "POST", body: { body } });
  }
}

async function updateExistingIssueComment(issueNumber, marker, message) {
  const comments = await githubApi(`/repos/${owner}/${repo}/issues/${issueNumber}/comments?per_page=100`);
  const botComment = comments.find((comment) => comment.user?.type === "Bot" && comment.body?.includes(marker));
  if (botComment) {
    await githubApi(`/repos/${owner}/${repo}/issues/comments/${botComment.id}`, {
      method: "PATCH",
      body: { body: `${marker}\n\n${message}` },
    });
  }
}

async function closeExistingRequestPullRequest(issueNumber) {
  const branchName = `archive-requests/issue-${issueNumber}`;
  const pullRequest = await findExistingPullRequest(branchName);
  if (pullRequest && !pullRequest.merged_at && pullRequest.state === "open") {
    await githubApi(`/repos/${owner}/${repo}/pulls/${pullRequest.number}`, {
      method: "PATCH",
      body: { state: "closed" },
    });
  }
}

function makePullRequestBody({ issue, action, entry, category, defaultBranch }) {
  const verb = action === "add" ? "Add" : "Remove";
  return [
    "## Archive change",
    "",
    `**${verb}:** [\`${entry.slug}\`](${entry.url})`,
    `**Category:** ${category.label}`,
    "",
    `**Request:** #${issue.number} (submitted by @${issue.user?.login ?? "a community contributor"})`,
    "",
    "Please review the repository's fit and public availability. This pull request changes the structured archive catalog and will update its rendered card when merged.",
    "",
    `Closes #${issue.number}`,
    "",
    `Target branch: \`${defaultBranch}\`.`,
  ].join("\n");
}

async function findExistingPullRequest(branchName) {
  const query = new URLSearchParams({ state: "all", head: `${owner}:${branchName}`, per_page: "100" });
  const pullRequests = await githubApi(`/repos/${owner}/${repo}/pulls?${query}`);
  return pullRequests.find((pullRequest) => pullRequest.head?.ref === branchName) ?? null;
}

async function main() {
  const event = JSON.parse(readFileSync(eventPath, "utf8"));
  const issue = event.issue;
  if (!issue || issue.state !== "open") {
    console.log("No open issue to process.");
    return;
  }

  const request = detectArchiveRequest(issue.title, issue.body ?? "");
  if (!request) {
    console.log(`Issue #${issue.number} is not an archive request; no changes made.`);
    return;
  }

  try {
    const repoMetadata = await githubApi(`/repos/${owner}/${repo}`);
    const defaultBranch = repoMetadata.default_branch;
    if (!defaultBranch) throw new Error("The archive repository has no default branch configured.");

    const baseCatalog = await getCatalog(defaultBranch);
    const parsedRepository = parseGitHubRepositoryUrl(request.urlInput);
    let updatedRepositories;
    let entry;
    let category;

    if (request.action === "add") {
      // Resolving against the shared category list rejects anything outside the five shelves.
      category = resolveCategory(request.categoryInput);
      if (findRepository(baseCatalog.repositories, parsedRepository.slug)) {
        throw new UserRequestError(`${parsedRepository.slug} is already in the archive.`);
      }
      // This is an anonymous metadata-only request to the candidate's public repo endpoint.
      // The archive's GITHUB_TOKEN is deliberately never sent to an archived repository.
      const publicMetadata = await verifyPublicRepository(parsedRepository);
      if (publicMetadata?.private !== false || publicMetadata?.visibility !== "public") {
        throw new UserRequestError("Only public GitHub repositories can be added to this archive.");
      }
      entry = createRepositoryEntry({ ...request, addedAt: new Date().toISOString().slice(0, 10) });
      updatedRepositories = addRepository(baseCatalog.repositories, entry);
    } else {
      entry = findRepository(baseCatalog.repositories, parsedRepository.slug);
      if (!entry) throw new UserRequestError(`${parsedRepository.slug} isn't in the archive, so there is nothing to remove.`);
      category = CATEGORIES.find((candidate) => candidate.id === entry.category) ?? CATEGORIES[0];
      updatedRepositories = removeRepository(baseCatalog.repositories, parsedRepository.slug);
    }

    const branchName = `archive-requests/issue-${issue.number}`;
    const baseRef = await getRef(`heads/${defaultBranch}`);
    const baseSha = baseRef?.object?.sha;
    if (!baseSha) throw new Error(`Could not resolve the default branch ref: ${defaultBranch}.`);
    await ensureRequestBranch(branchName, baseSha);
    const currentBranchFile = await getOptionalBranchFile(branchName);
    await writeCatalogToBranch(branchName, currentBranchFile, updatedRepositories, issue.number);

    const title = `Archive: ${request.action} ${entry.slug}`;
    const body = makePullRequestBody({ issue, action: request.action, entry, category, defaultBranch });
    const existingPullRequest = await findExistingPullRequest(branchName);
    const pullRequest = existingPullRequest
      ? await githubApi(`/repos/${owner}/${repo}/pulls/${existingPullRequest.number}`, { method: "PATCH", body: { title, body, state: "open" } })
      : await githubApi(`/repos/${owner}/${repo}/pulls`, {
          method: "POST",
          body: { title, body, head: branchName, base: defaultBranch, draft: false },
        });

    await upsertIssueComment(
      issue.number,
      PR_COMMENT_MARKER,
      `Your ${request.action === "add" ? "addition" : "removal"} is ready for review: [PR #${pullRequest.number}](${pullRequest.html_url}). The archive changes only after the pull request is approved and merged.`,
    );
    await updateExistingIssueComment(issue.number, ERROR_COMMENT_MARKER, `This request has now been validated. Please follow [PR #${pullRequest.number}](${pullRequest.html_url}) for the review.`);
    console.log(`Opened or updated PR #${pullRequest.number} for issue #${issue.number}.`);
  } catch (error) {
    if (error instanceof UserRequestError) {
      await closeExistingRequestPullRequest(issue.number);
      await upsertIssueComment(issue.number, ERROR_COMMENT_MARKER, `**No pull request is ready for this version of the request.** ${error.message}\n\nCorrect the request and edit this issue to try again.`);
      console.log(`Issue #${issue.number} needs a correction: ${error.message}`);
      return;
    }
    throw error;
  }
}

await main();
