import process from "node:process";
// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Handle } from "@sveltejs/kit/hooks";
import { canonicalOrigin, instanceDomain, isNonCanonicalHost } from "#lib/canonical.js";
import { instanceSnapshot } from "#lib/instance.js";
import { isNoindexPath } from "#lib/noindex.js";

// Page loads asked for on a non-canonical hostname (`www.` when the instance is
// the apex, or vice versa) are sent to the canonical one, so every article has
// exactly one indexable URL. See $lib/canonical for why that matters.
//
// Only navigations are redirected. `/api` is left alone because session cookies
// are scoped to the host that set them: bouncing an in-flight request from an
// already-loaded page to the other hostname would strip its cookie and log the
// reader out mid-action. Those readers are on the canonical host within one
// navigation anyway.
const CANONICAL_METHODS = new Set(["GET", "HEAD"]);

async function canonicalRedirect(event: Parameters<Handle>[0]["event"]): Promise<Response | null> {
  if (!CANONICAL_METHODS.has(event.request.method)) return null;
  if (event.url.pathname.startsWith("/api/")) return null;

  const domain = await instanceDomain(event.fetch);
  if (!isNonCanonicalHost(event.url, domain)) return null;

  const target = `${canonicalOrigin(domain)}${event.url.pathname}${event.url.search}`;
  // 308 rather than 301: permanent (so engines transfer ranking to the canonical
  // URL) without the legacy licence to rewrite the method.
  return new Response(null, { status: 308, headers: { location: target } });
}

// ActivityPub content negotiation on a profile page.
//
// `/@alice` is where the fediverse now points at this instance's authors: the
// actor advertises it as its `url` and WebFinger republishes it as the
// profile-page link (see the backend's federation/actor.ts). A human asking for
// that URL wants the page. A server asking for it — Mastodon resolving a handle
// someone pasted into its search box, an instance following a link out of a post
// — wants the actor document, and gets HTML it cannot parse unless this
// redirects it to where the JSON lives.
//
// Local handles only. `/@user@host` is this instance's cached copy of somebody
// else's actor; the original is theirs to serve, and /users/user@host is not a
// route.
const AP_HANDLE = /^\/@([^/@]+)$/;
const AP_TYPES = new Set(["application/activity+json", "application/ld+json"]);

// The client's most-preferred media type, or null when it expressed no
// preference. Deliberately narrower than the backend's Fedify equivalent, which
// also honours a bare `application/json`: this decides whether to redirect a
// *page* away from a reader, so only an unambiguous request for ActivityPub
// counts. A browser's `text/html,...,*/*;q=0.8` and a bare `*/*` both rank
// something else first and are left alone.
function topMediaType(accept: string | null): string | null {
  if (!accept) return null;
  const ranked = accept
    .split(",")
    .map((part, index) => {
      const [type, ...params] = part
        .trim()
        .split(";")
        .map((p) => p.trim());
      const q = params.map((p) => /^q=([\d.]+)$/i.exec(p)).find((m) => m !== null);
      return { type: type.toLowerCase(), q: q ? Number(q[1]) : 1, index };
    })
    .filter((entry) => entry.type && Number.isFinite(entry.q) && entry.q > 0)
    // Equal weights keep the order the client wrote them in, which is the
    // convention every ActivityPub implementation relies on.
    .toSorted((a, b) => b.q - a.q || a.index - b.index);
  return ranked[0]?.type ?? null;
}

async function activityPubRedirect(event: Parameters<Handle>[0]["event"]): Promise<Response | null> {
  if (!CANONICAL_METHODS.has(event.request.method)) return null;
  const handle = AP_HANDLE.exec(event.url.pathname);
  if (!handle) return null;
  if (!AP_TYPES.has(topMediaType(event.request.headers.get("accept")) ?? "")) return null;
  // Only when the backend is actually federating. With federation off there is
  // no actor to redirect to and /users/<name> is a 404, so the page — which at
  // least says who the author is — is the better answer.
  if (!(await instanceSnapshot(event.fetch)).federationEnabled) return null;

  // 302: the page is what lives here, and this is a per-request answer to one
  // client's Accept header, never a permanent move.
  return new Response(null, { status: 302, headers: { location: `/users/${handle[1]}` } });
}

// `<html lang>` for this response. app.html carries a `%omicron.lang%`
// placeholder; a page that knows the language of its main content parks the
// subtag on `locals` during load, and this substitutes it on the way out.
//
// Getting it right matters more here than on a single-language site: a post is
// tagged with the language its author wrote it in and federates that way, but
// every page was served as `lang="en"` regardless. A search engine takes the
// declaration over its own guess, so a Turkish post was being offered to
// English searchers and withheld from Turkish ones — the language field was
// collected, stored and federated, then discarded at the last step.
//
// The value reaches us from a federated post, i.e. from another instance, and
// is about to be interpolated into an HTML attribute. Anything that is not
// plainly a BCP-47 tag is dropped rather than escaped: the shape is narrow
// enough to state exactly, so there is no reason to accept anything else.
const BCP47 = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const DEFAULT_LANG = "en";
// Global, so every occurrence goes. A string pattern would replace only the
// first one, which is silent and wrong the moment the token appears twice —
// the page then ships a literal `%omicron.lang%` as its language.
const LANG_PLACEHOLDER = /%omicron\.lang%/g;

function pageLang(locals: App.Locals): string {
  const tag = locals.lang?.trim();
  return tag && BCP47.test(tag) ? tag : DEFAULT_LANG;
}

