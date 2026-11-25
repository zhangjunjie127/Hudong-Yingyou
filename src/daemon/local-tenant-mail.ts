import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { createTransport } from "nodemailer";

export type LocalTenantEmailSender = (
  email: string,
  code: string,
) => Promise<void>;

/** Read one configured SMTP source. No other keys from a shared file enter process.env. */
export async function loadLocalTenantEmailSender(
  env: NodeJS.ProcessEnv,
): Promise<LocalTenantEmailSender | undefined> {
  const shared = env.HUDONG_SMTP_ENV_FILE?.trim();
  let source = env;
  if (shared) {
    try {
      source = parseEnv(await readFile(shared, "utf8"));
    } catch {
      throw new Error("Could not read the shared SMTP configuration file.");
    }
  }
  const host = source.SMTP_HOST?.trim();
  const user = source.SMTP_USER?.trim();
  const pass = source.SMTP_PASS;
  const from = source.MAIL_FROM?.trim();
  if (
    !shared &&
    !host &&
    !user &&
    !pass &&
    !from &&
    !source.SMTP_PORT &&
    !source.SMTP_SECURE
  )
    return undefined;
  const port = Number(source.SMTP_PORT?.trim() || "587");
  const secureValue = source.SMTP_SECURE?.trim().toLowerCase();
  if (
    !host ||
    !user ||
    !pass?.trim() ||
    !from ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    (secureValue && !["1", "0", "true", "false"].includes(secureValue))
  ) {
    throw new Error("The SMTP configuration is incomplete or invalid.");
  }
  const secure = secureValue
    ? secureValue === "1" || secureValue === "true"
    : port === 465;
  const transport = createTransport(
    {
      host,
      port,
      secure,
      requireTLS: !secure,
      auth: { user, pass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      logger: false,
      debug: false,
    },
    { from, disableFileAccess: true, disableUrlAccess: true },
  );
  return async (email, code) => {
    const result = await transport.sendMail({
      to: email,
      subject: "互动影游 · 邮箱验证码",
      text: `你的互动影游邮箱验证码：${code}\n\n验证码 10 分钟内有效。`,
    });
    if (!result.accepted.length)
      throw new Error("The mail server did not accept the recipient.");
  };
}
