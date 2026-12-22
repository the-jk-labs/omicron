import { act, renderHook } from "@testing-library/react-native";
import * as Application from "expo-application";
import * as WebBrowser from "expo-web-browser";
import { AppState, Linking } from "react-native";
import { fetch } from "react-native-nitro-fetch";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { storage } from "@/lib/storage";
import {
  checkForRelease,
  openReleaseUpdate,
  parseReleases,
  releaseToOffer,
  useNewRelease,
  type Release,
} from "@/lib/updates/release";

const app = vi.hoisted(() => ({ applicationId: "blog.omicron.app", nativeBuildVersion: "3" }));
vi.mock("expo-application", () => ({
  nativeApplicationVersion: "1.0.0",
  get applicationId() {
    return app.applicationId;
  },
  get nativeBuildVersion() {
    return app.nativeBuildVersion;
  },
}));
vi.mock("expo-web-browser", () => ({ openBrowserAsync: vi.fn<() => Promise<void>>(async () => undefined) }));

const DAY = 24 * 60 * 60 * 1000;
const get = vi.mocked(fetch);

const version = (versionCode: number, versionName: string, added: number, notes?: string) => ({
  added,
  file: { name: `/omicron-${versionName}.apk` },
  manifest: { versionName, versionCode, nativecode: ["arm64-v8a"] },
  ...(notes === undefined ? {} : { whatsNew: { "en-US": notes } }),
});
const index = (...versions: ReturnType<typeof version>[]) => ({
  repo: { address: "https://fdroid.omicron.blog/repo" },
  packages: {
    "blog.omicron.app": { metadata: {}, versions: Object.fromEntries(versions.map((v, i) => [`hash${i}`, v])) },
  },
});
const release = (code: number, added: number): Release => ({ code, name: `1.0.${code - 3}`, added, notes: "" });
const answer = (body: unknown, status = 200) =>
  get.mockImplementation(async () => new Response(JSON.stringify(body), { status }));

const mount = async () => {
  const hook = await renderHook(() => useNewRelease());
  await act(async () => {});
  return hook.result;
};

// The last attempt lives in the module, so every test runs on its own, later day.
let today = Date.UTC(2027, 0, 1);

beforeEach(() => {
  today += 30 * DAY;
  vi.useFakeTimers({ now: today, toFake: ["Date"] });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  app.applicationId = "blog.omicron.app";
  app.nativeBuildVersion = "3";
  answer(index(version(4, "1.0.1", today - 5 * DAY, "- Security updates\n"), version(3, "1.0.0", today - 9 * DAY)));
  return () => vi.useRealTimers();
});

describe("parseReleases", () => {
  test("lists the app's versions newest first, with their notes", () => {
    expect(parseReleases(index(version(3, "1.0.0", 1), version(4, "1.0.1", 2, "- Security updates\n")))).toEqual([
      { code: 4, name: "1.0.1", added: 2, notes: "- Security updates" },
      { code: 3, name: "1.0.0", added: 1, notes: "" },
    ]);
  });

  test("is empty when the repository doesn't have the app", () => {
    expect(parseReleases({ packages: {} })).toEqual([]);
  });

  test("throws on something that isn't an index", () => {
    expect(() => parseReleases({ hello: "world" })).toThrow("packages");
  });
});

describe("releaseToOffer", () => {
  const now = 100 * DAY;

  test("says nothing when the newest version is installed", () => {
    expect(releaseToOffer([release(4, 0), release(3, 0)], 4, now)).toBeNull();
    expect(releaseToOffer([], 4, now)).toBeNull();
  });

  test("gives F-Droid three days to update by itself", () => {
    expect(releaseToOffer([release(4, now - 3 * DAY + 1)], 3, now)).toBeNull();
    expect(releaseToOffer([release(4, now - 3 * DAY)], 3, now)?.code).toBe(4);
  });

  test("offers the newest version to someone who missed an older one long ago", () => {
    expect(releaseToOffer([release(5, now - DAY), release(4, now - 10 * DAY)], 3, now)?.code).toBe(5);
  });

  test("ignores the age of versions already installed", () => {
    expect(releaseToOffer([release(5, now - DAY), release(4, now - 10 * DAY)], 4, now)).toBeNull();
  });
});

