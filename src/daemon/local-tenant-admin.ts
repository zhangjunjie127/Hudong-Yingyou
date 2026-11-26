import http from "node:http";
import path from "node:path";
import { chmod, lstat } from "node:fs/promises";
import { once } from "node:events";
import {
  LocalTenantRegistrationError,
  type LocalTenantAccounts,
} from "./local-tenant-accounts.js";

/** No TCP listener. Only the gateway's OS user (or root) can enter the operator directory. */
export async function startTenantAdmin(
  socketPath: string,
  accounts: LocalTenantAccounts,
) {
  if (!path.isAbsolute(socketPath))
    throw new Error("The operator socket needs an absolute path.");
  const directory = await lstat(path.dirname(socketPath));
  if (
    !directory.isDirectory() ||
    directory.mode & 0o077 ||
    directory.uid !== process.getuid?.()
  )
    throw new Error(
      "The operator socket needs a private directory owned by the gateway user.",
    );
  // Refuse stale or live sockets instead of unlinking another running gateway.
  const server = http.createServer(
    { requestTimeout: 10000, headersTimeout: 8000 },
    (req, res) => {
      const reply = (status: number, body: object) => {
        res.writeHead(status, {
          "content-type": "application/json",
          "cache-control": "no-store",
        });
        res.end(JSON.stringify(body));
      };
      void (async () => {
        if (
          req.method !== "POST" ||
          req.url !== "/accounts" ||
          req.headers["content-type"] !== "application/json"
        )
          return reply(404, { code: "not_found" });
        const chunks: Buffer[] = [];
        let bytes = 0;
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes > 16 * 1024) return reply(413, { code: "too_large" });
          chunks.push(Buffer.from(chunk));
        }
        let rows: unknown;
        try {
          rows = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
          return reply(400, { code: "invalid_batch" });
        }
        const count = await accounts.provisionManual(rows);
        reply(200, { count });
      })().catch((error: unknown) =>
        reply(
          error instanceof LocalTenantRegistrationError ? error.status : 500,
          {
            code:
              error instanceof LocalTenantRegistrationError
                ? error.code
                : "provision_failed",
          },
        ),
      );
    },
  );
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(socketPath, () => {
      server.off("error", reject);
      resolve();
    });
  });
  try {
    await chmod(socketPath, 0o600);
  } catch (e) {
    server.close();
    throw e;
  }
  return {
    async close() {
      const closed = once(server, "close");
      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
}
