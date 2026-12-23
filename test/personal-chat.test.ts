import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { personalChat } from "../src/daemon/personal-chat.js";

test("personal keys are private to the gateway and can be rotated and removed", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "personal-chat-"));
  try {
    const chat = personalChat(root);
    const input = {
      baseUrl: "https://example.org/v1/chat/completions",
      model: "org/test",
      apiKey: "fixture-secret",
    };
    await chat.save("a", input);
    expect(
      (await stat(path.join(root, "personal-chat/a.json"))).mode & 0o777,
    ).toBe(0o600);
    expect(await chat.status("a")).toEqual({
      baseUrl: "https://example.org/v1",
      model: "org/test",
    });
    expect(await chat.providers("b")).toEqual([]);
    const [provider] = await personalChat(root).providers("a");
    expect(provider?.manifest.models[0]?.id).toBe(input.model);
    expect(JSON.stringify(provider?.manifest)).not.toMatch(
      /fixture-secret|example.org/,
    );
    for (const baseUrl of [
      "http://example.org",
      "https://localhost",
      "https://127.1",
      "https://[::1]",
      "https://a:b@example.org",
      "https://example.org:8443",
    ]) {
      await expect(chat.save("a", { ...input, baseUrl })).rejects.toThrow();
    }
    await chat.save("a", { ...input, apiKey: "rotated" });
    expect((await chat.providers("a"))[0]?.apiKey).toBe("rotated");
    await chat.save("a", { remove: true });
    expect(await chat.providers("a")).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("model lookup uses the secure alias, strips metadata and never follows redirects", async () => {
  const { discoverChat } = await import("../src/daemon/personal-chat.js");
  const { vi } = await import("vitest");
  vi.stubEnv("HUDONG_CHAT_LEGACY_BASE", "http://192.0.2.1:8317/v1");
  vi.stubEnv("HUDONG_CHAT_SECURE_BASE", "https://example.org/v1");
  try {
    const request = vi.fn(async (_url: unknown, _init?: unknown) =>
      Response.json({
        data: [
          { id: "chat", secret: "private" },
          { id: "chat" },
          { id: "gpt-image-2.6" },
          { id: "bad id" },
        ],
      }),
    );
    const result = await discoverChat(
      { baseUrl: "http://192.0.2.1:8317/v1/", apiKey: "fixture" },
      request as unknown as typeof fetch,
    );
    expect(result).toEqual({ status: 200, models: ["chat"] });
    expect(request).toHaveBeenCalledWith(
      "https://example.org/v1/models",
      expect.objectContaining({
        redirect: "error",
        headers: { authorization: "Bearer fixture" },
      }),
    );
  } finally {
    vi.unstubAllEnvs();
  }
});
