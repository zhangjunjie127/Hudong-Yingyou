import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import type { Model3DMetadata } from "../shared/contracts.js";

export async function inspectModel3D(bytes: Buffer): Promise<Model3DMetadata> {
  try {
    const document = await new NodeIO().registerExtensions(ALL_EXTENSIONS).readBinary(bytes);
    const root = document.getRoot();
    let triangles = 0;
    for (const mesh of root.listMeshes()) for (const primitive of mesh.listPrimitives()) {
      const count = primitive.getIndices()?.getCount() ?? primitive.getAttribute("POSITION")?.getCount() ?? 0;
      const mode = primitive.getMode();
      if (mode === 4) triangles += Math.floor(count / 3);
      else if (mode === 5 || mode === 6) triangles += Math.max(0, count - 2);
    }
    if (!triangles) throw new Error("Model has no triangle geometry");
    return { triangles, textured: root.listTextures().length > 0, rigged: root.listSkins().length > 0, animations: root.listAnimations().map((clip) => clip.getName()) };
  } catch (cause) {
    throw new Error(`Invalid GLB model: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
  }
}
