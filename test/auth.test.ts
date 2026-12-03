import { describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import {
  authUser,
  clearPasswordRecovery,
  createSupabaseClient,
  getAccessToken,
  sendPasswordReset,
  restoreAuthState,
  signInWithPassword,
  signUpWithPassword,
  signOut,
  startOAuth,
  updateAccountEmail,
  updateAccountName,
  updatePassword,
} from "../src/renderer/auth.js";

describe("renderer auth", () => {
  it("uses provider profile metadata for the account", () => {
    expect(authUser(user({ full_name: "Di Huang", avatar_url: "https://example.com/avatar.png" }))).toEqual({
      id: "user-1",
      name: "Di Huang",
      email: "di@example.com",
      avatarUrl: "https://example.com/avatar.png",
    });
  });

  it("falls back to email when profile metadata is absent", () => {
    expect(authUser(user({}))).toMatchObject({ id: "user-1", name: "di@example.com" });
  });

  it("stays unconfigured unless both public Supabase values exist", () => {
    expect(createSupabaseClient("", "key")).toBeUndefined();
    expect(createSupabaseClient("https://example.supabase.co", "")).toBeUndefined();
  });

  it("restores a persisted session and falls back to signed out on failure", async () => {
    const signedIn = client({ getSession: vi.fn(async () => ({ data: { session: { user: user({ name: "Creator" }) } } })) });
    const unavailable = client({ getSession: vi.fn(async () => { throw new Error("offline"); }) });

    await expect(restoreAuthState(signedIn)).resolves.toMatchObject({ status: "signed-in", user: { name: "Creator" } });
    await expect(restoreAuthState(unavailable)).resolves.toEqual({ status: "signed-out" });
  });

  it("returns the current access token for an authenticated request", async () => {
    const authenticated = client({
      getSession: vi.fn(async () => ({ data: { session: { access_token: "user-token" } }, error: null })),
    });

    await expect(getAccessToken(authenticated)).resolves.toBe("user-token");
    const expired = new Error("Session expired");
    await expect(getAccessToken(client({
      getSession: vi.fn(async () => ({ data: { session: null }, error: expired })),
    }))).rejects.toBe(expired);
  });

  it.each(["google", "github"] as const)("starts the %s OAuth provider with the requested redirect", async (provider) => {
    const signInWithOAuth = vi.fn(async () => ({ data: { provider, url: "https://example.com" }, error: null }));

    await startOAuth(client({ signInWithOAuth }), provider, "http://127.0.0.1:43120/#/projects/project");

    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider,
      options: { redirectTo: "http://127.0.0.1:43120/#/projects/project" },
    });
  });

  it("signs in with an email and password and returns provider errors", async () => {
    const signInWithPasswordCall = vi.fn(async () => ({ data: {}, error: null }));
    const authenticated = client({ signInWithPassword: signInWithPasswordCall });
    await signInWithPassword(authenticated, "di@example.com", "secret-password");
    expect(signInWithPasswordCall).toHaveBeenCalledWith({ email: "di@example.com", password: "secret-password" });

    const failure = new Error("Invalid login credentials");
    await expect(signInWithPassword(client({
      signInWithPassword: vi.fn(async () => ({ data: {}, error: failure })),
    }), "di@example.com", "wrong")).rejects.toBe(failure);
  });

  it("registers with email confirmation redirected back to the app", async () => {
    const signUp = vi.fn(async () => ({ data: { session: null }, error: null }));
    await expect(signUpWithPassword(client({ signUp }), "di@example.com", "secret-password", "http://localhost/"))
      .resolves.toEqual({ sessionCreated: false });
    expect(signUp).toHaveBeenCalledWith({
      email: "di@example.com",
      password: "secret-password",
      options: { emailRedirectTo: "http://localhost/" },
    });
  });

  it("sends password reset emails and updates the password", async () => {
    const resetPasswordForEmail = vi.fn(async () => ({ data: {}, error: null }));
    const updateUser = vi.fn(async () => ({ data: {}, error: null }));
    const authenticated = client({ resetPasswordForEmail, updateUser });

    await sendPasswordReset(authenticated, "di@example.com", "http://localhost/auth/callback");
    await updatePassword(authenticated, "new-secret-password");
    await updateAccountEmail(authenticated, "new@example.com", "http://localhost/#/settings/account");

    expect(resetPasswordForEmail).toHaveBeenCalledWith("di@example.com", { redirectTo: "http://localhost/auth/callback" });
    expect(updateUser).toHaveBeenCalledWith({ password: "new-secret-password" });
    expect(updateUser).toHaveBeenCalledWith(
      { email: "new@example.com" },
      { emailRedirectTo: "http://localhost/#/settings/account" },
    );

    const renamed = client({
      updateUser: vi.fn(async () => ({ data: { user: user({ full_name: "Updated Name" }) }, error: null })),
    });
    await expect(updateAccountName(renamed, "Updated Name")).resolves.toMatchObject({ name: "Updated Name" });
  });

  it("clears a consumed recovery code without dropping the app route", () => {
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: { href: "https://example.com/?code=secret&keep=1#/projects" },
      history: { state: { route: "projects" }, replaceState },
    });
    try {
      clearPasswordRecovery();
      expect(replaceState).toHaveBeenCalledWith(
        { route: "projects" },
        "",
        "/?keep=1#/projects",
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("surfaces OAuth and sign-out failures", async () => {
    const oauthError = new Error("OAuth failed");
    const signOutError = new Error("Sign out failed");

    await expect(startOAuth(client({ signInWithOAuth: vi.fn(async () => ({ data: {}, error: oauthError })) }), "github", "http://localhost/")).rejects.toBe(oauthError);
    await expect(signOut(client({ signOut: vi.fn(async () => ({ error: signOutError })) }))).rejects.toBe(signOutError);
  });
});

function client(overrides: Record<string, unknown>) {
  return {
    auth: {
      exchangeCodeForSession: vi.fn(async () => ({ data: {}, error: null })),
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signInWithOAuth: vi.fn(async () => ({ data: {}, error: null })),
      signOut: vi.fn(async () => ({ error: null })),
      ...overrides,
    },
  } as unknown as Parameters<typeof restoreAuthState>[0];
}

function user(user_metadata: Record<string, unknown>): User {
  return {
    id: "user-1",
    app_metadata: {},
    user_metadata,
    aud: "authenticated",
    created_at: "2026-01-01T00:00:00.000Z",
    email: "di@example.com",
  } as User;
}
