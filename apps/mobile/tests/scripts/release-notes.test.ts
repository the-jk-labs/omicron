import { describe, expect, test } from "vitest";
import { version } from "../../package.json";
import { MAX_LENGTH, readReleaseNotes, releaseNotes } from "../../scripts/release-notes";

const CHANGELOG = "# Changelog\n\nIntro.\n\n## 1.0.10\n\n- Ten\n\n## 1.0.1\n\n- One\n- Two\n\n## 1.0.0\n\nFirst.\n";

describe("releaseNotes", () => {
  test("returns only the section of that version", () => {
    expect(releaseNotes(CHANGELOG, "1.0.1")).toBe("- One\n- Two");
    expect(releaseNotes(CHANGELOG, "1.0.10")).toBe("- Ten");
    expect(releaseNotes(CHANGELOG, "1.0.0")).toBe("First.");
  });

  test("reads a file with Windows line endings", () => {
    expect(releaseNotes(CHANGELOG.replaceAll("\n", "\r\n"), "1.0.1")).toBe("- One\n- Two");
  });

  test("says which section to add when the version has none", () => {
    expect(() => releaseNotes(CHANGELOG, "1.0.2")).toThrow('Add a "## 1.0.2" section');
    // A dot is not a wildcard, and a longer version is not a match.
    expect(() => releaseNotes("## 1x0x1\n\n- No\n\n## 1.0.10\n\n- No\n", "1.0.1")).toThrow(
      "no release notes for 1.0.1",
    );
  });

  test("rejects an empty section", () => {
    expect(() => releaseNotes("## 1.0.2\n\n## 1.0.1\n\n- One\n", "1.0.2")).toThrow("is empty");
  });

  test("rejects notes that F-Droid would cut off", () => {
    expect(releaseNotes(`## 1.0.2\n\n${"a".repeat(MAX_LENGTH)}\n`, "1.0.2")).toHaveLength(MAX_LENGTH);
    expect(() => releaseNotes(`## 1.0.2\n\n${"a".repeat(MAX_LENGTH + 1)}\n`, "1.0.2")).toThrow("at most 500");
  });

  test("the current version has notes", () => {
    expect(readReleaseNotes(version)).not.toBe("");
  });
});
