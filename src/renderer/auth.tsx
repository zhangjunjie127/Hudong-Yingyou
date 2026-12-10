import { createClient, type User } from "@supabase/supabase-js";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { TenantRegistrationForm } from "./tenant-registration-form.js";
import { SignInPage, type SignInPageMode } from "./sign-in-page.js";
import type { SignInProvider } from "./sign-in-dialog.js";
import { useReadyRuntimeGeneration } from "./runtime-connection.js";
import { isLocalDebugEnabled, isLocalDebugHost, LOCAL_DEBUG_ACCESS_TOKEN, LOCAL_DEBUG_USER } from "../shared/local-debug.js";
import { LOCAL_TENANT_ACCOUNT_PATH, LOCAL_TENANT_API, type TenantAccountMode } from "../shared/local-tenant.js";
import { bindLocalTenantAccount, localTenantAccountId, localTenantApiBase, localTenantMode } from "./local-tenant-session.js";
import { t } from "./i18n.js";

export type AuthState =
  | { status: "loading" }
  | { status: "signed-out" }
  | { status: "signed-in"; user: AuthUser };

export interface AuthUser {
  id: string;
  name: string;
  email?: string;
  avatarUrl?: string;
}

interface AuthContextValue {
  tenantAccountMode?: TenantAccountMode;
  accountManagement: "supabase" | "local-tenant" | "unavailable";
  state: AuthState;
  openSignIn: () => void;
  requestAccessToken: () => Promise<string | undefined>;
  signOut: () => Promise<void>;
  updateName: (name: string) => Promise<void>;
  updateEmail: (email: string) => Promise<void>;
  updatePassword: (currentPassword: string, password: string) => Promise<void>;
  updateLocalAccount: (changes: { name?: string; currentPassword?: string; password?: string }) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);
const supabase = localTenantMode ? undefined : createSupabaseClient();
// A production build can serve the app for a small team too, where the daemon
// still runs in development mode and has no product auth configured.
const localDebugBuild = import.meta.env.DEV || import.meta.env.VITE_LOCAL_DEBUG === "1";
export const localDebug = !localTenantMode && isLocalDebugEnabled(
  localDebugBuild && typeof window !== "undefined" &&
    isLocalDebugHost(window.location.hostname, import.meta.env.VITE_LOCAL_DEBUG_HOSTS),
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
);
const LOCAL_SESSION_KEY = "ohmygame-local-debug-session";

interface AuthClient {
  auth: Pick<ReturnType<typeof createClient>["auth"],
    | "getSession"
    | "onAuthStateChange"
    | "resetPasswordForEmail"
    | "signInWithOAuth"
    | "signInWithPassword"
    | "signOut"
    | "signUp"
    | "updateUser"
  >;
}


