// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../src/renderer/auth.js";
import { SettingsPage } from "../src/renderer/settings-page.js";

describe("SettingsPage", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("__APP_VERSION__", "0.0.0-test");
    vi.stubGlobal("__APP_CHANGELOG__", [
      {
        version: "0.0.0-test",
        date: "2026-10-16",
        notes: "### Added\n- Secret changelog entry",
      },
    ]);
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: false,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      })),
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("shows only Account, Appearance, and About in the Settings sidebar", async () => {
    await act(async () => {
      root.render(
        <AuthProvider>
          <SettingsPage
            section="account"
            onBack={() => {}}
            onSectionChange={() => {}}
            onPluginChange={() => {}}
            onTryPlugin={async () => {}}
          />
        </AuthProvider>,
      );
    });
    const navButtons = Array.from(
      container.querySelectorAll(".settings-page-nav-item"),
    ).map((el) => el.textContent?.trim());
    expect(navButtons).toEqual(["Account", "Appearance", "About"]);
  });

  it("renders About without the onboarding reopen button or changelog panel", async () => {
    await act(async () => {
      root.render(
        <SettingsPage
          section="about"
          onBack={() => {}}
          onSectionChange={() => {}}
          onPluginChange={() => {}}
          onTryPlugin={async () => {}}
        />,
      );
    });
    expect(container.textContent).toContain("puteng game");
    expect(container.textContent).toContain("v0.0.0-test");
    expect(
      container.querySelector(
        'a[href="https://github.com/WhiteTowerAI/ohmygame"]',
      ),
    ).not.toBeNull();
    expect(
      container.querySelector(
        'a[href="https://github.com/WhiteTowerAI/ohmygame/issues"]',
      ),
    ).not.toBeNull();
    expect(container.textContent).not.toContain("Reopen onboarding");
    expect(container.textContent).not.toContain("Changelog");
    expect(container.textContent).not.toContain("Secret changelog entry");
    expect(container.querySelector(".settings-changelog-panel")).toBeNull();
  });

  it("falls back to Account when a removed section route is opened directly", async () => {
    await act(async () => {
      root.render(
        <AuthProvider>
          <SettingsPage
            section="web-search"
            onBack={() => {}}
            onSectionChange={() => {}}
            onPluginChange={() => {}}
            onTryPlugin={async () => {}}
          />
        </AuthProvider>,
      );
    });
    expect(container.querySelector(".settings-account-panel")).not.toBeNull();
  });
});
