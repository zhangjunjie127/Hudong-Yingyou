import { describe, expect, it } from "vitest";
import { inspectModel3D } from "../src/daemon/model3d-inspect.js";
import { model3DFixture } from "./model3d-fixture.js";

describe("imported GLB inspection", () => {
  it("reports geometry, texture, rig, and animation metadata", async () => {
    const glb = await model3DFixture({ textured: true, rigged: true, clips: ["Idle"] });

    await expect(inspectModel3D(glb)).resolves.toEqual({
      triangles: 1,
      textured: true,
      rigged: true,
      animations: ["Idle"],
    });
  });

  it("rejects invalid GLB data", async () => {
    await expect(inspectModel3D(Buffer.from("not a GLB"))).rejects.toThrow("Invalid GLB model");
  });
});