export function AuthProvider({ children }: { children: ReactNode }) {
  const serviceGeneration = useReadyRuntimeGeneration();
  const [state, setState] = useState<AuthState>(() => {
    if (supabase) return { status: "loading" };
    try {
      if (localDebug && localStorage.getItem(LOCAL_SESSION_KEY) === "signed-in") {
        return { status: "signed-in", user: LOCAL_DEBUG_USER };
      }
    } catch { /* Storage may be unavailable in the browser. */ }
    return { status: "signed-out" };
  });
  const [pageMode, setPageMode] = useState<SignInPageMode>("sign-in");
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [pendingProvider, setPendingProvider] = useState<SignInProvider>();
  const [busy, setBusy] = useState(false);
  const pendingAccessToken = useRef<((token: string | undefined) => void) | undefined>(undefined);
  const authenticatedUserId = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let active = true;
    let authRevision = 0;
    void client.auth.getSession().then(({ data }) => {
      if (!active || authRevision !== 0) return;
      authenticatedUserId.current = data.session?.user.id;
      setState(authState(data.session?.user));
    }).catch(() => { if (active && authRevision === 0) setState({ status: "signed-out" }); });
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      authRevision++;
      const previousUserId = authenticatedUserId.current;
      authenticatedUserId.current = session?.user.id;
      setState(authState(session?.user));
      if (event === "PASSWORD_RECOVERY") {
        setPageMode("recovery");
      } else if (session) {
        setPendingProvider(undefined);
        settleAccessTokenRequest(session.access_token);
        if (event === "SIGNED_IN" && previousUserId !== session.user.id) {
          window.history.replaceState({}, "", "#/");
          window.location.reload();
        }
      }
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [serviceGeneration]);

  const value = useMemo<AuthContextValue>(() => ({
    accountManagement: supabase && !localDebug ? "supabase" : "unavailable",
    state,
    openSignIn: () => {
      if (localDebug) {
        signInLocally();
        return;
      }
      setPageMode("sign-in");
      setError(undefined);
      setNotice(undefined);
    },
    requestAccessToken,
    signOut: async () => {
      settleAccessTokenRequest(undefined);
      setPageMode("sign-in");
      if (localDebug) {
        try { localStorage.removeItem(LOCAL_SESSION_KEY); } catch { /* Keep sign-out available without storage. */ }
        setState({ status: "signed-out" });
        return;
      }
      if (!supabase) return;
      await signOut(supabase);
    },
    updateName: async (name) => {
      if (!supabase || localDebug || state.status !== "signed-in")
        throw new Error(t("settings.account.unavailable"));
      const expectedUserId = authenticatedUserId.current ?? state.user.id;
      const user = await updateAccountName(supabase, name);
      if (authenticatedUserId.current === expectedUserId) {
        setState({ status: "signed-in", user });
      }
    },
    updateEmail: async (email) => {
      if (!supabase || localDebug) throw new Error(t("settings.account.unavailable"));
      await updateAccountEmail(supabase, email, authRedirectUrl());
    },
    updatePassword: async (currentPassword, password) => {
      if (!supabase || localDebug || state.status !== "signed-in" || !state.user.email)
        throw new Error(t("settings.account.unavailable"));
      const expectedUserId = authenticatedUserId.current ?? state.user.id;
      await signInWithPassword(supabase, state.user.email, currentPassword);
      if (authenticatedUserId.current !== expectedUserId)
        throw new Error(t("settings.account.updateFailed"));
      await updatePassword(supabase, password);
    },
    updateLocalAccount: async () => {
      throw new Error(t("settings.account.unavailable"));
    },
  }), [state]);

  async function requestAccessToken(): Promise<string | undefined> {
    if (localDebug) {
      signInLocally();
      return LOCAL_DEBUG_ACCESS_TOKEN;
    }
    if (!supabase) {
      setError(t("signIn.unavailable"));
      return undefined;
    }
    try {
      const accessToken = await getAccessToken(supabase);
      if (accessToken) return accessToken;
      setError(undefined);
    } catch {
      setError(t("auth.expired"));
    }
    setState({ status: "signed-out" });
    setPageMode("sign-in");
    setPendingProvider(undefined);
    return new Promise((resolve) => {
      settleAccessTokenRequest(undefined);
      pendingAccessToken.current = resolve;
    });
  }

  function settleAccessTokenRequest(accessToken: string | undefined): void {
    const resolve = pendingAccessToken.current;
    pendingAccessToken.current = undefined;
    resolve?.(accessToken);
  }

  function signInLocally(): void {
    try { localStorage.setItem(LOCAL_SESSION_KEY, "signed-in"); } catch { /* A session still works without storage. */ }
    if (window.location.hash !== "#/") {
      window.location.replace("#/");
    }
    setState({ status: "signed-in", user: LOCAL_DEBUG_USER });
    settleAccessTokenRequest(LOCAL_DEBUG_ACCESS_TOKEN);
    setPageMode("sign-in");
    setError(undefined);
    setNotice(undefined);
  }

  async function signIn(provider: SignInProvider) {
    if (!supabase) {
      setError(t("signIn.unavailable"));
      return;
    }
    setPendingProvider(provider);
    setError(undefined);
    setNotice(undefined);
    try {
      await startOAuth(supabase, provider, `${window.location.origin}${window.location.pathname}${window.location.hash}`);
    } catch (signInError) {
      setError(errorMessage(signInError));
      setPendingProvider(undefined);
    }
  }

  async function submitCredentials(email: string, password: string, confirmation?: string): Promise<void> {
    if (!supabase) {
      setError(t("signIn.unavailable"));
      return;
    }
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      if ((pageMode === "sign-up" || pageMode === "recovery") && password !== confirmation) {
        setError(t("signIn.passwordMismatch"));
        return;
      }
      if (pageMode === "sign-in") {
        await signInWithPassword(supabase, email, password);
        return;
      }
      if (pageMode === "sign-up") {
        const result = await signUpWithPassword(supabase, email, password, await authRedirectUrl());
        if (!result.sessionCreated) setNotice(t("signIn.registrationSent"));
        return;
      }
      if (pageMode === "reset") {
        const redirectTo = await authRedirectUrl();
        await sendPasswordReset(supabase, email, redirectTo);
        setNotice(t("signIn.resetSent"));
        return;
      }
      await updatePassword(supabase, password);
      setPageMode("sign-in");
    } catch (authError) {
      setError(errorMessage(authError));
    } finally {
      setBusy(false);
    }
  }

  function authRedirectUrl(): string {
    return `${window.location.origin}${window.location.pathname}${window.location.hash}`;
  }

  function changePageMode(nextMode: SignInPageMode): void {
    setPageMode(nextMode);
    setError(undefined);
    setNotice(undefined);
  }

  function cancelProviderSignIn(): void {
    settleAccessTokenRequest(undefined);
    setPendingProvider(undefined);
    setError(undefined);
  }

  return (
    <AuthContext.Provider value={value}>
      <div
        className="auth-app-content"
        hidden={state.status !== "signed-in" || pageMode === "recovery"}
        aria-hidden={state.status !== "signed-in" || pageMode === "recovery"}
        inert={state.status !== "signed-in" || pageMode === "recovery"}
      >
        {children}
      </div>
      {state.status !== "signed-in" || pageMode === "recovery" ? (
        <SignInPage
          mode={state.status === "loading" ? "loading" : pageMode}
          configured={Boolean(supabase)}
          localDebug={localDebug}
          busy={busy}
          error={error}
          notice={notice}
          pendingProvider={pendingProvider}
          onModeChange={changePageMode}
          onSubmit={(email, password, confirmation) => submitCredentials(email, password, confirmation)}
          onLocalSignIn={signInLocally}
          onSignIn={(provider) => void signIn(provider)}
          onCancelProvider={cancelProviderSignIn}
          onCancelRecovery={() => {
            clearPasswordRecovery();
            setState({ status: "signed-out" });
            setPageMode("sign-in");
            setError(undefined);
            if (supabase) void signOut(supabase).catch((signOutError) => setError(errorMessage(signOutError)));
          }}
        />
      ) : null}
    </AuthContext.Provider>
  );
}

