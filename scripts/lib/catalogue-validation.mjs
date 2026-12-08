import { parseGitHubRepositoryUrl, UserRequestError } from "./archive-model.mjs";

export function validateCatalogue(repositories, categories) {
  if (!Array.isArray(repositories)) {
    throw new UserRequestError("The repository catalogue must be a JSON array.");
  }

  const categoryIds = new Set(categories.map((category) => category.id));
  const seenSlugs = new Set();

  for (const [index, entry] of repositories.entries()) {
    const row = index + 1;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new UserRequestError(`Catalogue entry ${row} must be an object.`);
    }

    const parsedRepository = parseGitHubRepositoryUrl(entry.url);
    if (entry.slug !== parsedRepository.slug) {
      throw new UserRequestError(`Catalogue entry ${row} has a slug that does not match its GitHub URL.`);
    }
    if (!categoryIds.has(entry.category)) {
      throw new UserRequestError(`Catalogue entry ${row} uses an unknown category: ${entry.category ?? "(missing)"}.`);
    }
    if (typeof entry.description !== "string" || !entry.description.trim() || entry.description.length > 280) {
      throw new UserRequestError(`Catalogue entry ${row} needs a description of 1 to 280 characters.`);
    }
    if (typeof entry.addedAt !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(entry.addedAt)) {
      throw new UserRequestError(`Catalogue entry ${row} needs an addedAt date in YYYY-MM-DD format.`);
    }
    const addedAt = new Date(`${entry.addedAt}T00:00:00.000Z`);
    if (Number.isNaN(addedAt.getTime()) || addedAt.toISOString().slice(0, 10) !== entry.addedAt) {
      throw new UserRequestError(`Catalogue entry ${row} has an invalid addedAt date.`);
    }

    const normalizedSlug = entry.slug.toLowerCase();
    if (seenSlugs.has(normalizedSlug)) {
      throw new UserRequestError(`The catalogue contains a duplicate repository: ${entry.slug}.`);
    }
    seenSlugs.add(normalizedSlug);
  }

  return true;
}

export function findAddedRepositories(proposed, base) {
  const baseSlugs = new Set(base.map((repository) => String(repository.slug).toLowerCase()));
  return proposed.filter((repository) => !baseSlugs.has(String(repository.slug).toLowerCase()));
}
