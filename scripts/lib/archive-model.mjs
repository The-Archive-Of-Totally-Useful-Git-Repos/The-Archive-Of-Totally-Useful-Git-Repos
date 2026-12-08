import { readFileSync } from "node:fs";

const categoryData = JSON.parse(readFileSync(new URL("../../data/categories.json", import.meta.url), "utf8"));
export const CATEGORIES = categoryData.categories;

const categoryById = new Map(CATEGORIES.map((category) => [category.id, category]));
const categoryByLabel = new Map(CATEGORIES.map((category) => [category.label.toLowerCase(), category]));
const ownerPattern = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const repositoryPattern = /^[A-Za-z0-9_.-]{1,100}$/;

export class UserRequestError extends Error {
  constructor(message) {
    super(message);
    this.name = "UserRequestError";
  }
}

export function parseIssueSections(body = "") {
  const fields = new Map();
  let currentHeading = null;
  for (const line of String(body).split(/\r?\n/)) {
    const heading = line.match(/^###\s+(.+?)\s*#*\s*$/);
    if (heading) {
      currentHeading = heading[1].trim().toLowerCase().replace(/\s+/g, " ");
      if (!fields.has(currentHeading)) fields.set(currentHeading, []);
      continue;
    }
    if (currentHeading) fields.get(currentHeading).push(line);
  }
  for (const [heading, lines] of fields) {
    fields.set(heading, cleanIssueResponse(lines.join("\n")));
  }
  return fields;
}

function cleanIssueResponse(value) {
  const cleaned = String(value)
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
  if (!cleaned || /^_no response_$/i.test(cleaned) || /^no response$/i.test(cleaned)) return "";
  return cleaned;
}

function getField(fields, ...names) {
  for (const name of names) {
    const value = fields.get(name);
    if (value) return value;
  }
  return "";
}

export function detectArchiveRequest(title = "", body = "") {
  const normalizedTitle = String(title).trim();
  const fields = parseIssueSections(body);
  const categoryInput = getField(fields, "category");
  const urlInput = getField(fields, "github repository url", "repository url", "github repo url");

  if (/^add\s+(?:a\s+)?(?:github\s+)?repo(?:sitory)?\b/i.test(normalizedTitle) || fields.has("category")) {
    return {
      action: "add",
      categoryInput,
      urlInput,
      reason: getField(fields, "why it belongs", "why this repo belongs", "why it is useful", "why this repository is useful", "why should it be included"),
    };
  }

  if (/^remove\s+(?:a\s+)?(?:github\s+)?repo(?:sitory)?\b/i.test(normalizedTitle) || fields.has("why should it be removed?")) {
    return {
      action: "remove",
      urlInput,
      reason: getField(fields, "why should it be removed?", "why should it be removed", "why remove it", "reason for removal"),
    };
  }
  return null;
}

export function parseGitHubRepositoryUrl(value) {
  const candidate = String(value ?? "").trim();
  if (!candidate || candidate.length > 512) {
    throw new UserRequestError("Add a full GitHub repository URL, such as https://github.com/owner/repo.");
  }

  let url;
  try {
    url = new URL(candidate);
  } catch {
    throw new UserRequestError("Add a full GitHub repository URL, such as https://github.com/owner/repo.");
  }

  if (
    url.protocol !== "https:" ||
    url.hostname.toLowerCase() !== "github.com" ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new UserRequestError("Use a plain https://github.com/owner/repo URL.");
  }

  const path = url.pathname.replace(/\/+$/, "");
  const parts = path.split("/").filter(Boolean);
  if (parts.length !== 2) {
    throw new UserRequestError("Use the repository's main page, not a file, issue, or subfolder link.");
  }

  const owner = parts[0];
  const name = parts[1].replace(/\.git$/i, "");
  if (!ownerPattern.test(owner) || !repositoryPattern.test(name) || name === "." || name === "..") {
    throw new UserRequestError("That doesn't look like a valid GitHub owner/repository path.");
  }

  return {
    owner,
    name,
    slug: `${owner}/${name}`,
    url: `https://github.com/${owner}/${name}`,
  };
}

export function resolveCategory(value) {
  const normalized = String(value ?? "").trim().toLowerCase();
  const category = categoryById.get(normalized) ?? categoryByLabel.get(normalized);
  if (!category) {
    throw new UserRequestError("Choose one of the five archive categories: Seriously Useful, Seriously Entertaining, Seriously Huge, Seriously Educational, or Seriously Weird.");
  }
  return category;
}

export function normalizeDescription(value) {
  const description = cleanIssueResponse(value)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 280);
  return description || "Community recommendation — review the repository's README for details.";
}

export function createRepositoryEntry({ urlInput, categoryInput, reason, addedAt }) {
  const repo = parseGitHubRepositoryUrl(urlInput);
  const category = resolveCategory(categoryInput);
  return {
    slug: repo.slug,
    url: repo.url,
    category: category.id,
    description: normalizeDescription(reason),
    addedAt,
  };
}

export function findRepository(repositories, slug) {
  const key = String(slug).toLowerCase();
  return repositories.find((repo) => String(repo.slug).toLowerCase() === key) ?? null;
}

export function sortRepositories(repositories) {
  const order = new Map(CATEGORIES.map((category, index) => [category.id, index]));
  return [...repositories].sort((a, b) => {
    const categoryDifference = (order.get(a.category) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.category) ?? Number.MAX_SAFE_INTEGER);
    if (categoryDifference !== 0) return categoryDifference;
    return a.slug.localeCompare(b.slug, "en", { sensitivity: "base", numeric: true });
  });
}

export function addRepository(repositories, entry) {
  if (findRepository(repositories, entry.slug)) {
    throw new UserRequestError(`${entry.slug} is already in the archive.`);
  }
  return sortRepositories([...repositories, entry]);
}

export function removeRepository(repositories, slug) {
  const existing = findRepository(repositories, slug);
  if (!existing) throw new UserRequestError(`${slug} isn't in the archive, so there is nothing to remove.`);
  return repositories.filter((repo) => String(repo.slug).toLowerCase() !== String(slug).toLowerCase());
}
