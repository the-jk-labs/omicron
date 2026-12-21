import { createHmac } from "node:crypto";
import { APIError } from "better-auth/api";
// SPDX-License-Identifier: AGPL-3.0-or-later
import { beforeEach, describe, expect, it, vi } from "vitest";

// Exercise the real Better Auth endpoint with disposable in-memory storage.
const {
  store,
  addMail,
  settings,
  hashCosts,
  notifyPasskeyChanged,
  notifyEmailChangeCode,
  notifyEmailChangedBySelf,
  createUndoLink,
} = vi.hoisted(() => ({
  notifyEmailChangeCode: vi.fn<(to: string, code: string) => Promise<void>>(),
  notifyEmailChangedBySelf: vi.fn<(...args: string[]) => Promise<void>>(),
  createUndoLink: vi.fn<(...args: string[]) => Promise<string>>(),
  notifyPasskeyChanged: vi.fn<(change: string, userId: string, name: unknown) => Promise<void>>(),
  store: { user: [], account: [], session: [], verification: [], passkey: [], jwks: [], twoFactor: [] } as Record<
    string,
    Record<string, unknown>[]
  >,
  addMail: vi.fn<(name: string, payload: unknown) => void>(),
  settings: {} as Record<string, unknown>,
  hashCosts: [] as (number | string | undefined)[],
}));

// Real bcrypt at its lowest cost: the production one takes ~250 ms per sign-up and sign-in here.
vi.mock(import("bcryptjs"), async (importOriginal) => {
  const { default: bcrypt } = await importOriginal();
  const hash = (password: string, cost?: number | string) => {
    hashCosts.push(cost);
    return bcrypt.hash(password, 4);
  };
  return { default: { ...bcrypt, hash } };
});

vi.mock("@/db/client.ts", () => ({ db: {} }));
vi.mock("better-auth/adapters/drizzle", async () => {
  const { memoryAdapter } = await import("better-auth/adapters/memory");
  return { drizzleAdapter: () => memoryAdapter(store) };
});
vi.mock("@/db/repositories/users.ts", () => ({
  findByEmail: (email: string) => Promise.resolve(store.user.find((user) => user.email === email)),
  findById: (id: string) => Promise.resolve(store.user.find((user) => user.id === id)),
  countUsers: () => Promise.resolve(store.user.length),
}));
vi.mock("@/queue/queue.ts", () => ({ queue: { add: addMail } }));
vi.mock("@/db/repositories/instanceSettings.ts", () => ({
  get: (key: string) => Promise.resolve(settings[key]),
  set: (key: string, value: unknown) => Promise.resolve(void (settings[key] = value)),
}));
vi.mock("@/services/accountNotices.ts", () => ({
  notifyPasswordChanged: vi.fn<() => Promise<void>>(),
  notifySelfDeleted: vi.fn<() => Promise<void>>(),
  notifyPasskeyChanged,
  notifyEmailChangeCode,
  notifyEmailChangedBySelf,
}));
vi.mock("@/services/emailChange.ts", () => ({ createUndoLink }));
vi.mock("@/db/repositories/passkeys.ts", () => ({
  findById: (id: string) => Promise.resolve(store.passkey.find((row) => row.id === id)),
}));

function existingUser(emailVerified: boolean) {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    email: "taken@example.com",
    username: "existing_user",
    displayName: "Existing user",
    emailVerified,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

async function signUp(email: string) {
  const { auth } = await import("@/auth/auth.ts");
  return auth.handler(
    new Request("http://localhost:3000/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
      body: JSON.stringify({ email, password: "Unique-test-password-123!", name: "New user", username: "new_user" }),
    }),
  );
}

it("authentication uses the shared atomic rate-limit store", async () => {
  const { auth } = await import("@/auth/auth.ts");
  expect(auth.options.rateLimit?.customStorage?.consume).toBeTypeOf("function");
});

