import * as Application from "expo-application";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import { AppState, Linking, Platform } from "react-native";
import { useMMKVNumber, useMMKVString } from "react-native-mmkv";
import * as z from "zod/mini";
import { storage } from "@/lib/storage";
import { appFetch } from "@/lib/user-agent";
import { isCheckDue } from "./ota";

// New app versions come from our own F-Droid repository (fdroid/), so its public index says what the newest is.
const SITE = "https://fdroid.omicron.blog";
// Dev builds and forks have their own id and never hear about our releases.
const APP_ID = "blog.omicron.app";
const DAY_MS = 24 * 60 * 60 * 1000;
/** F-Droid updates most people silently within a day or two; the card is for those it didn't reach. */
const GRACE_MS = 3 * DAY_MS;

const CHECK_KEY = "release-check";
const DISMISSED_KEY = "release-dismissed";

const indexSchema = z.object({
  packages: z.record(
    z.string(),
    z.object({
      versions: z.record(
        z.string(),
        z.object({
          added: z.number(),
          manifest: z.object({ versionName: z.string(), versionCode: z.number() }),
          whatsNew: z.optional(z.record(z.string(), z.string())),
        }),
      ),
    }),
  ),
});

const releaseSchema = z.object({ code: z.number(), name: z.string(), added: z.number(), notes: z.string() });
const checkSchema = z.object({ at: z.number(), releases: z.array(releaseSchema) });

export type Release = z.infer<typeof releaseSchema>;

/** The app's versions in an F-Droid index, newest first. */
export function parseReleases(index: unknown): Release[] {
  const versions = Object.values(indexSchema.parse(index).packages[APP_ID]?.versions ?? {});
  return versions
    .map(({ added, manifest, whatsNew }) => ({
      code: manifest.versionCode,
      name: manifest.versionName,
      added,
      notes: whatsNew?.["en-US"]?.trim() ?? "",
    }))
    .sort((a, b) => b.code - a.code);
}

/** The newest version, once this device has been behind for the grace period, whichever version it missed first. */
export function releaseToOffer(releases: Release[], installed: number, now: number): Release | null {
  const missed = releases.filter((release) => release.code > installed);
  return missed.some((release) => now - release.added >= GRACE_MS) ? missed[0] : null;
}

function parseCheck(raw: string | undefined) {
  if (!raw) return null;
  try {
    return checkSchema.parse(JSON.parse(raw));
  } catch {
    return null;
  }
}

const checksReleases = () => Platform.OS === "android" && Application.applicationId === APP_ID;

// In memory only: offline, coming back to the app tries again without waiting for tomorrow.
let lastAttempt: Date | undefined;

export async function checkForRelease(now = Date.now()) {
  const check = parseCheck(storage.getString(CHECK_KEY));
  if (!checksReleases() || !isCheckDue(lastAttempt, now) || (check && now - check.at < DAY_MS)) return;
  lastAttempt = new Date(now);
  try {
    // The default User-Agent names the phone's model, which this site has no use for.
    const res = await appFetch(`${SITE}/repo/index-v2.json`, { headers: { "user-agent": "Omicron" } });
    if (!res.ok) return;
    storage.set(CHECK_KEY, JSON.stringify({ at: now, releases: parseReleases(await res.json()) }));
  } catch (error) {
    console.warn("[release] Version check failed:", error);
  }
}

/** F-Droid's own list of updates, or without F-Droid the page that explains how to get it. */
export async function openReleaseUpdate() {
  try {
    await Linking.sendIntent("org.fdroid.action.MY_APPS");
  } catch {
    await WebBrowser.openBrowserAsync(SITE);
  }
}

/** A newer app version to tell this person about, or null. Dismissing it lasts until the next version. */
export function useNewRelease() {
  const [raw] = useMMKVString(CHECK_KEY, storage);
  const [dismissed, setDismissed] = useMMKVNumber(DISMISSED_KEY, storage);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    void checkForRelease();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      setNow(Date.now());
      void checkForRelease();
    });
    return () => subscription.remove();
  }, []);

  const release = checksReleases()
    ? releaseToOffer(parseCheck(raw)?.releases ?? [], Number(Application.nativeBuildVersion), now)
    : null;
  return {
    release: release && release.code > (dismissed ?? 0) ? release : null,
    dismiss: () => {
      if (release) setDismissed(release.code);
    },
  };
}
