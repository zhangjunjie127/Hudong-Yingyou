// @vitest-environment happy-dom
import { act } from "react";
import path from "node:path";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { t } from "../src/renderer/i18n.js";

const { auth } = vi.hoisted(() => ({
  auth: {
    state: {
      status: "signed-in",
      user: { name: "Test account", email: "test@example.com" },
    },
    openSignIn: vi.fn(),
  },
}));

vi.doMock(path.resolve("src/renderer/auth.tsx"), () => ({
  useAuth: () => auth,
}));
const { AppSidebar } = await import("../src/renderer/app-sidebar.js");

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  auth.state.status = "signed-in";
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function renderMenu() {
  const onNavigate = vi.fn();
  await act(async () =>
    root.render(<AppSidebar active="projects" onNavigate={onNavigate} />),
  );
  const trigger = container.querySelector<HTMLButtonElement>(
    '[aria-haspopup="menu"]',
  )!;
  await act(async () => trigger.click());
  return { onNavigate, trigger };
}

it("opens only the latest three settings directly from the account name and avatar", async () => {
  const { trigger } = await renderMenu();
  expect(
    [...container.querySelectorAll("nav .home-nav-item")].map(
      (item) => item.textContent,
    ),
  ).toEqual([
    t("sidebar.projects"),
    t("sidebar.library"),
    t("projectType.interactive-story"),
  ]);
  expect(container.querySelector(".home-nav-icon-home")).toBeNull();
  expect(container.querySelector(".home-sidebar-brand span")?.textContent).toBe("PuTeng Game");
  expect(container.querySelector(".home-sidebar-brand img")?.getAttribute("alt")).toBe("PuTeng Game");
  expect(trigger.querySelector(".home-sidebar-avatar")).not.toBeNull();
  expect(trigger.textContent).toContain("Test account");
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  const menu = container.querySelector('[role="menu"]')!;
  expect(menu.id).toBe(trigger.getAttribute("aria-controls"));
  expect(
    [...menu.querySelectorAll('[role="menuitem"]')].map(
      (item) => item.textContent,
    ),
  ).toEqual(
    (["account", "settings", "about"] as const).map((section) =>
      t(`settings.nav.${section}`),
    ),
  );
  expect(container.querySelector(".home-sidebar-account-menu")).toBeNull();
  expect(container.querySelector(".home-sidebar-sign-out")).not.toBeNull();
  expect(menu.textContent).not.toBe(t("common.settings"));
});

it.each(["account", "appearance", "about"])(
  "navigates directly to the %s page",
  async (section) => {
    const { onNavigate } = await renderMenu();
    const sections = ["account", "appearance", "about"];
    await act(async () =>
      container
        .querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
        [sections.indexOf(section)]!.click(),
    );
    expect(onNavigate).toHaveBeenCalledWith({ page: "settings", section });
    expect(container.querySelector('[role="menu"]')).toBeNull();
  },
);

it("supports arrow keys, Home/End, and Escape with focus returned to the avatar", async () => {
  const { trigger } = await renderMenu();
  const items =
    container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
  expect(document.activeElement).toBe(items[0]);
  const press = async (key: string) => {
    await act(async () =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true }),
      ),
    );
  };
  await press("ArrowUp");
  expect(document.activeElement).toBe(items[2]);
  await press("ArrowDown");
  expect(document.activeElement).toBe(items[0]);
  await press("End");
  expect(document.activeElement).toBe(items[2]);
  await press("Home");
  expect(document.activeElement).toBe(items[0]);
  await press("Escape");
  expect(container.querySelector('[role="menu"]')).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

it("dismisses the menu on outside pointer input or when focus leaves", async () => {
  const { trigger } = await renderMenu();
  await act(async () =>
    document.body.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true }),
    ),
  );
  expect(container.querySelector('[role="menu"]')).toBeNull();
  await act(async () => trigger.click());
  await act(async () =>
    container.querySelector<HTMLButtonElement>(".home-nav-item")!.focus(),
  );
  expect(container.querySelector('[role="menu"]')).toBeNull();
});

it("retains settings access from the application menu when signed out", async () => {
  auth.state.status = "signed-out";
  const { onNavigate } = await renderMenu();
  expect(container.querySelectorAll('[role="menuitem"]')).toHaveLength(3);
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[role="menuitem"]')!.click(),
  );
  expect(onNavigate).toHaveBeenCalledWith({
    page: "settings",
    section: "account",
  });
});