describe("checkForRelease", () => {
  test("asks once a day", async () => {
    await checkForRelease(today);
    await checkForRelease(today + DAY - 1);
    expect(get).toHaveBeenCalledTimes(1);
    await checkForRelease(today + DAY);
    expect(get).toHaveBeenCalledTimes(2);
  });

  test("tells the site nothing about the phone", async () => {
    await checkForRelease(today);
    const [url, init] = get.mock.calls[0];
    expect(url).toBe("https://fdroid.omicron.blog/repo/index-v2.json");
    expect(init?.headers).toEqual({ "user-agent": "Omicron" });
  });

  test("tries again after half an hour when it failed", async () => {
    get.mockRejectedValueOnce(new Error("offline"));
    await checkForRelease(today);
    await checkForRelease(today + 29 * 60_000);
    expect(get).toHaveBeenCalledTimes(1);
    await checkForRelease(today + 30 * 60_000);
    expect(get).toHaveBeenCalledTimes(2);
  });

  test.each([
    ["an error page", { error: "x" }, 500],
    ["something else than an index", { hello: "world" }, 200],
  ])("keeps what it knew after %s", async (_, body, status) => {
    await checkForRelease(today);
    const known = storage.getString("release-check");
    answer(body, status);
    await checkForRelease(today + DAY);
    expect(storage.getString("release-check")).toBe(known);
  });

  test("dev builds and forks don't ask", async () => {
    app.applicationId = "blog.omicron.app.dev";
    await checkForRelease(today);
    expect(get).not.toHaveBeenCalled();
  });
});

describe("useNewRelease", () => {
  test("offers a newer version until it's dismissed, then the next one", async () => {
    const result = await mount();
    expect(result.current.release).toMatchObject({ code: 4, name: "1.0.1", notes: "- Security updates" });

    await act(async () => result.current.dismiss());
    expect(result.current.release).toBeNull();
    expect((await mount()).current.release).toBeNull();

    storage.set("release-check", JSON.stringify({ at: today, releases: [release(5, today - 4 * DAY)] }));
    expect((await mount()).current.release?.code).toBe(5);
  });

  test("goes away once the app is updated", async () => {
    app.nativeBuildVersion = "4";
    expect((await mount()).current.release).toBeNull();
    expect(Application.nativeBuildVersion).toBe("4");
  });

  test("checks again when the app comes back the next day", async () => {
    const listen = vi.spyOn(AppState, "addEventListener").mockReturnValue({ remove: vi.fn<() => void>() });
    await mount();
    vi.setSystemTime(today + DAY);
    await act(async () => listen.mock.calls.at(-1)?.[1]("active"));
    expect(get).toHaveBeenCalledTimes(2);
  });

  test("ignores a saved check it can't read", async () => {
    storage.set("release-check", "{not json");
    get.mockRejectedValue(new Error("offline"));
    expect((await mount()).current.release).toBeNull();
  });
});

describe("openReleaseUpdate", () => {
  test("opens F-Droid's updates", async () => {
    const send = vi.spyOn(Linking, "sendIntent").mockResolvedValue(undefined);
    await openReleaseUpdate();
    expect(send).toHaveBeenCalledWith("org.fdroid.action.MY_APPS");
    expect(WebBrowser.openBrowserAsync).not.toHaveBeenCalled();
  });

  test("opens the repository's page without F-Droid", async () => {
    vi.spyOn(Linking, "sendIntent").mockRejectedValue(new Error("Could not launch Intent"));
    await openReleaseUpdate();
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith("https://fdroid.omicron.blog");
  });
});
