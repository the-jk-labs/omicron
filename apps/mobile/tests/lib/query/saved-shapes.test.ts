import { describe, expect, test } from "vitest";
import { SKIP_PERSIST } from "@/lib/query/client";
import { queryKeys } from "@/lib/query/keys";
import { toProfileData } from "@/lib/query/profile";
import { fitsShape, shapeOf } from "@/lib/query/saved-shapes";
import { makePost, makeUser } from "../../fixtures";

// Their queries set `meta: { persist: false }`.
const NEVER_SAVED = new Set(["lists-for-post"]);

const relation = { isFollowing: false, isMuted: false, isBlocked: false };
const counts = { followers: 1, following: 2 };

describe("saved shapes", () => {
  test("every query that is saved has one, or an app update would drop it", () => {
    const keys = Object.values(queryKeys).map((key): readonly unknown[] =>
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only the key's first part matters
      typeof key === "function" ? (key as (...args: unknown[]) => readonly unknown[])("x", null) : key,
    );
    const missing = keys.filter(
      (key) => !SKIP_PERSIST.has(String(key[0])) && !NEVER_SAVED.has(String(key[0])) && !shapeOf(key),
    );
    expect(missing).toEqual([]);
  });

  test("fit local and remote profiles as the profile screen caches them", () => {
    const local = toProfileData({
      ...relation,
      user: makeUser(),
      counts,
      followState: "none",
      locked: false,
      frozen: false,
    });
    const remote = toProfileData({
      ...relation,
      user: {
        id: "r1",
        username: "bob@far.example",
        displayName: "Bob",
        bio: "",
        avatarUrl: null,
        host: "far.example",
        apId: "https://far.example/users/bob",
        remote: true,
        tags: [],
      },
      counts,
    });
    expect(fitsShape(queryKeys.profile("ada"), local)).toBe(true);
    expect(fitsShape(queryKeys.profile("bob@far.example"), remote)).toBe(true);
  });

  test("tell own-post counts from own-post lists, which share a key", () => {
    const list = { pages: [{ items: [makePost()], nextCursor: null }], pageParams: [null] };
    const totals = { draft: 1, scheduled: 0, published: 3 };
    expect(fitsShape(queryKeys.ownPostCounts, totals)).toBe(true);
    expect(fitsShape(queryKeys.ownPosts("published"), list)).toBe(true);
    expect(fitsShape(queryKeys.ownPosts("published"), totals)).toBe(false);
  });

  test("accept a signed-out viewer", () => {
    expect(fitsShape(queryKeys.me, null)).toBe(true);
  });
});
