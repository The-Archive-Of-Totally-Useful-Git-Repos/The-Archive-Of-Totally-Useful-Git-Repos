import { readFile } from "node:fs/promises";
import { CATEGORIES } from "./lib/archive-model.mjs";
import { findAddedRepositories, validateCatalogue } from "./lib/catalogue-validation.mjs";
import { verifyPublicRepository } from "./lib/public-repository.mjs";

const [proposedPath, basePath] = process.argv.slice(2);
if (!proposedPath || !basePath) {
  console.error("Usage: node scripts/validate-catalogue-pull-request.mjs <proposed-catalogue.json> <base-catalogue.json>");
  process.exit(2);
}

async function readCatalogue(path) {
  let contents;
  try {
    contents = await readFile(path, "utf8");
    return JSON.parse(contents);
  } catch (error) {
    throw new Error(`Could not read valid JSON from ${path}: ${error.message}`);
  }
}

async function main() {
  const [proposed, base] = await Promise.all([readCatalogue(proposedPath), readCatalogue(basePath)]);
  validateCatalogue(proposed, CATEGORIES);
  validateCatalogue(base, CATEGORIES);

  const additions = findAddedRepositories(proposed, base);
  for (const repository of additions) {
    const parsed = {
      owner: repository.slug.split("/")[0],
      name: repository.slug.split("/")[1],
    };
    await verifyPublicRepository(parsed);
    console.log(`Verified public repository: ${repository.slug}`);
  }

  console.log(`Catalogue is valid. Checked ${additions.length} new public entr${additions.length === 1 ? "y" : "ies"}.`);
}

try {
  await main();
} catch (error) {
  console.error(`Archive pull request validation failed: ${error.message}`);
  process.exitCode = 1;
}