describe.each([true, false])("registration (email verification required: %s)", (verificationRequired) => {
  beforeEach(() => {
    vi.resetModules();
    for (const rows of Object.values(store)) rows.length = 0;
    addMail.mockClear();
    for (const key of Object.keys(settings)) delete settings[key];
    // auth.ts reads config when it is imported, and every test imports it fresh.
    vi.stubEnv("APP_DOMAIN", "localhost:3000");
    vi.stubEnv("HIBP_CHECK_ENABLED", "false");
    vi.stubEnv("EMAIL_VERIFICATION_REQUIRED", String(verificationRequired));
  });

  it.each([true, false])(
    "rejects an existing email (verified: %s) without changing the account or sending mail",
    async (verified) => {
      const user = existingUser(verified);
      const account = {
        id: "existing-account",
        userId: user.id,
        providerId: "credential",
        password: "original-password-hash",
      };
      store.user.push(user);
      store.account.push(account);
      const before = structuredClone(store);

      const response = await signUp("TAKEN@example.com");

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({
        code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
        message: "This email is already registered. Sign in or reset your password.",
      });
      expect(store).toEqual(before);
      expect(addMail).not.toHaveBeenCalled();
    },
  );

  it("creates a new account and queues its verification email", async () => {
    store.user.push(existingUser(true));

    const response = await signUp("NEW@example.com");
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(store.user).toHaveLength(2);
    expect(result.user.email).toBe("new@example.com");
    expect(result.token === null).toBe(verificationRequired);
    expect(store.session).toHaveLength(verificationRequired ? 0 : 1);
    expect(addMail).toHaveBeenCalledExactlyOnceWith("send_email_verification", {
      to: "new@example.com",
      url: expect.stringContaining("http://localhost:3000/verify-email?token="),
    });
  });

  it("hashes the password with bcrypt at cost 12", async () => {
    hashCosts.length = 0;
    await signUp("NEW@example.com");
    expect(hashCosts).toEqual([12]);
    expect(store.account[0]?.password).toMatch(/^\$2b\$/);
  });

  it("the verification link uses the domain set in the setup wizard", async () => {
    settings["instance.appDomain"] = "blog.example.com";
    await signUp("NEW@example.com");
    expect(addMail).toHaveBeenCalledWith("send_email_verification", {
      to: "new@example.com",
      url: expect.stringMatching(/^https:\/\/blog\.example\.com\/verify-email\?token=/),
    });
  });
});

describe("password reset", () => {
  beforeEach(() => {
    vi.resetModules();
    for (const rows of Object.values(store)) rows.length = 0;
    for (const key of Object.keys(settings)) delete settings[key];
    addMail.mockClear();
    vi.stubEnv("APP_DOMAIN", "localhost:3000");
    vi.stubEnv("HIBP_CHECK_ENABLED", "false");
  });

  // Better Auth builds the link on its boot-time baseURL; the wizard's domain must win.
  it("the reset link uses the domain set in the setup wizard", async () => {
    store.user.push(existingUser(true));
    settings["instance.appDomain"] = "blog.example.com";
    const { auth } = await import("@/auth/auth.ts");
    const res = await auth.handler(
      new Request("http://localhost:3000/api/auth/request-password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "taken@example.com", redirectTo: "/reset-password" }),
      }),
    );
    expect(res.status).toBe(200);
    expect(addMail).toHaveBeenCalledWith("send_password_reset", {
      to: "taken@example.com",
      url: expect.stringMatching(/^https:\/\/blog\.example\.com\/api\/auth\/reset-password\//),
    });
  });
});

