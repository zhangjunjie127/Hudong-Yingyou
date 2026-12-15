import { vi } from "vitest";

/** happy-dom has no Vite server to serve the player's bundled fonts. */
export function stubPlayerFontRequests() {
  vi.stubGlobal("fetch", async (url: string) => {
    if (!url.endsWith(".woff2")) throw new Error(`Unexpected request: ${url}`);
    return new Response("wOF2", { headers: { "Content-Type": "font/woff2" } });
  });
}
