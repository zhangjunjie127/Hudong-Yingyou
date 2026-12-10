import { describe, expect, it } from "vitest";
import { conversationHash, DEFAULT_SETTINGS_SECTION, parseAppRoute, playtestHash, pluginHash, pluginBuilderHash, projectHash, projectsHash, settingsHash, sidebarHash } from "../src/renderer/routes.js";

describe("renderer routes", () => {
  it("uses Interactive Story as the default route", () => {
    expect(parseAppRoute("")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/home")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/unknown")).toEqual({ page: "interactive-story" });
    for (const page of ["projects", "library", "interactive-story"] as const) {
      expect(parseAppRoute(`#/${page}`)).toEqual({ page });
      expect(sidebarHash(page)).toBe(`#/${page}`);
    }
    expect(parseAppRoute("#/community/games")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/general")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/web-game")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/godot")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/asset-canvas")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/tools")).toEqual({ page: "interactive-story" });
  });

  it("opens a Studio's project list with its type selected", () => {
    for (const type of ["general", "web-game", "interactive-story", "godot-game", "asset-canvas"] as const) {
      expect(parseAppRoute(projectsHash({ projectType: type }))).toEqual({ page: "projects", projectType: type });
    }
    expect(parseAppRoute(projectsHash())).toEqual({ page: "projects" });
    expect(parseAppRoute("#/projects?type=missing")).toEqual({ page: "projects" });
    expect(parseAppRoute("#/projects?type=%")).toEqual({ page: "projects" });
  });

  it("restores project searches and sorting from the list address", () => {
    const hash = projectsHash({ projectType: "web-game", query: "花园 & Forest?", sort: "name" });
    expect(parseAppRoute(hash)).toEqual({ page: "projects", projectType: "web-game", query: "花园 & Forest?", sort: "name" });
    expect(projectsHash({ query: "", sort: "updated" })).toBe("#/projects");
    expect(parseAppRoute("#/projects?type=missing&q=Garden&sort=missing")).toEqual({ page: "projects", query: "Garden" });
    expect(parseAppRoute("#/projects?q=&sort=updated")).toEqual({ page: "projects" });
  });

  it("opens plugins within Settings and keeps legacy links working", () => {
    expect(pluginHash("personal:game tools")).toBe("#/settings/plugins/personal%3Agame%20tools");
    expect(parseAppRoute(pluginHash("personal:game tools"))).toEqual({ page: "settings", section: "plugins", pluginId: "personal:game tools" });
    expect(parseAppRoute("#/plugins/personal%3Agame%20tools")).toEqual({ page: "settings", section: "plugins", pluginId: "personal:game tools" });
    expect(parseAppRoute("#/plugins")).toEqual({ page: "settings", section: "plugins" });
    expect(parseAppRoute("#/plugins/%")).toEqual({ page: "settings", section: "plugins" });
    expect(parseAppRoute("#/settings/plugins/%")).toEqual({ page: "settings", section: "plugins" });
    expect(parseAppRoute("#/plugins/id/extra")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/settings/plugins/id/extra")).toEqual({ page: "interactive-story" });
  });

  it("restores a builder workspace without treating it as a plugin or game project", () => {
    const sessionId = "1bf8dbe0-438a-488a-b8ec-299829c79561";
    expect(parseAppRoute(pluginBuilderHash(sessionId))).toEqual({ page: "plugin-builder", sessionId });
    expect(parseAppRoute("#/plugins/builder/%")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute(`${pluginBuilderHash(sessionId)}/extra`)).toEqual({ page: "interactive-story" });
  });

  it("parses and formats project routes", () => {
    expect(parseAppRoute("#/projects/project%201")).toEqual({ page: "project", projectId: "project 1" });
    expect(parseAppRoute("#/projects/project%201/conversations/chat%201")).toEqual({
      page: "project",
      projectId: "project 1",
      conversationId: "chat 1",
    });
    expect(projectHash("project 1")).toBe("#/projects/project%201");
    expect(conversationHash("project 1", "chat 1")).toBe("#/projects/project%201/conversations/chat%201");
  });

  it("keeps the design view when opening a project or its conversation directly", () => {
    expect(parseAppRoute(projectHash("project 1", "design"))).toEqual({ page: "project", projectId: "project 1", view: "design" });
    expect(parseAppRoute(conversationHash("project 1", "chat 1", "design"))).toEqual({ page: "project", projectId: "project 1", conversationId: "chat 1", view: "design" });
  });

  it("parses and formats Settings routes", () => {
    expect(DEFAULT_SETTINGS_SECTION).toBe("account");
    expect(parseAppRoute("#/settings")).toEqual({ page: "settings", section: "account" });
    for (const section of ["account", "billing", "appearance", "providers", "agents", "web-search", "network", "plugins", "about"] as const) {
      expect(parseAppRoute(`#/settings/${section}`)).toEqual({ page: "settings", section });
      expect(settingsHash(section)).toBe(`#/settings/${section}`);
    }
    expect(parseAppRoute("#/settings/connections")).toEqual({ page: "settings", section: "plugins" });
    expect(parseAppRoute("#/settings/usage")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/settings/plans")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/settings/unknown")).toEqual({ page: "interactive-story" });
  });

  it("parses and formats playtest routes", () => {
    expect(parseAppRoute("#/playtest/project%201")).toEqual({ page: "playtest", projectId: "project 1" });
    expect(playtestHash("project 1")).toBe("#/playtest/project%201");
    const hash = playtestHash("project 1", "chat/一");
    expect(parseAppRoute(hash)).toEqual({ page: "playtest", projectId: "project 1", conversationId: "chat/一" });
    expect(parseAppRoute("#/playtest/project/conversations/%")).toEqual({ page: "interactive-story" });
  });

  it("parses the Node thumbnail route", () => {
    expect(parseAppRoute("#/thumbnail/project%201/night.carriage")).toEqual({
      page: "thumbnail",
      projectId: "project 1",
      nodeId: "night.carriage",
    });
    expect(parseAppRoute("#/thumbnail/project/")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/thumbnail/%/node")).toEqual({ page: "interactive-story" });
  });

  it("rejects malformed project routes", () => {
    expect(parseAppRoute("#/projects/")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/projects/one/more")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/projects/one/conversations/")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/projects/%")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/games/")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/games/%")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/games")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/assets")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/playtest/project/extra")).toEqual({ page: "interactive-story" });
    expect(parseAppRoute("#/playtest/%")).toEqual({ page: "interactive-story" });
  });
});
