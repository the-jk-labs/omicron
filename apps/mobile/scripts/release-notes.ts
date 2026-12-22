// Reads a version's section from CHANGELOG.md. The release workflow and fdroid/build.sh print it with
// `node scripts/release-notes.ts <version>`; `pnpm check` requires one for the version in package.json.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(import.meta.dirname, "..");
/** F-Droid cuts "What's new" off here. */
export const MAX_LENGTH = 500;

export function releaseNotes(changelog: string, version: string): string {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trimEnd() === `## ${version}`);
  if (start === -1) {
    throw new Error(
      `apps/mobile/CHANGELOG.md has no release notes for ${version}. Add a "## ${version}" section that tells users what changed.`,
    );
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("## "));
  const notes = (end === -1 ? rest : rest.slice(0, end)).join("\n").trim();
  if (!notes) throw new Error(`The "## ${version}" section in apps/mobile/CHANGELOG.md is empty.`);
  if (notes.length > MAX_LENGTH) {
    throw new Error(
      `The release notes for ${version} are ${notes.length} characters long. F-Droid shows at most ${MAX_LENGTH}.`,
    );
  }
  return notes;
}

export function readReleaseNotes(version: string): string {
  return releaseNotes(readFileSync(resolve(ROOT, "CHANGELOG.md"), "utf8"), version);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const version = process.argv[2];
  if (!version) throw new Error("Usage: node scripts/release-notes.ts <version>");
  console.log(readReleaseNotes(version));
}
