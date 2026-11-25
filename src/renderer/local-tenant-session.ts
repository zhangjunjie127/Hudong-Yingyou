import {
  LOCAL_TENANT_MODE,
  LOCAL_TENANT_WORKSPACE_API,
} from "../shared/local-tenant.js";

export const localTenantMode = import.meta.env.MODE === LOCAL_TENANT_MODE;

// Keep the document bound to its original account, even if another tab changes
// the cookie. Auth reloads the entire document before mounting another account.
let accountId: string | undefined;

export function localTenantAccountId(): string | undefined {
  return accountId;
}

export function bindLocalTenantAccount(id: string): void {
  if (accountId && accountId !== id)
    throw new Error("This tab already belongs to another workspace.");
  accountId = id;
}

export function localTenantApiBase(): string {
  return `${LOCAL_TENANT_WORKSPACE_API}/${requireAccount()}`;
}

export function workspaceStorageKey(key: string): string {
  return localTenantMode ? `hudong-tenant:${requireAccount()}:${key}` : key;
}

function requireAccount(): string {
  if (!accountId) throw new Error("Sign in to use this workspace.");
  return accountId;
}
