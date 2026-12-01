// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "vitest";
import { isNoindexPath } from "../../src/lib/noindex";

test.for(["/admin", "/admin/users", "/compose", "/settings/account", "/posts/manage", "/login", "/oauth/authorize"])(
  "%s is private",
  (path) => {
    expect(isNoindexPath(path)).toBe(true);
  },
);

test.for(["/", "/@ada", "/@ada/a-post", "/posts/123", "/tags/zig", "/lists/abc", "/administrator", "/composer"])(
  "%s stays indexable",
  (path) => {
    expect(isNoindexPath(path)).toBe(false);
  },
);
