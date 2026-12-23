import { API_VERSION } from "@omicron/contract";
import { QueryClient, type QueryKey } from "@tanstack/react-query";
import { persistQueryClientRestore } from "@tanstack/react-query-persist-client";
import { describe, expect, test } from "vitest";
import { cacheBuster, persistOptionsFor } from "@/lib/query/client";
import { queryKeys } from "@/lib/query/keys";
import { storage } from "@/lib/storage";
import { makeMe, makePost } from "../../fixtures";

const ORIGIN = "https://blog.example";
const feedKey = queryKeys.feed("local", null);
const feed = (post: unknown) => ({ pages: [{ items: [post], nextCursor: null }], pageParams: [null] });

/** Starts the app on a cache that the code named by `buster` saved. */
async function restore(buster: string, entries: [QueryKey, unknown][]) {
  const now = Date.now();
  const queries = entries.map(([queryKey, data]) => ({
    queryKey,
    queryHash: JSON.stringify(queryKey),
    state: { data, dataUpdatedAt: now, status: "success", fetchStatus: "idle" },
  }));
  storage.set(
    `query-cache:${ORIGIN}`,
    JSON.stringify({ timestamp: now, buster, clientState: { mutations: [], queries } }),
  );
  const queryClient = new QueryClient();
  await persistQueryClientRestore({ queryClient, ...persistOptionsFor(ORIGIN) });
  return queryClient;
}

describe("the saved cache after an app update", () => {
  test.each([
    ["an over-the-air update", cacheBuster("7", "update-0")],
    ["a new build", cacheBuster("6", "update-0")],
  ])("is kept after %s", async (_name, buster) => {
    const me = makeMe();
    const page = feed(makePost());
    const client = await restore(buster, [
      [queryKeys.me, me],
      [feedKey, page],
    ]);
    expect(client.getQueryData(queryKeys.me)).toEqual(me);
    expect(client.getQueryData(feedKey)).toEqual(page);
  });

  test("loses only the entries the new code can't read", async () => {
    const { author: _author, ...old } = makePost();
    const client = await restore(cacheBuster("7", "update-0"), [
      [queryKeys.me, makeMe()],
      [feedKey, feed(old)],
      [["no-longer-used"], { any: "thing" }],
    ]);
    expect(client.getQueryData(queryKeys.me)).toBeDefined();
    expect(client.getQueryData(feedKey)).toBeUndefined();
    expect(client.getQueryData(["no-longer-used"])).toBeUndefined();
  });

  test("is dropped whole when the contract's version moves", async () => {
    const client = await restore(cacheBuster("7", "update-1", API_VERSION + 1), [[queryKeys.me, makeMe()]]);
    expect(client.getQueryData(queryKeys.me)).toBeUndefined();
  });

  test("isn't checked again while the code stays the same", async () => {
    const client = await restore(cacheBuster(), [[["anything"], { any: "thing" }]]);
    expect(client.getQueryData(["anything"])).toEqual({ any: "thing" });
  });
});
