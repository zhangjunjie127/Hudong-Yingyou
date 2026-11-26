// @vitest-environment happy-dom
import { act, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignInPage } from "../src/renderer/sign-in-page.js";
import { t } from "../src/renderer/i18n.js";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function props(overrides: Partial<ComponentProps<typeof SignInPage>> = {}): ComponentProps<typeof SignInPage> {
  return {
    mode: "sign-in",
    configured: true,
    localDebug: false,
    busy: false,
    onModeChange: vi.fn(),
    onSubmit: vi.fn(async () => {}),
    onLocalSignIn: vi.fn(),
    onSignIn: vi.fn(),
    onCancelProvider: vi.fn(),
    onCancelRecovery: vi.fn(),
    ...overrides,
  };
}

describe("Sign-in page", () => {
  it("renders the account login and offers registration and password recovery", async () => {
    const view = props();
    await act(async () => root.render(<SignInPage {...view} />));

    expect(container.querySelector('input[type="email"]')).not.toBeNull();
    expect(container.querySelector('input[name="password"]')).not.toBeNull();
    expect(container.textContent).toContain(t("signIn.welcome"));
    await act(async () => container.querySelector<HTMLButtonElement>(".sign-in-text-action")!.click());
    expect(view.onModeChange).toHaveBeenCalledWith("reset");
    await act(async () => container.querySelector<HTMLButtonElement>(".sign-in-switch button")!.click());
    expect(view.onModeChange).toHaveBeenCalledWith("sign-up");
  });

  it("shows password confirmation for account creation and the recovery screen", async () => {
    await act(async () => root.render(<SignInPage {...props({ mode: "sign-up" })} />));
    expect(container.querySelector('input[name="confirm-password"]')).not.toBeNull();

    await act(async () => root.render(<SignInPage {...props({ mode: "recovery" })} />));
    expect(container.querySelector('input[type="email"]')).toBeNull();
    expect(container.querySelector('input[name="new-password"]')).not.toBeNull();
    expect(container.querySelector('input[name="confirm-password"]')).not.toBeNull();
  });

  it("shows only assigned username and password controls when accounts are managed manually", async () => {
    await act(async () => root.render(<SignInPage {...props({localAccount:true,manualAccounts:true})} />));
    expect(container.querySelector('input[name="username"]')).not.toBeNull();
    expect(container.querySelector('input[name="password"]')).not.toBeNull();
    expect(container.querySelector('.sign-in-switch')).toBeNull();
    expect(container.querySelector('input[type="email"]')).toBeNull();
    expect(container.textContent).toContain(t("signIn.manualLoginDescription"));
  });

  it("lets the user cancel an external provider sign-in", async () => {
    const view = props({ pendingProvider: "google" });
    await act(async () => root.render(<SignInPage {...view} />));
    await act(async () => container.querySelector<HTMLButtonElement>(".sign-in-back:not(.sign-in-back-bottom)")!.click());
    expect(view.onCancelProvider).toHaveBeenCalledOnce();
  });

  it("provides local development access only when configured for it", async () => {
    const localSignIn = props({ configured: false, localDebug: true });
    await act(async () => root.render(<SignInPage {...localSignIn} />));
    await act(async () => container.querySelector<HTMLButtonElement>(".sign-in-submit")!.click());
    expect(localSignIn.onLocalSignIn).toHaveBeenCalledOnce();

    await act(async () => root.render(<SignInPage {...props({ configured: false })} />));
    expect(container.textContent).toContain(t("signIn.unavailable"));
  });
});
