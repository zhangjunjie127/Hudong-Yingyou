import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export function eggAccounts(root: string, request = fetch) {
  const dir = path.join(root, "eggapi");
  const file = (id: string) => path.join(dir, id + ".key");
  async function read(id: string) {
    try {
      return await readFile(file(id), "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw e;
    }
  }
  return {
    read,
    async update(id: string, input: Record<string, unknown>) {
      if (input.remove === true) {
        await rm(file(id), { force: true });
        return 200;
      }
      const key = input.apiKey;
      if (typeof key !== "string" || !/^egg_[A-Za-z0-9_-]{8,512}$/.test(key))
        return 400;
      const response = await request("https://api.eggapi.ai/v1/usage/key", {
        headers: { authorization: "Bearer " + key },
        signal: AbortSignal.timeout(12000),
        redirect: "error",
      });
      if (!response.ok) {
        await response.body?.cancel();
        return [401, 403].includes(response.status) ? 400 : 502;
      }
      const usage = await response.json();
      if (!usage || typeof usage !== "object" || usage.error) return 502;
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const temp = file(id) + "." + randomUUID();
      try {
        await writeFile(temp, key, { flag: "wx", mode: 0o600 });
        await rename(temp, file(id));
      } finally {
        await rm(temp, { force: true });
      }
      return 200;
    },
  };
}
