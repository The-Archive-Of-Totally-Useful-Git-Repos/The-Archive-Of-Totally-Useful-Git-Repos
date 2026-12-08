import { readFileSync, writeFileSync } from "node:fs";
import { buildHealthSnapshot } from "./lib/health-check.mjs";

function readJson(path, fallback) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return fallback;
    throw error;
  }
}

const [previousPath, outputPath] = process.argv.slice(2);
if (!previousPath || !outputPath) {
  console.error("Usage: node scripts/check-health.mjs <previous-health.json> <output-health.json>");
  process.exitCode = 2;
} else {
  const catalog = readJson("data/repositories.json", []);
  if (!Array.isArray(catalog)) throw new Error("data/repositories.json must contain a JSON array.");
  const previous = readJson(previousPath, { repositories: {} });
  const { snapshot, stats } = await buildHealthSnapshot(catalog, previous);
  writeFileSync(outputPath, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  console.log(`Health snapshot written. Public: ${stats.public}; unavailable: ${stats.unavailable}; skipped: ${stats.skipped}.`);
}
