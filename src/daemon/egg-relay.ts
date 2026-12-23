import Fastify from "fastify";
import { chmod } from "node:fs/promises";
import { EggError, generateEgg, type EggInput } from "./egg-media.js";

export async function startEggRelay(
  socket: string,
  key: () => Promise<string | undefined>,
  request = fetch,
) {
  const app = Fastify({
    logger: false,
    bodyLimit: 64 * 1024 * 1024,
    forceCloseConnections: true,
  });
  let active = 0;
  app.get("/", async () => ({ configured: !!(await key()) }));
  app.post<{ Body: EggInput }>("/", async (req, reply) => {
    const secret = await key();
    if (!secret) return reply.code(409).send("Configure EggAPI in Settings.");
    if (active >= 3)
      return reply.code(429).send("Too many concurrent EggAPI jobs.");
    const controller = new AbortController();
    reply.raw.once("close", () => controller.abort());
    active++;
    try {
      const { bytes, id } = await generateEgg(
        req.body,
        secret,
        AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(30 * 60 * 1000),
        ]),
        request,
      );
      return reply
        .header("x-task-id", id)
        .type("application/octet-stream")
        .send(bytes);
    } catch (e) {
      return reply
        .code(502)
        .send(
          e instanceof EggError
            ? e.message
            : "EggAPI request failed or timed out.",
        );
    } finally {
      active--;
    }
  });
  await app.listen({ path: socket });
  await chmod(socket, 0o600);
  return () => app.close();
}
