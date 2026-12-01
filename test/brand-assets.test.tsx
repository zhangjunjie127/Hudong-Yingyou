import { readFile } from "node:fs/promises";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { OnboardingDemo } from "../src/renderer/onboarding-demo.js";

const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url));

describe("shared brand artwork", () => {
  it("uses a square white silhouette with a real transparent background", async () => {
    const { data, info } = await sharp(
      await read("src/shared/assets/brand-mark.png"),
    )
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 512, height: 512, channels: 4 });
    let transparent = 0;
    let opaque = 0;
    let nonWhite = 0;
    for (let offset = 0; offset < data.length; offset += 4) {
      if (data[offset + 3] === 0) transparent++;
      if (data[offset + 3] === 255) opaque++;
      if (
        data[offset + 3] &&
        (data[offset] !== 255 ||
          data[offset + 1] !== 255 ||
          data[offset + 2] !== 255)
      )
        nonWhite++;
    }
    expect(transparent).toBeGreaterThan(512 * 512 * 0.35);
    expect(opaque).toBeGreaterThan(512 * 512 * 0.2);
    expect(nonWhite).toBe(0);
    expect(data[3]).toBe(0);
    expect(data[data.length - 1]).toBe(0);
  });

  it("shares the same artwork across browser, desktop, and native workbench assets", async () => {
    const embedded = (await read("src/shared/assets/brand-mark.png")).toString(
      "base64",
    );
    for (const path of [
      "src/shared/assets/ohmygame-mark-v2.svg",
      "src/shared/assets/ohmygame-mark-dark-v2.svg",
      "build/logo.svg",
      "build/icon-windows.svg",
      "build/icon-macos.svg",
      "desktop/douyin-workbench/ui/studio.css",
    ]) {
      expect((await read(path)).toString(), path).toContain(
        `data:image/png;base64,${embedded}`,
      );
    }
    expect((await read("index.html")).toString()).toContain(
      'href="/src/shared/assets/favicon-black.png"',
    );
  });

  it("uses a separate black favicon without changing the white page logo or silhouette", async () => {
    const favicon = await sharp(
      await read("src/shared/assets/favicon-black.png"),
    ).raw().toBuffer({ resolveWithObject: true });
    const mark = await sharp(
      await read("src/shared/assets/brand-mark.png"),
    ).raw().toBuffer();
    expect(favicon.info).toMatchObject({ width: 512, height: 512, channels: 4 });
    let wrongColor = 0;
    let changedAlpha = 0;
    for (let offset = 0; offset < favicon.data.length; offset += 4) {
      if (favicon.data[offset] || favicon.data[offset + 1] || favicon.data[offset + 2]) wrongColor++;
      if (favicon.data[offset + 3] !== mark[offset + 3]) changedAlpha++;
    }
    expect(wrongColor).toBe(0);
    expect(changedAlpha).toBe(0);
  });

  it("shows the shared artwork instead of the old controller in onboarding", () => {
    const html = renderToStaticMarkup(<OnboardingDemo />);
    expect(html).toContain("PuTeng Game");
    expect(html).not.toContain("puteng game");
    expect(html).toContain('class="onboarding-demo-logo"');
    expect(html).toContain("ohmygame-mark-v2.svg");
    expect(html).not.toContain("onboarding-demo-logo-details");
    expect(html).not.toContain("<circle");
  });

  it("uses the exact product name in browser page titles", async () => {
    for (const path of ["index.html", "douyin-preview.html"]) {
      expect((await read(path)).toString()).toContain("<title>PuTeng Game</title>");
    }
  });

  it("includes correctly sized PNG frames in both platform icon containers", async () => {
    const ico = await read("build/icon.ico");
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(6);
    for (let i = 0; i < 6; i++) {
      const entry = 6 + i * 16;
      const size = ico[entry] || 256;
      const frame = ico.subarray(
        ico.readUInt32LE(entry + 12),
        ico.readUInt32LE(entry + 12) + ico.readUInt32LE(entry + 8),
      );
      expect(await sharp(frame).metadata()).toMatchObject({
        width: size,
        height: size,
      });
    }
    const icns = await read("build/icon.icns");
    expect(icns.toString("ascii", 0, 4)).toBe("icns");
    expect(icns.readUInt32BE(4)).toBe(icns.length);
    let offset = 8;
    for (const [type, size] of [
      ["ic07", 128],
      ["ic08", 256],
      ["ic09", 512],
      ["ic10", 1024],
    ] as const) {
      expect(icns.toString("ascii", offset, offset + 4)).toBe(type);
      const length = icns.readUInt32BE(offset + 4);
      expect(
        await sharp(icns.subarray(offset + 8, offset + length)).metadata(),
      ).toMatchObject({ width: size, height: size });
      offset += length;
    }
    expect(offset).toBe(icns.length);
  });
});
