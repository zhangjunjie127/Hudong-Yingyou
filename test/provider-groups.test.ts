import { describe, expect, it } from "vitest";
import type { ProviderSummary } from "../src/shared/contracts.js";
import { groupProviders } from "../src/renderer/provider-groups.js";

const summary = (
  id: string,
  overrides: Partial<ProviderSummary> = {},
): ProviderSummary => ({
  id,
  name: id,
  configured: false,
  capabilities: ["language"],
  status: "not_configured",
  methods: [],
  ...overrides,
});
const ids = (providers: ProviderSummary[]) =>
  providers.map((provider) => provider.id);
const predicates = {
  isConnected: (provider: ProviderSummary) => provider.status === "connected",
  isLocal: (provider: ProviderSummary) => provider.preset === "ollama",
};

describe("provider groups", () => {
  it("puts every working connection first, including free cloud and local services", () => {
    const groups = groupProviders(
      [
        summary("cerebras"),
        summary("custom:gateway", { status: "connected" }),
        summary("custom:ollama", { preset: "ollama", status: "connected" }),
        summary("anthropic", { status: "connected" }),
      ],
      predicates,
    );
    expect(ids(groups.connected)).toEqual([
      "custom:gateway",
      "custom:ollama",
      "anthropic",
    ]);
    expect(groups.local).toEqual([]);
    expect(ids(groups.more)).toEqual(["cerebras"]);
  });

  it("offers unconnected free, popular, and local providers in their own groups", () => {
    const groups = groupProviders(
      [
        summary("cerebras"),
        summary("openrouter"),
        summary("custom:ollama", { preset: "ollama" }),
        summary("deepseek"),
        summary("openai"),
      ],
      predicates,
    );
    expect(ids(groups.popular)).toEqual([
      "openai",
      "openrouter",
      "deepseek",
    ]);
    expect(ids(groups.local)).toEqual(["custom:ollama"]);
    expect(ids(groups.more)).toEqual(["cerebras"]);
  });
});
