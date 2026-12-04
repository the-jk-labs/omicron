import { readFileSync } from "node:fs";
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, test } from "vitest";
import { routeThroughAnubis } from "@/lib/caddyfile.ts";

// The toggle is one substring replacement in the operator's own Caddyfile, and
// every way it can go wrong is silent: Caddy accepts the result either way, the
// admin page reports success either way, and the only difference is whether the
// shield is actually in the request path. So the shipped Caddyfile is checked
// here, as a file, rather than the logic being checked against a fixture that
// cannot drift with it.

const CADDYFILE = readFileSync(new URL("../../../../Caddyfile", import.meta.url), "utf8");

test("Caddy's admin API is a socket shared only with the backend", () => {
  expect(CADDYFILE).toContain("admin unix//run/caddy-admin/admin.sock|0222");
  expect(CADDYFILE).not.toMatch(/admin\s+:2019/);
  const compose = readFileSync(new URL("../../../../docker-compose.yml", import.meta.url), "utf8");
  expect(compose.match(/- caddy_admin:\/run\/caddy-admin(?::ro)?/g)).toHaveLength(2);
});

test("internet-facing app images run unprivileged and isolate secrets per service", () => {
  const backendDockerfile = readFileSync(new URL("../../Dockerfile", import.meta.url), "utf8");
  const frontendDockerfile = readFileSync(new URL("../../../frontend/Dockerfile", import.meta.url), "utf8");
  const compose = readFileSync(new URL("../../../../docker-compose.yml", import.meta.url), "utf8");

  expect(backendDockerfile).toMatch(/^USER deno$/m);
  expect(backendDockerfile).toContain("chown deno:deno /data/uploads /data/state");
  expect(frontendDockerfile).toMatch(/^USER node$/m);

  expect(compose).toContain("chown 1000:1000 /secrets/anubis_ed25519_key");
  expect(compose).toContain("chown 1993:1993 /secrets/db_password /secrets/session_secret");
  expect(compose).toContain("chown 0:0 /secrets/backup_password");
  expect(compose).toContain(
    "find /data/uploads /data/state \\( ! -user 1993 -o ! -group 1993 \\) -exec chown -h 1993:1993 {} +",
  );
});

test("the public edge blocks Caddy's TLS approval endpoint", () => {
  expect(CADDYFILE).toContain("@internal path /api/instance/tls-check /api/instance/tls-check/*");
  // A standalone respond sorts after handle, so the catch-all proxy wins first.
  expect(CADDYFILE).toContain("handle @internal {\n\t\trespond 404\n\t}");
});

test("security.txt bypasses both Fedify and the bot challenge", () => {
  expect(CADDYFILE).toContain("handle /.well-known/security.txt {\n\t\treverse_proxy http://frontend:3000");
  expect(CADDYFILE.indexOf("handle /.well-known/security.txt")).toBeLessThan(CADDYFILE.indexOf("handle @federation"));
});

test("all client API methods and OAuth transports bypass the bot challenge", () => {
  const routed = routeThroughAnubis(CADDYFILE);
  expect(routed).toContain("@client_api path /api /api/* /oauth/token /oauth/revoke /healthz /version");
  expect(routed).toContain(
    "handle @client_api {\n\t\treverse_proxy backend:8000 {\n\t\t\theader_up X-Forwarded-For {client_ip}\n\t\t}\n\t}",
  );
  expect(routed.indexOf("handle @client_api")).toBeLessThan(routed.indexOf("reverse_proxy anubis:8080"));
});

test("the shipped Caddyfile is routed through Anubis, upstream and nothing else", () => {
  const routed = routeThroughAnubis(CADDYFILE);
  expect(routed).toContain("reverse_proxy anubis:8080");
  expect(
    routed.includes("reverse_proxy frontend:3000"),
    "the app upstream survived the swap — the shield would not be in the path",
  ).toBe(false);
});

describe("an ambiguous Caddyfile is refused, not guessed at", () => {
  test("a second mention, as in a comment above the directive", () => {
    // This is the trap: `String.replace` would rewrite the comment and leave the
    // directive alone, and nothing downstream could tell.
    expect(() => routeThroughAnubis("# see reverse_proxy frontend:3000\n\treverse_proxy frontend:3000\n")).toThrow(
      /exactly once/,
    );
  });

  test("no upstream to swap at all", () => {
    expect(() => routeThroughAnubis("handle {\n\trespond 200\n}\n")).toThrow(/exactly once/);
  });
});

// The challenge screen's stylesheet is three files agreeing with each other:
// the Caddyfile answers Anubis's own stylesheet URL out of /srv, the compose
// file mounts anubis-theme.css there, and the file exists to be served. Break
// any one of those links — a rename, a moved mount — and nothing errors: Caddy
// 404s the path, Anubis serves its own CSS, and the first page a visitor sees
// quietly goes back to looking like someone else's site. Nobody would notice
// until they looked.
test("the challenge screen's stylesheet is wired end to end", () => {
  expect(CADDYFILE).toContain("@anubis_theme path /.within.website/x/xess/xess.min.css");
  expect(CADDYFILE).toContain("root * /srv");
  expect(CADDYFILE).toContain("rewrite * /anubis-theme.css");

  const compose = readFileSync(new URL("../../../../docker-compose.yml", import.meta.url), "utf8");
  expect(compose).toContain("image: ghcr.io/techarohq/anubis:v1.28.2");
  expect(compose).toContain("./anubis-theme.css:/srv/anubis-theme.css:ro");

  const css = readFileSync(new URL("../../../../anubis-theme.css", import.meta.url), "utf8");
  expect(css.length, "anubis-theme.css is shipped but empty").toBeGreaterThan(0);
  expect(css).toContain("Upgrade note (written against Anubis v1.28.2)");
});
