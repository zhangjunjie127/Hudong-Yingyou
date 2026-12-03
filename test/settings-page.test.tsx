// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, LocalTenantAuthProvider } from "../src/renderer/auth.js";
import { SettingsPage } from "../src/renderer/settings-page.js";
import { t } from "../src/renderer/i18n.js";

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

  it("submits local-tenant display name and password updates and handles validation errors", async () => {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/local-auth/session")) {
        return Response.json({
          user: { id: "user-1", name: "Editor 01" },
          accountMode: "manual",
        });
      }
      if (url.endsWith("/account/profile")) {
        const body = JSON.parse(String(init?.body)) as { name: string };
        return Response.json({ user: { id: "user-1", name: body.name.trim() } });
      }
      if (url.endsWith("/account/password")) {
        const body = JSON.parse(String(init?.body)) as { currentPassword: string };
        if (body.currentPassword === "wrong") {
          return Response.json({ code: "invalid_current_password" }, { status: 400 });
        }
        return Response.json({ user: { id: "user-1", name: "Renamed Editor" } });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      root.render(
        <LocalTenantAuthProvider>
          <SettingsPage
            section="account"
            onBack={() => {}}
            onSectionChange={() => {}}
            onPluginChange={() => {}}
            onTryPlugin={async () => {}}
          />
        </LocalTenantAuthProvider>,
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const forms = [...container.querySelectorAll<HTMLFormElement>(".settings-account-form")];
    expect(forms).toHaveLength(2);
    const nameInput = forms[0]!.querySelector("input")!;
    const setValue = (el: HTMLInputElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };

    await act(async () => setValue(nameInput, "Renamed Editor"));
    await act(async () => {
      forms[0]!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.querySelector(".settings-success")?.textContent).toBe(t("settings.account.nameSaved"));
    expect(container.querySelector(".settings-account-copy strong")?.textContent).toBe("Renamed Editor");

    const [currInput, newInput, confirmInput] = [...forms[1]!.querySelectorAll("input")];
    await act(async () => {
      setValue(currInput!, "wrong");
      setValue(newInput!, "new-secret-1");
      setValue(confirmInput!, "new-secret-2");
    });
    await act(async () => {
      forms[1]!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.querySelector(".settings-error")?.textContent).toBe(t("settings.account.passwordMismatch"));

    await act(async () => setValue(confirmInput!, "new-secret-1"));
    await act(async () => {
      forms[1]!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.querySelector(".settings-error")?.textContent).toBe(t("settings.account.currentPasswordIncorrect"));

    await act(async () => setValue(currInput!, "correct"));
    await act(async () => {
      forms[1]!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.querySelector(".settings-success")?.textContent).toBe(t("settings.account.passwordSaved"));
    expect(currInput!.value).toBe("");
    expect(newInput!.value).toBe("");
    expect(confirmInput!.value).toBe("");
  });
});
