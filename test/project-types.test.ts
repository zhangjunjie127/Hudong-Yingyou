import { describe, expect, it } from "vitest";
import { defaultProjectName, PROJECT_TYPES, projectTypeLabel } from "../src/renderer/project-types.js";
import { t } from "../src/renderer/i18n.js";

describe("project types", () => {
  it("keeps the shared labels and display order", () => {
    expect(PROJECT_TYPES).toEqual([
      { label: "Interactive Story", value: "interactive-story" },
    ]);
    expect(t("projectType.interactive-story", { lng: "zh-CN" })).toBe("互动故事");
  });

  it("provides labels and default names", () => {
    expect(projectTypeLabel("interactive-story")).toBe("Interactive Story");
    expect(defaultProjectName("interactive-story")).toBe("Untitled story");
    expect(defaultProjectName("web-game")).toBe("Untitled project");
  });
});
