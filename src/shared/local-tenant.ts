export const LOCAL_TENANT_MODE = "local-tenant";
export const LOCAL_TENANT_API = "/api/local-auth";
export const LOCAL_TENANT_WORKSPACE_API = "/api/local-workspace";
export const LOCAL_TENANT_EMAIL_PATH = "/account/email";
export const LOCAL_TENANT_ACCOUNT_PATH = "/account";
export const LOCAL_TENANT_EMAIL_CHALLENGE_ACTION = "send_email_code";
export const LOCAL_TENANT_TURNSTILE_ORIGIN =
  "https://challenges.cloudflare.com";
export const LOCAL_TENANT_USERNAME_MIN = 2;
export const LOCAL_TENANT_USERNAME_MAX = 32;
export const LOCAL_TENANT_LOGIN_MAX = 254;
export const LOCAL_TENANT_PASSWORD_MIN = 6;
export const LOCAL_TENANT_PASSWORD_MAX = 128;

export interface LocalTenantEmailStatus {
  available: boolean;
  turnstileSiteKey?: string;
  verifiedEmail?: string;
  pendingEmail?: string;
}

export interface LocalTenantEmailCodeSent {
  cooldownSeconds: number;
}

export const REGISTRATION_HUMAN_ACTION = "signup_email";
export type RegistrationPrompt =
  | { kind: "image"; image: string }
  | { kind: "turnstile"; siteKey: string };
export interface RegistrationStarted {
  flow: string;
  challenge: RegistrationPrompt;
}

export type TenantAccountMode = "manual" | "verified";
