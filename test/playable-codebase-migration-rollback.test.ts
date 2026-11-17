import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  createNodeCodebase,
  openNodeCodebaseDetail,
} from "../src/daemon/playable-codebase.js";
import { createStarterCodebaseWithScene } from "./playable-fixture.js";

const migration = vi.hoisted(() => ({ failVersionCommit: false }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    rename: async (source: string, destination: string) => {
      if (
        migration.failVersionCommit &&
        destination
          .replaceAll("\\", "/")
          .endsWith("schemas/project-style.version.json")
      )
        throw new Error("Injected migration commit failure");
      return actual.rename(source, destination);
    },
  };
});

const roots: string[] = [];

afterEach(async () => {
  migration.failVersionCommit = false;
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

it("restores the shared backdrop helper when an older project migration fails", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "playable-migration-"));
  roots.push(root);
  await createNodeCodebase(
    root,
    createStarterCodebaseWithScene("Rollback", { width: 1280, height: 720 }),
  );

  const helperPath = path.join(root, "shared/style/components.js");
  const originalHelper = await readFile(helperPath, "utf8");
  const legacyHelper = originalHelper
    .replace(
      "A video plays once with sound and stops on its last frame.",
      'A video plays once with sound and stops on its last frame by default;\n * set data-loop="true" on the backdrop to loop it.',
    )
    .replace(
      "video.playsInline = true;",
      'video.playsInline = true;\n  video.loop = backdrop.getAttribute("data-loop") === "true";',
    );
  await writeFile(helperPath, legacyHelper);
  const graph = JSON.parse(
    await readFile(path.join(root, "graph.json"), "utf8"),
  ) as { nodes: { source: { html: string } }[] };
  const scenePath = path.join(root, graph.nodes[0]!.source.html);
  const originalScene = await readFile(scenePath, "utf8");
  const legacyScene = originalScene
    .replace('data-media="backdrop"', 'data-media="backdrop" data-loop="true"')
    .replace(
      "</main>",
      '  <button data-putenggame-motion-press-effect="green-particle-burst">Go</button>\n</main>',
    );
  await writeFile(scenePath, legacyScene);
  await writeFile(
    path.join(root, "schemas/project-style.version.json"),
    '{\n  "version": 3\n}\n',
  );

  migration.failVersionCommit = true;
  await expect(openNodeCodebaseDetail(root)).rejects.toThrow(
    "Injected migration commit failure",
  );

  expect(await readFile(helperPath, "utf8")).toBe(legacyHelper);
  expect(await readFile(scenePath, "utf8")).toBe(legacyScene);
});
