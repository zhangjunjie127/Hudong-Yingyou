import { describe, expect, it } from "vitest";
import { defaultProjectName, PROJECT_TYPES, projectTypeLabel } from "../src/renderer/project-types.js";

describe("project types", () => {
  it("keeps the shared labels and display order", () => {
    expect(PROJECT_TYPES).toEqual([
      { label: "互动故事", value: "interactive-story" },
    ]);
  });

  it("provides labels and default names", () => {
    expect(projectTypeLabel("interactive-story")).toBe("互动故事");
    expect(defaultProjectName("interactive-story")).toBe("Untitled story");
    expect(defaultProjectName("web-game")).toBe("Untitled project");
  });
});
