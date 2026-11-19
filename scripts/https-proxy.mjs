import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";

/**
 * Serves the browser edition over HTTPS so a LAN or domain address is a secure
 * context: folder picking, clipboard and crypto.randomUUID need one. The dev
 * server keeps listening on loopback; this only terminates TLS in front of it.
 *
 * HTTPS_PORT, HTTPS_CERT, HTTPS_KEY and HTTPS_TARGET configure it.
 */

const port = Number(process.env.HTTPS_PORT ?? 443);
const certPath = process.env.HTTPS_CERT;
const keyPath = process.env.HTTPS_KEY;
const [targetHost, targetPort] = (process.env.HTTPS_TARGET ?? "127.0.0.1:43120").split(":");
if (!certPath || !keyPath) throw new Error("Set HTTPS_CERT and HTTPS_KEY to the certificate and key paths");

const server = https.createServer(
  { cert: readFileSync(certPath), key: readFileSync(keyPath) },
  (request, response) => {
    const upstream = http.request(
      {
        host: targetHost,
        port: Number(targetPort),
        method: request.method,
        path: request.url,
        headers: { ...request.headers, "x-forwarded-proto": "https", "x-forwarded-for": request.socket.remoteAddress ?? "" },
      },
      (upstreamResponse) => {
        response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers);
        upstreamResponse.pipe(response);
      },
    );
    upstream.on("error", (error) => {
      if (!response.headersSent) response.writeHead(502, { "content-type": "text/plain" });
      response.end(`Upstream error: ${error.message}`);
    });
    request.pipe(upstream);
  },
);

// Vite's hot reload and the daemon's event stream both upgrade to WebSocket.
server.on("upgrade", (request, socket, head) => {
  const upstream = net.connect(Number(targetPort), targetHost, () => {
    const headers = Object.entries(request.headers)
      .filter(([name]) => name.toLowerCase() !== "connection" && name.toLowerCase() !== "upgrade")
      .map(([name, value]) => `${name}: ${value}`)
      .join("\r\n");
    upstream.write(
      `${request.method} ${request.url} HTTP/1.1\r\n${headers}\r\nConnection: Upgrade\r\nUpgrade: ${request.headers.upgrade}\r\n\r\n`,
    );
    if (head?.length) upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
});

const host = process.env.HTTPS_HOST ?? "0.0.0.0";
server.listen(port, host, () => {
  console.log(`https proxy listening on ${host}:${port} -> ${targetHost}:${targetPort}`);
});
