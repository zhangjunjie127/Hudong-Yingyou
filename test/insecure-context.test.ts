import { afterEach, describe, expect, it, vi } from "vitest";
import { installInsecureContextFallbacks } from "../src/renderer/insecure-context.js";

const fill = <T extends Uint8Array>(bytes: T): T => {
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = index * 7;
  return bytes;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("installInsecureContextFallbacks", () => {
  it("adds crypto.randomUUID when the page is served over plain HTTP", () => {
    vi.stubGlobal("crypto", { getRandomValues: fill });
    installInsecureContextFallbacks();
    const id = (globalThis.crypto as unknown as { randomUUID: () => string }).randomUUID();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("keeps a randomUUID the browser already provides", () => {
    const existing = vi.fn(() => "existing-id");
    vi.stubGlobal("crypto", { randomUUID: existing, getRandomValues: fill });
    installInsecureContextFallbacks();
    expect((globalThis.crypto as unknown as { randomUUID: () => string }).randomUUID()).toBe("existing-id");
    expect(existing).toHaveBeenCalled();
  });
});