export function LocalTenantAuthProvider({ children }: { children: ReactNode }) {
  const [accountMode, setAccountMode] = useState<TenantAccountMode>("manual");
  const [state, setState] = useState<AuthState>({ status: "loading" });
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const channel = useRef<BroadcastChannel | undefined>(undefined);
  const sessionRevision = useRef(0);
  const changing = useRef(false);

  useEffect(() => {
    async function restore(): Promise<void> {
      if (changing.current) return;
      const revision = ++sessionRevision.current;
      try {
        const {user, accountMode: serverMode} = await localTenantAuth("session");
        if (revision !== sessionRevision.current) return;
        setAccountMode(serverMode === "verified" ? "verified" : "manual");
        if (serverMode !== "verified") setMode("sign-in");
        const boundAccount = localTenantAccountId();
        if (boundAccount && boundAccount !== user?.id) {
          setState({ status: "loading" });
          reloadTenantProjects();
        } else if (!boundAccount) {
          if (user) bindLocalTenantAccount(user.id);
          setState(tenantState(user));
        }
      } catch {
        if (revision !== sessionRevision.current || localTenantAccountId()) return;
        setError(t("signIn.unavailable"));
        setState({ status: "signed-out" });
      }
    }
    void restore();
    if (typeof BroadcastChannel === "function") {
      channel.current = new BroadcastChannel("hudong-local-tenant-auth");
      channel.current.onmessage = () => void restore();
    }
    window.addEventListener("focus", restore);
    window.addEventListener("pageshow", restore);
    return () => {
      ++sessionRevision.current;
      window.removeEventListener("focus", restore);
      window.removeEventListener("pageshow", restore);
      channel.current?.close();
      channel.current = undefined;
    };
  }, []);

  function entered() {
    window.history.replaceState({}, "", "#/");
    channel.current?.postMessage("session-changed");
    window.location.reload();
  }

  async function submit(username: string, password: string): Promise<void> {
    if (changing.current || mode !== "sign-in") return;
    changing.current = true;
    ++sessionRevision.current;
    setBusy(true);
    setError(undefined);
    try {
      const {user} = await localTenantAuth("sign-in", { username, password });
      if (!user) throw new Error(t("signIn.unavailable"));
      entered();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      changing.current = false;
      setBusy(false);
    }
  }

  async function leave(): Promise<void> {
    if (changing.current) return;
    changing.current = true;
    ++sessionRevision.current;
    try {
      await localTenantAuth("sign-out");
      channel.current?.postMessage("session-changed");
      setState({ status: "loading" });
      reloadTenantProjects();
    } finally {
      changing.current = false;
    }
  }

  return (
    <AuthContext.Provider value={{
      accountManagement: "local-tenant",
      state,
      tenantAccountMode: accountMode,
      openSignIn: () => setError(undefined),
      requestAccessToken: async () => undefined,
      signOut: leave,
      updateName: async () => { throw new Error(t("settings.account.unavailable")); },
      updateEmail: async () => { throw new Error(t("settings.account.emailViaVerification")); },
      updatePassword: async () => { throw new Error(t("settings.account.unavailable")); },
      updateLocalAccount: async (changes) => {
        const user = await localTenantAccountRequest(changes);
        if (!user) throw new Error(t("settings.account.unavailable"));
        setState({ status: "signed-in", user });
        channel.current?.postMessage("session-changed");
      },
    }}>
      {state.status === "signed-in" ? (
        <div className="auth-app-content" key={state.user.id}>{children}</div>
      ) : (
        <SignInPage
          mode={state.status === "loading" ? "loading" : accountMode === "manual" ? "sign-in" : mode}
          configured
          localAccount
          manualAccounts={accountMode === "manual"}
          registrationForm={<TenantRegistrationForm onRegistered={entered} onBusy={setBusy} />}
          localDebug={false}
          busy={busy}
          error={error}
          onSubmit={submit}
          onModeChange={(target) => {
            if (target !== "sign-in" && (target !== "sign-up" || accountMode !== "verified")) return;
            setError(undefined);
            setMode(target);
          }}
          onLocalSignIn={() => {}}
          onSignIn={() => {}}
          onCancelProvider={() => {}}
          onCancelRecovery={() => {}}
        />
      )}
    </AuthContext.Provider>
  );
}