// Fonts are found only after the stylesheet is parsed, so a page could paint in
// the fallback and swap a moment later. Preloading the subsets every page uses
// (Latin + Latin Extended, which covers Azerbaijani) gets them in before paint;
// the other scripts and italics stay lazy so no page pays for unused files.
const UI_FONTS = /\/inter-latin(-ext)?-wght-normal\.woff2$/;
const POST_FONTS = /\/source-serif-4-latin(-ext)?-wght-normal\.woff2$/;
const POST_ROUTE = "/[handle]/[slug]";

export function preloadFile(
  input: { type: "css" | "js" | "asset"; path: string } | { type: "font"; path: string; filename: string },
  routeId: string | null,
): boolean {
  if (input.type !== "font") return input.type === "js" || input.type === "css";
  return UI_FONTS.test(input.filename) || (routeId === POST_ROUTE && POST_FONTS.test(input.filename));
}

// Security response headers applied to every response (pages, API proxy, and
// proxied media alike). The Content-Security-Policy itself is configured in
// vite.config.ts (`kit.csp`) so SvelteKit can nonce its own inline scripts;
// the headers below are the ones it doesn't manage.
export const handle: Handle = async ({ event, resolve }) => {
  const redirectResponse = (await canonicalRedirect(event)) ?? (await activityPubRedirect(event));
  const response =
    redirectResponse ??
    // Load runs inside resolve(), so `locals.lang` is already set by the time
    // the rendered chunks come back through the transform.
    (await resolve(event, {
      transformPageChunk: ({ html }) => html.replace(LANG_PLACEHOLDER, pageLang(event.locals)),
      preload: (input) => preloadFile(input, event.route.id),
    }));

  const proto = event.request.headers.get("x-forwarded-proto") ?? event.url.protocol.replace(":", "");
  let policy = response.headers.get("content-security-policy");
  if (policy) {
    // Tiptap injects styles after hydration, even when SSR had no inline CSS.
    const nonce = /(?:^|;)\s*script-src\s+[^;]*?('nonce-[A-Za-z\d+/_=-]+')/.exec(policy)?.[1];
    if (nonce) {
      policy = policy.replace(/((?:^|;)\s*style-src\s+)([^;]*)/, (_match, prefix: string, sources: string) =>
        sources.includes(nonce) || sources.includes("'unsafe-inline'")
          ? `${prefix}${sources}`
          : `${prefix}${sources} ${nonce}`,
      );
    }
    if (proto === "https") policy += "; upgrade-insecure-requests";
    response.headers.set("content-security-policy", policy);
  }
  response.headers.delete("x-sveltekit-page");

  // State the encoding in the header, not only in the document.
  //
  // SvelteKit sends a bare `text/html`, which leaves `<meta charset>` as the
  // only declaration — and that is a declaration a *parser* honours, several
  // kilobytes into the document. A link-preview fetcher reading only the head,
  // or anything that trusts the header over the markup, is left guessing, and
  // its guess is Latin-1. On an instance writing Azerbaijani, Turkish or Greek
  // that turns a title into mojibake in the share card while the page itself
  // renders perfectly. Set once, here, where every HTML response passes.
  const contentType = response.headers.get("content-type");
  if (contentType?.startsWith("text/html") && !contentType.includes("charset")) {
    response.headers.set("Content-Type", `${contentType}; charset=utf-8`);
  }

  // Never MIME-sniff a response into a more dangerous type. Belt-and-suspenders
  // for /api/uploads (which is proxied through here, so the backend's own header
  // would otherwise be dropped by the proxy's header allowlist).
  response.headers.set("X-Content-Type-Options", "nosniff");
  // Clickjacking: this app is never meant to be framed. `frame-ancestors 'none'`
  // in the CSP covers modern browsers; X-Frame-Options covers older ones.
  response.headers.set("X-Frame-Options", "DENY");
  // Don't leak full URLs (which can carry handles/slugs) to third-party origins.
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  const oauthConsent = event.url.pathname === "/oauth/authorize";
  if (oauthConsent || (event.url.pathname === "/login" && event.url.searchParams.has("returnTo"))) {
    // Never to another site. The consent form posts to itself, and with no-referrer a browser sends that as
    // `Origin: null`, which fails the same-origin checks that protect the decision.
    response.headers.set("Referrer-Policy", oauthConsent ? "same-origin" : "no-referrer");
    response.headers.set("Cache-Control", "no-store");
  }
  // Switch off the powerful browser APIs a blogging platform never uses, so an
  // XSS hole can't reach for them. The value must stay identical to the
  // Permissions-Policy in the root Caddyfile: in prod Caddy applies its own copy
  // as a deferred set (replacing this one, no duplicate), while direct-to-app
  // dev traffic carries this one.
  response.headers.set(
    "Permissions-Policy",
    "accelerometer=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), publickey-credentials-get=(self), screen-wake-lock=(), usb=(), xr-spatial-tracking=()",
  );
  // Isolate our browsing context from cross-origin openers.
  response.headers.set("Cross-Origin-Opener-Policy", "same-origin");
  // On every private response, the login redirect included, so a crawler is told without rendering the page.
  if (isNoindexPath(event.url.pathname)) response.headers.set("X-Robots-Tag", "noindex, nofollow");

  // HSTS only when the request actually arrived over HTTPS (Caddy terminates TLS
  // and forwards x-forwarded-proto). Sent over plain HTTP it would be ignored by
  // browsers anyway, but gating keeps localhost dev clean.
  if (proto === "https") {
    const preload = process.env.HSTS_PRELOAD === "true" ? "; preload" : "";
    response.headers.set("Strict-Transport-Security", `max-age=63072000; includeSubDomains${preload}`);
  }

  return response;
};
