import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, expect, vi } from "vitest";
import { eggAccounts } from "../src/daemon/eggapi-account.js";

test("EggAPI verifies before replacing a private account key", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "egg-key-"));
  try {
    const request = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ usage: 0 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    const store = eggAccounts(root, request);
    expect(await store.update("a", { apiKey: "egg_fixtureOne" })).toBe(200);
    expect(request).toHaveBeenCalledWith(
      "https://api.eggapi.ai/v1/usage/key",
      expect.objectContaining({
        redirect: "error",
        headers: { authorization: "Bearer egg_fixtureOne" },
      }),
    );
    expect((await stat(path.join(root, "eggapi/a.key"))).mode & 0o777).toBe(
      0o600,
    );
    expect(await store.read("b")).toBeUndefined();
    expect(await store.update("a", { apiKey: "egg_fixtureTwo" })).toBe(400);
    expect(await store.read("a")).toBe("egg_fixtureOne");
    expect(await store.update("a", { remove: true })).toBe(200);
    expect(await store.read("a")).toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
