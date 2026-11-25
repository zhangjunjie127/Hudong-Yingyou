import { randomInt } from "node:crypto";
import { open } from "node:fs/promises";
import { request } from "node:http";

const namesAllowed = /^[\p{L}\p{N}][\p{L}\p{N}._-]{1,31}$/u;
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
const [command, ...args] = process.argv.slice(2);
try {
  if (command === "generate") {
    const [file, ...names] = args;
    if (
      !file ||
      !names.length ||
      names.length > 24 ||
      names.some((n) => !namesAllowed.test(n)) ||
      new Set(names.map((n) => n.normalize("NFC").toLowerCase())).size !==
        names.length
    )
      throw new Error(
        "Usage: generate NEW.csv USERNAME [USERNAME ...] (up to 24)",
      );
    const rows = names.map(
      (name) =>
        name +
        "," +
        Array.from(
          { length: 18 },
          () => alphabet[randomInt(alphabet.length)],
        ).join(""),
    );
    const handle = await open(file, "wx", 0o600);
    try {
      await handle.writeFile("username,password\n" + rows.join("\n") + "\n");
      await handle.sync();
    } finally {
      await handle.close();
    }
    console.log(
      "Private credential file created for " + names.length + " accounts.",
    );
  } else if (command === "import" && args.length <= 1 && !process.stdin.isTTY) {
    const socketPath = args[0] ?? "/run/hudong-public/provision.sock";
    if (!socketPath.startsWith("/"))
      throw new Error("The operator socket must be an absolute file path.");
    let bytes = 0;
    const chunks = [];
    for await (const chunk of process.stdin) {
      bytes += chunk.length;
      if (bytes > 16384) throw new Error("The input is too large.");
      chunks.push(chunk);
    }
    const [header, ...lines] = Buffer.concat(chunks)
      .toString("utf8")
      .trimEnd()
      .split(/\r?\n/);
    if (header !== "username,password" || !lines.length || lines.length > 24)
      throw new Error("Expected a credential CSV from generate.");
    const accounts = lines.map((line) => {
      const cols = line.split(",");
      if (
        cols.length !== 2 ||
        !namesAllowed.test(cols[0]) ||
        !/^[A-Za-z0-9]{18}$/.test(cols[1])
      )
        throw new Error("Invalid generated CSV.");
      return { username: cols[0], password: cols[1] };
    });
    const body = JSON.stringify(accounts);
    const count = await new Promise((resolve, reject) => {
      const req = request(
        {
          socketPath,
          path: "/accounts",
          method: "POST",
          headers: {
            "content-type": "application/json",
            "content-length": Buffer.byteLength(body),
          },
        },
        (res) => {
          let response = "";
          res.setEncoding("utf8");
          res.on("data", (s) => {
            response += s;
          });
          res.on("error", reject);
          res.on("end", () => {
            try {
              const r = JSON.parse(response);
              if (res.statusCode !== 200 || r.count !== accounts.length)
                throw new Error(
                  "Provisioning rejected: " +
                    (typeof r.code === "string"
                      ? r.code
                      : "unexpected_response"),
                );
              resolve(r.count);
            } catch (e) {
              reject(e);
            }
          });
        },
      );
      req.setTimeout(30000, () =>
        req.destroy(new Error("Provisioning timed out; retry the same CSV.")),
      );
      req.on("error", reject);
      req.end(body);
    });
    console.log(count + " accounts are ready.");
  } else
    throw new Error(
      "Usage: generate NEW.csv USERNAME... | import [SOCKET] < NEW.csv",
    );
} catch (e) {
  console.error(
    e.code === "EEXIST"
      ? "Refusing to replace an existing credential file."
      : e.message,
  );
  process.exitCode = 1;
}
