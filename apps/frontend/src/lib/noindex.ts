// SPDX-License-Identifier: AGPL-3.0-or-later

// Private, write-side and auth routes: never indexed, even on a public instance.
// The layout's robots <meta> and the hook's X-Robots-Tag header both read this, so
// a crawler gets the instruction on the HTML and on the redirect an anonymous one
// receives. Kept in step with DISALLOW in routes/robots.txt, which only stops
// crawling, not indexing.
export const NOINDEX_PREFIXES = [
  "/compose",
  "/drafts",
  // Deliberately the full segment, not "/posts": that would take every article out of the index.
  "/posts/manage",
  "/dashboard",
  "/settings",
  "/admin",
  "/search",
  "/notifications",
  "/follow-requests",
  "/login",
  "/register",
  "/setup",
  "/verify-email",
  "/reset-password",
  "/forgot-password",
  "/undo-email-change",
  "/oauth",
];

/** True for a path at or below one of the prefixes (`/admin`, `/admin/x`, not `/administrator`). */
export function isNoindexPath(pathname: string): boolean {
  return NOINDEX_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
