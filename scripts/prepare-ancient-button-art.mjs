import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

// The first button in the approved concept keeps its center free of symbols.
const source = path.resolve("output/imagegen/古风按钮效果图-浅色鎏金.png");
const output = path.resolve("public/ancient-button-art");
const image = await readFile(source);
const { data, info } = await sharp(image)
  .extract({ left: 103, top: 42, width: 1108, height: 190 })
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });

for (let i = 0; i < data.length; i += 4) {
  const brightness = Math.max(data[i], data[i + 1], data[i + 2]);
  data[i + 3] = Math.round(Math.max(0, Math.min(1, (brightness - 48) / 46)) * 255);
}

await mkdir(output, { recursive: true });
const art = {};
for (const [state, brightness] of Object.entries({
  default: 1,
  focus: 1.08,
  pressed: 0.9,
})) {
  const png = await sharp(data, { raw: info })
    .resize(512, 88, { fit: "fill" })
    .modulate({ brightness })
    .png()
    .toBuffer();
  await writeFile(path.join(output, `${state}.png`), png);
  art[state] = `data:image/png;base64,${png.toString("base64")}`;
}
await writeFile(
  path.resolve("src/shared/ancient-button-art.generated.ts"),
  `// Generated from the approved ancient button concept by scripts/prepare-ancient-button-art.mjs.\n` +
    `export const ANCIENT_BUTTON_ART = ${JSON.stringify(art)} as const;\n`,
);
