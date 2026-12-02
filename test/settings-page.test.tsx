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

  it("renders a standalone Account page without the old Settings sidebar", async () => {
    const onBack = vi.fn();
    await act(async () => {
      root.render(
        <AuthProvider>
          <SettingsPage
            section="account"
            onBack={onBack}
            onSectionChange={() => {}}
            onPluginChange={() => {}}
            onTryPlugin={async () => {}}
          />
        </AuthProvider>,
      );
    });
    expect(container.querySelector(".settings-account-panel")).not.toBeNull();
    expect(
      container.querySelector(".settings-page-sidebar, .settings-page-nav"),
    ).toBeNull();
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(".settings-page-back")!
        .click(),
    );
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("keeps the About identity without external links, onboarding or changelog", async () => {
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
    expect(container.textContent).toContain("PuTeng Game");
    expect(container.textContent).toContain("v0.0.0-test");
    expect(container.querySelector(".settings-about-logo")).not.toBeNull();
    expect(container.querySelector(".settings-about-links")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).not.toContain("GitHub");
    expect(container.textContent).not.toContain("Report an issue");
    expect(container.textContent).not.toContain("Reopen onboarding");
    expect(container.textContent).not.toContain("Changelog");
    expect(container.textContent).not.toContain("Secret changelog entry");
    expect(container.querySelector(".settings-changelog-panel")).toBeNull();
  });

  it.each(["web-search", "network"] as const)(
    "falls back to Account for the removed %s section",
    async (section) => {
      await act(async () => {
        root.render(
          <AuthProvider>
            <SettingsPage
              section={section}
              onBack={() => {}}
              onSectionChange={() => {}}
              onPluginChange={() => {}}
              onTryPlugin={async () => {}}
            />
          </AuthProvider>,
        );
      });
      expect(container.querySelector(".settings-account-panel")).not.toBeNull();
    },
  );
});