describe("JWT API authentication", () => {
  const cookies = new Map<string, string>();

  async function call(path: string, init: { method?: string; body?: unknown } = {}) {
    const { auth } = await import("@/auth/auth.ts");
    const res = await auth.handler(
      new Request(`http://localhost:3000/api/auth${path}`, {
        method: init.method ?? "GET",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
          Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; "),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      }),
    );
    for (const header of res.headers.getSetCookie()) {
      const [pair] = header.split(";");
      const at = pair.indexOf("=");
      cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return res;
  }

  async function signedIn() {
    const res = await call("/sign-up/email", {
      method: "POST",
      body: { email: "ada@example.com", password: "Unique-test-password-123!", name: "Ada", username: "ada" },
    });
    expect(res.status).toBe(200);
    return (await res.json()).user.id as string;
  }

  beforeEach(() => {
    vi.resetModules();
    for (const rows of Object.values(store)) rows.length = 0;
    for (const key of Object.keys(settings)) delete settings[key];
    cookies.clear();
    vi.stubEnv("APP_DOMAIN", "localhost:3000");
    vi.stubEnv("HIBP_CHECK_ENABLED", "false");
    vi.stubEnv("EMAIL_VERIFICATION_REQUIRED", "false");
  });

  it("publishes a JWKS and mints a minimal signed token for the current session", async () => {
    const userId = await signedIn();

    const jwks = await (await call("/jwks")).json();
    expect(jwks.keys).toEqual([
      expect.objectContaining({
        alg: "EdDSA",
        crv: "Ed25519",
        kid: expect.any(String),
        kty: "OKP",
        x: expect.any(String),
      }),
    ]);

    const { token } = await (await call("/token")).json();
    const { auth } = await import("@/auth/auth.ts");
    const { payload } = await auth.api.verifyJWT({ body: { token } });
    expect(payload).toMatchObject({ aud: "http://localhost:3000", iss: "http://localhost:3000", sub: userId });
    expect(payload).not.toHaveProperty("email");
    expect(payload).not.toHaveProperty("actorKeyPair");
  });

  it("holds JWT endpoints until a pending session-secret rotation restarts", async () => {
    settings["auth.jwtKeySecretFingerprint"] = "pending";

    expect((await call("/jwks")).status).toBe(500);
    expect((await call("/token")).status).toBe(500);
    expect(store.jwks).toEqual([]);
  });
});

describe("passkeys", () => {
  const cookies = new Map<string, string>();

  async function call(path: string, init: { method?: string; body?: unknown } = {}) {
    const { auth } = await import("@/auth/auth.ts");
    const res = await auth.handler(
      new Request(`http://localhost:3000/api/auth${path}`, {
        method: init.method ?? "GET",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
          Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; "),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      }),
    );
    for (const header of res.headers.getSetCookie()) {
      const [pair] = header.split(";");
      const at = pair.indexOf("=");
      cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return res;
  }

  async function signedIn(username: string) {
    cookies.clear();
    const res = await call("/sign-up/email", {
      method: "POST",
      body: { email: `${username}@example.com`, password: "Unique-test-password-123!", name: username, username },
    });
    expect(res.status).toBe(200);
    return (await res.json()).user.id as string;
  }

  function storedPasskey(userId: string, name: string) {
    const row = {
      id: crypto.randomUUID(),
      name,
      userId,
      publicKey: "pk",
      credentialID: crypto.randomUUID(),
      counter: 0,
      deviceType: "multiDevice",
      backedUp: true,
      transports: "internal",
      createdAt: new Date(),
    };
    store.passkey.push(row);
    return row;
  }

  beforeEach(() => {
    vi.resetModules();
    for (const rows of Object.values(store)) rows.length = 0;
    for (const key of Object.keys(settings)) delete settings[key];
    cookies.clear();
    vi.stubEnv("APP_DOMAIN", "localhost:3000");
    vi.stubEnv("HIBP_CHECK_ENABLED", "false");
    vi.stubEnv("EMAIL_VERIFICATION_REQUIRED", "false");
  });

  it("registering a passkey needs a session", async () => {
    expect((await call("/passkey/generate-register-options")).status).toBe(401);
  });

  // Adding a sign-in method is refused on an old session, before any browser prompt.
  it("registering a passkey needs a session started within the last day", async () => {
    await signedIn("ada");
    store.session[0].createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000);
    for (const name of cookies.keys()) if (name.includes("session_data")) cookies.delete(name);
    const res = await call("/passkey/generate-register-options");
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("SESSION_NOT_FRESH");
  });

  it("binds new passkeys to the boot domain when the wizard set none", async () => {
    await signedIn("ada");
    const options = await (await call("/passkey/generate-register-options")).json();
    expect(options.rp).toEqual({ id: "localhost", name: "Omicron" });
    // The username is the one login identifier everywhere; it never changes.
    expect(options.user.name).toBe("ada");
  });

  // Better Auth would otherwise use its boot-time baseURL (APP_DOMAIN) as the RP ID.
  it("binds passkeys to the domain and name set in the setup wizard", async () => {
    settings["instance.appDomain"] = "blog.example.com:8443";
    settings["instance.appName"] = "Ada's blog";
    await signedIn("ada");

    const register = await (await call("/passkey/generate-register-options")).json();
    expect(register.rp).toEqual({ id: "blog.example.com", name: "Ada's blog" });

    cookies.clear();
    const signIn = await (await call("/passkey/generate-authenticate-options")).json();
    expect(signIn.rpId).toBe("blog.example.com");
  });

  it("lists, renames and deletes only the signed-in user's passkeys", async () => {
    const other = storedPasskey("someone-else", "Their key");
    const ada = await signedIn("ada");
    const mine = storedPasskey(ada, "Laptop");

    const listed = await (await call("/passkey/list-user-passkeys")).json();
    expect(listed.map((p: { id: string }) => p.id)).toEqual([mine.id]);

    const renamed = await call("/passkey/update-passkey", {
      method: "POST",
      body: { id: mine.id, name: "Work laptop" },
    });
    expect(renamed.status).toBe(200);
    expect(mine.name).toBe("Work laptop");

    expect(
      (await call("/passkey/update-passkey", { method: "POST", body: { id: other.id, name: "Mine now" } })).ok,
    ).toBe(false);
    expect((await call("/passkey/delete-passkey", { method: "POST", body: { id: other.id } })).ok).toBe(false);
    expect(other.name).toBe("Their key");

    expect((await call("/passkey/delete-passkey", { method: "POST", body: { id: mine.id } })).status).toBe(200);
    expect(store.passkey).toEqual([other]);
  });

  it("tells the owner when one of their passkeys is removed, and only then", async () => {
    const other = storedPasskey("someone-else", "Their key");
    const ada = await signedIn("ada");
    const mine = storedPasskey(ada, "Laptop");

    await call("/passkey/update-passkey", { method: "POST", body: { id: mine.id, name: "Work laptop" } });
    await call("/passkey/delete-passkey", { method: "POST", body: { id: other.id } });
    await call("/passkey/delete-passkey", { method: "POST", body: { id: "no-such-passkey" } });
    expect(notifyPasskeyChanged).not.toHaveBeenCalled();

    await call("/passkey/delete-passkey", { method: "POST", body: { id: mine.id } });
    expect(notifyPasskeyChanged).toHaveBeenCalledExactlyOnceWith("removed", ada, "Work laptop");
  });

  // A real registration needs a WebAuthn ceremony, so the hook gets the plugin's results directly.
  it("tells the owner when a passkey is added, but not when registration failed", async () => {
    const { auth } = await import("@/auth/auth.ts");
    const after = (returned: unknown) =>
      auth.options.hooks.after({ path: "/passkey/verify-registration", context: { returned } } as never);

    await after(new APIError("BAD_REQUEST", { message: "Failed to verify registration" }));
    expect(notifyPasskeyChanged).not.toHaveBeenCalled();

    await after({ id: "p1", userId: "u1", name: "1Password" });
    expect(notifyPasskeyChanged).toHaveBeenCalledExactlyOnceWith("added", "u1", "1Password");
  });

  it("refuses a passkey name over 60 characters", async () => {
    const mine = storedPasskey(await signedIn("ada"), "Laptop");
    const res = await call("/passkey/update-passkey", { method: "POST", body: { id: mine.id, name: "x".repeat(61) } });
    expect(res.status).toBe(400);
    expect(mine.name).toBe("Laptop");
  });
});

describe("changing the login email", () => {
  const cookies = new Map<string, string>();

  async function call(path: string, body?: unknown) {
    const { auth } = await import("@/auth/auth.ts");
    const res = await auth.handler(
      new Request(`http://localhost:3000/api/auth${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
          Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; "),
        },
        body: JSON.stringify(body ?? {}),
      }),
    );
    for (const header of res.headers.getSetCookie()) {
      const [pair] = header.split(";");
      const at = pair.indexOf("=");
      cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return res;
  }

  async function signedIn() {
    const res = await call("/sign-up/email", {
      email: "ada@example.com",
      password: "Unique-test-password-123!",
      name: "Ada",
      username: "ada",
    });
    expect(res.status).toBe(200);
    return (await res.json()).user.id as string;
  }

  // Sessions older than the 15 minutes since the dialog's password re-check.
  function ageSession(minutes: number) {
    store.session[0].createdAt = new Date(Date.now() - minutes * 60 * 1000);
    for (const name of cookies.keys()) if (name.includes("session_data")) cookies.delete(name);
  }

  beforeEach(() => {
    vi.resetModules();
    for (const rows of Object.values(store)) rows.length = 0;
    for (const key of Object.keys(settings)) delete settings[key];
    cookies.clear();
    vi.stubEnv("APP_DOMAIN", "localhost:3000");
    vi.stubEnv("HIBP_CHECK_ENABLED", "false");
    vi.stubEnv("EMAIL_VERIFICATION_REQUIRED", "false");
    createUndoLink.mockResolvedValue("https://blog.example/undo-email-change?token=t");
  });

  it("changes it with a code sent to the new address, then tells the old one", async () => {
    const ada = await signedIn();

    expect((await call("/email-otp/request-email-change", { newEmail: "New@Example.com" })).status).toBe(200);
    expect(notifyEmailChangeCode).toHaveBeenCalledExactlyOnceWith("new@example.com", expect.stringMatching(/^\d{6}$/));
    expect(store.user[0].email).toBe("ada@example.com");

    const code = notifyEmailChangeCode.mock.calls[0][1];
    expect((await call("/email-otp/change-email", { newEmail: "new@example.com", otp: code })).status).toBe(200);
    expect(store.user[0]).toMatchObject({ email: "new@example.com", emailVerified: true });
    expect(createUndoLink).toHaveBeenCalledWith(ada, "ada@example.com", "new@example.com");
    expect(notifyEmailChangedBySelf).toHaveBeenCalledWith(
      "ada@example.com",
      "ada",
      "new@example.com",
      "https://blog.example/undo-email-change?token=t",
    );
  });

  it("a wrong code changes nothing and tells no one", async () => {
    await signedIn();
    await call("/email-otp/request-email-change", { newEmail: "new@example.com" });
    const code = notifyEmailChangeCode.mock.calls[0][1];
    const wrong = code === "000000" ? "111111" : "000000";
    expect((await call("/email-otp/change-email", { newEmail: "new@example.com", otp: wrong })).ok).toBe(false);
    expect(store.user[0].email).toBe("ada@example.com");
    expect(notifyEmailChangedBySelf).not.toHaveBeenCalled();
  });

  it.each(["/email-otp/request-email-change", "/email-otp/change-email"])(
    "%s refuses a session older than the password re-check",
    async (path) => {
      await signedIn();
      ageSession(16);
      const res = await call(path, { newEmail: "new@example.com", otp: "123456" });
      expect(res.status).toBe(403);
      expect((await res.json()).code).toBe("PASSWORD_REQUIRED");
      expect(notifyEmailChangeCode).not.toHaveBeenCalled();
      expect(store.user[0].email).toBe("ada@example.com");
    },
  );

  it("refuses an address another account already uses, without sending a code", async () => {
    await signedIn();
    store.user.push({ ...store.user[0], id: "other", email: "taken@example.com", username: "other" });
    const res = await call("/email-otp/request-email-change", { newEmail: "Taken@example.com" });
    expect(res.status).toBe(422);
    expect((await res.json()).message).toBe("This email is already in use.");
    expect(notifyEmailChangeCode).not.toHaveBeenCalled();
  });

  // Each request mails a code to an address of the requester's choosing.
  it("caps code requests so the instance can't be used to flood an inbox", async () => {
    const { auth } = await import("@/auth/auth.ts");
    expect(auth.options.rateLimit?.customRules?.["/email-otp/request-email-change"]).toEqual({
      window: 3600 * 24,
      max: 3,
    });
  });

  it.each([
    "/sign-in/email-otp",
    "/email-otp/send-verification-otp",
    "/email-otp/check-verification-otp",
    "/email-otp/verify-email",
    "/email-otp/request-password-reset",
    "/email-otp/reset-password",
    "/forget-password/email-otp",
  ])("the plugin's %s is switched off", async (path) => {
    const res = await call(path, { email: "ada@example.com", type: "sign-in", otp: "123456" });
    expect(res.status).toBe(404);
  });
});

// Undoing an email change, a revoke and an admin suspension all delete session
// rows, but the browser keeps Better Auth's cached copy of the session (the
// `session_data` cookie) for up to 5 minutes. Ordinary reads may trust it;
// anything sensitive must check the database (Better Auth: `disableCookieCache`).
describe("a session deleted from the database", () => {
  let headers: Headers;

  async function call(path: string) {
    const { auth } = await import("@/auth/auth.ts");
    return auth.handler(new Request(`http://localhost:3000/api/auth${path}`, { headers }));
  }

  beforeEach(async () => {
    vi.resetModules();
    for (const rows of Object.values(store)) rows.length = 0;
    for (const key of Object.keys(settings)) delete settings[key];
    vi.stubEnv("APP_DOMAIN", "localhost:3000");
    vi.stubEnv("HIBP_CHECK_ENABLED", "false");
    vi.stubEnv("EMAIL_VERIFICATION_REQUIRED", "false");
    const { auth } = await import("@/auth/auth.ts");
    const registered = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({
          email: "ada@example.com",
          password: "Unique-test-password-123!",
          name: "Ada",
          username: "ada",
        }),
      }),
    );
    const cookie = registered.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    headers = new Headers({ Cookie: cookie, Origin: "http://localhost:3000" });
    store.session.length = 0;
  });

  it("can't start registering a passkey with its cached cookie", async () => {
    expect((await call("/passkey/generate-register-options")).status).toBe(401);
  });

  it("can't list the account's sessions with its cached cookie", async () => {
    expect((await call("/list-sessions")).status).toBe(401);
  });

  it("can't mint a JWT with its cached cookie", async () => {
    expect((await call("/token")).status).toBe(401);
  });

  it("is gone for a read that skips the cache", async () => {
    const { auth } = await import("@/auth/auth.ts");
    expect(await auth.api.getSession({ headers, query: { disableCookieCache: true } })).toBeNull();
  });

  // The cache stays on for ordinary reads; that's the point of having it.
  it("still answers an ordinary cached read until the cache expires", async () => {
    const { auth } = await import("@/auth/auth.ts");
    expect((await auth.api.getSession({ headers }))?.user.email).toBe("ada@example.com");
  });
});

describe("native clients (Better Auth Expo plugin)", () => {
  beforeEach(() => {
    vi.resetModules();
    for (const rows of Object.values(store)) rows.length = 0;
    vi.stubEnv("APP_DOMAIN", "localhost:3000");
    vi.stubEnv("HIBP_CHECK_ENABLED", "false");
    vi.stubEnv("EMAIL_VERIFICATION_REQUIRED", "false");
  });

  // The Expo client sends its scheme as `expo-origin`; native requests carry no Origin of their own.
  async function signUpFromApp(appOrigin: string) {
    const { auth } = await import("@/auth/auth.ts");
    return auth.handler(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", "expo-origin": appOrigin },
        body: JSON.stringify({
          email: "app@example.com",
          password: "Unique-test-password-123!",
          name: "App user",
          username: "app_user",
        }),
      }),
    );
  }

  it.each(["omicron://", "omicron-dev://"])("can register from the %s scheme", async (scheme) => {
    const response = await signUpFromApp(scheme);
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("omicron.session_token=");
  });

  // Better Auth skips its origin check under tests, so assert on what it would trust.
  it("trusts the app schemes alongside the instance origin, and nothing else", async () => {
    const { auth } = await import("@/auth/auth.ts");
    const trusted = auth.options.trustedOrigins;
    if (typeof trusted !== "function") throw new Error("trustedOrigins should be resolved per request");
    const origins = trusted(
      new Request("https://blog.example/api/auth/sign-out", { headers: { host: "blog.example" } }),
    );
    expect(origins).toEqual(["omicron://", "omicron-dev://", "https://blog.example"]);
  });
});

describe("sign-in for frozen accounts", () => {
  it("refuses a new session for a frozen account and allows an active one", async () => {
    store.user.push({ id: "frozen-user", frozenAt: new Date() }, { id: "active-user", frozenAt: null });
    const { auth } = await import("@/auth/auth.ts");
    const before = auth.options.databaseHooks?.session?.create?.before as unknown as
      | ((session: { userId: string }) => Promise<{ data: { userId: string } }>)
      | undefined;
    expect(before).toBeTypeOf("function");

    await expect(before!({ userId: "frozen-user" })).rejects.toThrow("This account is frozen.");
    await expect(before!({ userId: "active-user" })).resolves.toMatchObject({ data: { userId: "active-user" } });
  });
});

describe("two-factor sign-in", () => {
  const cookies = new Map<string, string>();
  const PASSWORD = "Unique-test-password-123!";

  async function call(path: string, body?: unknown) {
    const { auth } = await import("@/auth/auth.ts");
    const res = await auth.handler(
      new Request(`http://localhost:3000/api/auth${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
          Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; "),
        },
        body: JSON.stringify(body ?? {}),
      }),
    );
    for (const header of res.headers.getSetCookie()) {
      const [pair] = header.split(";");
      const at = pair.indexOf("=");
      cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return res;
  }

  // What an authenticator app shows for the secret in a setup URI, right now.
  function totpCode(uri: string): string {
    const secret = new URL(uri).searchParams.get("secret") ?? "";
    let bits = "";
    for (const char of secret.replace(/=+$/, "")) {
      bits += "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(char).toString(2).padStart(5, "0");
    }
    const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
    const hmac = createHmac("sha1", key).update(counter).digest();
    const offset = hmac[hmac.length - 1] & 0xf;
    return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
  }

  async function signUpAda() {
    const res = await call("/sign-up/email", {
      email: "ada@example.com",
      password: PASSWORD,
      name: "Ada",
      username: "ada",
    });
    expect(res.status).toBe(200);
    // The instance's first account is its admin; these tests pick the role themselves.
    store.user[0].isAdmin = false;
  }

  // Turns two-factor on for the signed-in account; returns its setup URI and backup codes.
  async function enable() {
    const res = await call("/two-factor/enable", { password: PASSWORD });
    expect(res.status).toBe(200);
    const { totpURI, backupCodes } = (await res.json()) as { totpURI: string; backupCodes: string[] };
    expect((await call("/two-factor/verify-totp", { code: totpCode(totpURI) })).status).toBe(200);
    expect(store.user[0].twoFactorEnabled).toBe(true);
    return { totpURI, backupCodes };
  }

  async function signInAgain() {
    cookies.clear();
    store.session.length = 0;
    const res = await call("/sign-in/username", { username: "ada", password: PASSWORD });
    expect(await res.json()).toMatchObject({ twoFactorRedirect: true, twoFactorMethods: ["totp"] });
  }

  const sessionCount = () => store.session.length;

  beforeEach(() => {
    vi.resetModules();
    for (const rows of Object.values(store)) rows.length = 0;
    for (const key of Object.keys(settings)) delete settings[key];
    cookies.clear();
    vi.stubEnv("APP_DOMAIN", "localhost:3000");
    vi.stubEnv("HIBP_CHECK_ENABLED", "false");
    vi.stubEnv("EMAIL_VERIFICATION_REQUIRED", "false");
  });

  it("asks for the authenticator code after the password, and only then signs in", async () => {
    await signUpAda();
    const { totpURI, backupCodes } = await enable();
    expect(new URL(totpURI).searchParams.get("issuer")).toBe("Omicron");
    expect(backupCodes).toHaveLength(10);

    await signInAgain();
    expect(sessionCount()).toBe(0);
    expect((await call("/two-factor/verify-totp", { code: totpCode(totpURI) })).status).toBe(200);
    expect(sessionCount()).toBe(1);
  });

  it("a regular account may sign in with a backup code", async () => {
    await signUpAda();
    const { backupCodes } = await enable();
    await signInAgain();
    expect((await call("/two-factor/verify-backup-code", { code: backupCodes[0] })).status).toBe(200);
  });

  // Staff recover through an admin or the server shell, so a leaked code list can't open their account.
  it("moderators get no backup codes, and one kept from before is refused", async () => {
    await signUpAda();
    const { backupCodes } = await enable();
    store.user[0].isModerator = true;

    await signInAgain();
    const res = await call("/two-factor/verify-backup-code", { code: backupCodes[0] });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("BACKUP_CODES_NOT_FOR_STAFF");
    expect(sessionCount()).toBe(0);
  });

  it("a moderator setting it up is shown no backup codes and can't make new ones", async () => {
    await signUpAda();
    store.user[0].isModerator = true;
    const { backupCodes } = await enable();
    expect(backupCodes).toEqual([]);
    const res = await call("/two-factor/generate-backup-codes", { password: PASSWORD });
    expect(res.status).toBe(403);
  });

  it("staff can't turn it off while the instance requires it", async () => {
    await signUpAda();
    store.user[0].isAdmin = true;
    await enable();
    const res = await call("/two-factor/disable", { password: PASSWORD });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("TWO_FACTOR_REQUIRED");
    expect(store.user[0].twoFactorEnabled).toBe(true);

    settings["security.staffTwoFactorRequired"] = false;
    expect((await call("/two-factor/disable", { password: PASSWORD })).status).toBe(200);
    expect(store.user[0].twoFactorEnabled).toBe(false);
  });

  it.each(["/two-factor/send-otp", "/two-factor/verify-otp"])(
    "%s is switched off: codes come from an authenticator app, never email",
    async (path) => {
      expect((await call(path, { code: "123456" })).status).toBe(404);
    },
  );
});

// The documented budgets (.env.example): RL_LOGIN_MAX sign-ins per 15 minutes and RL_REGISTER_MAX
// sign-ups per hour, per IP, whatever NODE_ENV says.
describe("sign-in and sign-up rate limits", () => {
  let ip = 0;

  async function attempt(path: string, body: unknown, from: string) {
    const { auth } = await import("@/auth/auth.ts");
    return auth.handler(
      new Request(`http://localhost:3000/api/auth${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000", "X-Forwarded-For": from },
        body: JSON.stringify(body),
      }),
    );
  }

  beforeEach(() => {
    vi.resetModules();
    for (const rows of Object.values(store)) rows.length = 0;
    vi.stubEnv("APP_DOMAIN", "localhost:3000");
    vi.stubEnv("HIBP_CHECK_ENABLED", "false");
    vi.stubEnv("NODE_ENV", "");
    ip += 1;
  });

  it("stops password guessing after RL_LOGIN_MAX tries", async () => {
    vi.stubEnv("RL_LOGIN_MAX", "2");
    const from = `198.51.100.${ip}`;
    const guess = { username: "ada", password: "wrong-password-123" };
    expect((await attempt("/sign-in/username", guess, from)).status).not.toBe(429);
    expect((await attempt("/sign-in/username", guess, from)).status).not.toBe(429);
    expect((await attempt("/sign-in/username", guess, from)).status).toBe(429);
  });

  it("allows the documented 15 logins per 15 minutes, and 5 sign-ups an hour", async () => {
    const { auth } = await import("@/auth/auth.ts");
    const rules = auth.options.rateLimit?.customRules ?? {};
    expect(auth.options.rateLimit?.enabled).toBe(true);
    expect(rules["/sign-in/username"]).toEqual({ window: 15 * 60, max: 15 });
    expect(rules["/sign-in/email"]).toEqual({ window: 15 * 60, max: 15 });
    expect(rules["/sign-up/email"]).toEqual({ window: 60 * 60, max: 5 });
  });

  it("stops sign-ups after RL_REGISTER_MAX from one address", async () => {
    vi.stubEnv("RL_REGISTER_MAX", "1");
    const from = `203.0.113.${ip}`;
    const register = (n: number) =>
      attempt(
        "/sign-up/email",
        { email: `u${n}@example.com`, password: "Unique-test-password-123!", name: "U", username: `user_${n}` },
        from,
      );
    expect((await register(1)).status).not.toBe(429);
    expect((await register(2)).status).toBe(429);
  });
});