function reloadTenantProjects(): void {
  window.history.replaceState({}, "", "#/projects");
  window.location.reload();
}

function tenantState(user: AuthUser | null): AuthState {
  return user ? { status: "signed-in", user } : { status: "signed-out" };
}

async function localTenantAuth(action: "session" | "sign-in" | "sign-out", credentials?: { username: string; password: string }): Promise<{ user: AuthUser | null; accountMode?: TenantAccountMode }> {
  const response = await fetch(LOCAL_TENANT_API + "/" + action, {
    credentials: "same-origin",
    method: action === "session" ? "GET" : "POST",
    ...(credentials ? { headers: { "content-type": "application/json" }, body: JSON.stringify(credentials) } : {}),
  }).catch(() => { throw new Error(t("signIn.unavailable")); });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    if (body?.code === "invalid_credentials") throw new Error(t("signIn.invalidLocalCredentials"));
    if (body?.code === "rate_limited") throw new Error(t("signIn.tooManyLocalAttempts"));
    if (body?.code === "invalid_username") throw new Error(t("signIn.invalidLocalUsername"));
    if (body?.code === "invalid_password") throw new Error(t("signIn.invalidLocalPassword"));
    if (body?.code === "username_taken") throw new Error(t("signIn.localUsernameTaken"));
    if (body?.code === "account_limit") throw new Error(t("signIn.localAccountLimit"));
    throw new Error(t("signIn.unavailable"));
  }
  return response.json();
}

async function localTenantAccountRequest(changes: { name?: string; currentPassword?: string; password?: string }): Promise<AuthUser | null> {
  const action = changes.name !== undefined ? "profile" : "password";
  const response = await fetch(`${localTenantApiBase()}${LOCAL_TENANT_ACCOUNT_PATH}/${action}`, {
    credentials: "same-origin",
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(changes),
  }).catch(() => { throw new Error(t("settings.account.updateFailed")); });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const key = body?.code === "invalid_username"
      ? "settings.account.nameInvalid"
      : body?.code === "rate_limited"
        ? "settings.account.tooManyAttempts"
        : body?.code === "credential_conflict"
          ? "settings.account.credentialConflict"
          : body?.code === "invalid_current_password"
            ? "settings.account.currentPasswordIncorrect"
            : body?.code === "invalid_password"
              ? "settings.account.passwordInvalid"
              : "settings.account.updateFailed";
    throw new Error(t(key));
  }
  return body?.user ?? null;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}

export function authUser(user: User): AuthUser {
  const metadata = user.user_metadata;
  const name = stringValue(metadata.full_name) ?? stringValue(metadata.name)
    ?? stringValue(metadata.user_name) ?? user.email ?? t("auth.creator");
  return {
    id: user.id,
    name,
    email: user.email,
    avatarUrl: stringValue(metadata.avatar_url) ?? stringValue(metadata.picture),
  };
}

export async function restoreAuthState(client: AuthClient): Promise<AuthState> {
  try {
    const { data } = await client.auth.getSession();
    return authState(data.session?.user);
  } catch {
    return { status: "signed-out" };
  }
}

export async function getAccessToken(client: AuthClient): Promise<string | undefined> {
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  return data.session?.access_token;
}

export async function startOAuth(client: AuthClient, provider: SignInProvider, redirectTo: string): Promise<void> {
  const { error } = await client.auth.signInWithOAuth({ provider, options: { redirectTo } });
  if (error) throw error;
}

export async function signInWithPassword(client: AuthClient, email: string, password: string): Promise<void> {
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function signUpWithPassword(
  client: AuthClient,
  email: string,
  password: string,
  emailRedirectTo: string,
): Promise<{ sessionCreated: boolean }> {
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: { emailRedirectTo },
  });
  if (error) throw error;
  return { sessionCreated: Boolean(data.session) };
}

export async function sendPasswordReset(client: AuthClient, email: string, redirectTo: string): Promise<void> {
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) throw error;
}

export async function updatePassword(client: AuthClient, password: string): Promise<void> {
  const { error } = await client.auth.updateUser({ password });
  if (error) throw error;
}

export async function updateAccountName(client: AuthClient, name: string): Promise<AuthUser> {
  const normalized = name.trim();
  if (!normalized || normalized.length > 80) throw new Error(t("settings.account.nameInvalid"));
  const { data, error } = await client.auth.updateUser({ data: { full_name: normalized } });
  if (error) throw error;
  if (!data.user) throw new Error(t("settings.account.updateFailed"));
  return authUser(data.user);
}

export async function updateAccountEmail(
  client: AuthClient,
  email: string,
  emailRedirectTo?: string,
): Promise<void> {
  const normalized = email.trim();
  if (!normalized || normalized.length > 254) throw new Error(t("settings.account.emailInvalid"));
  const { error } = await client.auth.updateUser(
    { email: normalized },
    emailRedirectTo ? { emailRedirectTo } : undefined,
  );
  if (error) throw error;
}

export async function signOut(client: AuthClient): Promise<void> {
  const { error } = await client.auth.signOut();
  if (error) throw error;
}

export function clearPasswordRecovery(): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.delete("code");
  const hash = url.hash.startsWith("#/") ? url.hash : "";
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${hash}`);
}

function authState(user: User | undefined): AuthState {
  return user ? { status: "signed-in", user: authUser(user) } : { status: "signed-out" };
}

export function createSupabaseClient(
  configuredUrl = import.meta.env.VITE_SUPABASE_URL,
  configuredKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
): AuthClient | undefined {
  const url = configuredUrl?.trim();
  const key = configuredKey?.trim();
  if (!url || !key) return undefined;
  return createClient(url, key, { auth: { flowType: "pkce" } });
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
