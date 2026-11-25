import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  LOCAL_TENANT_LOGIN_MAX,
  LOCAL_TENANT_PASSWORD_MAX,
  LOCAL_TENANT_PASSWORD_MIN,
  LOCAL_TENANT_USERNAME_MAX,
  LOCAL_TENANT_USERNAME_MIN,
} from "../shared/local-tenant.js";

export interface LocalTenantAccount {
  id: string;
  username: string;
  email?: string;
  verifiedEmail?: string;
  name: string;
  salt: string;
  hash: string;
}

const MAX_ACCOUNTS = 24;
const CONTROL_CHARACTERS = /\p{C}/u;

export class LocalTenantRegistrationError extends Error {
  constructor(
    readonly code:
      | "invalid_username"
      | "invalid_password"
      | "username_taken"
      | "email_taken"
      | "account_limit",
    readonly status: 400 | 409,
    message: string,
  ) {
    super(message);
  }
}

export class LocalTenantAccounts {
  readonly #byUsername: Map<string, LocalTenantAccount>;
  #writes = Promise.resolve();

  private constructor(
    private readonly file: string,
    accounts: LocalTenantAccount[],
  ) {
    this.#byUsername = new Map(
      accounts.map((account) => [accountKey(account.username), account]),
    );
  }

  static async open(directory: string): Promise<LocalTenantAccounts> {
    await mkdir(directory, { mode: 0o700, recursive: true });
    const file = path.join(directory, "accounts.json");
    let accounts: LocalTenantAccount[] = [];
    try {
      accounts = parseAccounts(await readFile(file, "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    return new LocalTenantAccounts(file, accounts);
  }

  find(username: string): LocalTenantAccount | undefined {
    const key = accountKey(username);
    return this.#byUsername.get(key) ?? [...this.#byUsername.values()].find(account => account.verifiedEmail?.toLowerCase() === key);
  }

  async register(
    rawName: string,
    password: string,
    verifiedEmail?: string,
  ): Promise<LocalTenantAccount> {
    const username = rawName.trim().normalize("NFC");
    if (
      username.length < LOCAL_TENANT_USERNAME_MIN ||
      username.length > LOCAL_TENANT_USERNAME_MAX ||
      CONTROL_CHARACTERS.test(username)
    ) {
      throw new LocalTenantRegistrationError(
        "invalid_username",
        400,
        "Enter a valid username.",
      );
    }
    if (
      password.length < LOCAL_TENANT_PASSWORD_MIN ||
      password.length > LOCAL_TENANT_PASSWORD_MAX
    ) {
      throw new LocalTenantRegistrationError(
        "invalid_password",
        400,
        "Enter a valid password.",
      );
    }
    const key = accountKey(username);
    // Serialize writes so simultaneous registrations cannot take the same name or overwrite each other.
    const write = this.#writes.then(async () => {
      if (this.find(key))
        throw new LocalTenantRegistrationError(
          "username_taken",
          409,
          "This username is already in use.",
        );
      if (verifiedEmail && this.find(verifiedEmail))
        throw new LocalTenantRegistrationError("email_taken", 409, "This email belongs to an account.");
      if (this.#byUsername.size >= MAX_ACCOUNTS)
        throw new LocalTenantRegistrationError(
          "account_limit",
          409,
          "The local account limit has been reached.",
        );
      const id = randomUUID();
      const salt = randomBytes(16).toString("hex");
      const hash = (await passwordHash(password, salt)).toString("hex");
      const account: LocalTenantAccount = {
        id,
        username,
        name: username,
        ...(verifiedEmail && { verifiedEmail }),
        salt,
        hash,
      };
      await this.persist([...this.#byUsername.values(), account]);
      this.#byUsername.set(key, account);
      return account;
    });
    this.#writes = write.then(
      () => {},
      () => {},
    );
    return write;
  }

  hasVerifiedEmail(email: string): boolean {
    const key = email.toLowerCase();
    return [...this.#byUsername.values()].some(
      (account) => account.verifiedEmail?.toLowerCase() === key,
    );
  }

  bindVerifiedEmail(
    account: LocalTenantAccount,
    email: string,
  ): Promise<"verified" | "already_verified" | "email_taken"> {
    const write = this.#writes.then(async () => {
      if (account.verifiedEmail) return "already_verified" as const;
      const owner = this.find(email);
      if (owner && owner.id !== account.id) return "email_taken" as const;
      await this.persist(
        [...this.#byUsername.values()].map((entry) =>
          entry.id === account.id ? { ...entry, verifiedEmail: email } : entry,
        ),
      );
      account.verifiedEmail = email;
      return "verified" as const;
    });
    this.#writes = write.then(
      () => {},
      () => {},
    );
    return write;
  }

  private async persist(accounts: LocalTenantAccount[]): Promise<void> {
    const pending = `${this.file}.${randomUUID()}.tmp`;
    try {
      await writeFile(pending, JSON.stringify(accounts, null, 2) + "\n", {
        flag: "wx",
        mode: 0o600,
      });
      await rename(pending, this.file);
    } finally {
      await rm(pending, { force: true });
    }
  }
}

function accountKey(username: string): string {
  return username.trim().normalize("NFC").toLowerCase();
}

function passwordHash(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, Buffer.from(salt, "hex"), 32, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function verifyLocalTenantPassword(
  account: LocalTenantAccount | undefined,
  password: string,
): Promise<boolean> {
  // Run the same expensive check for unknown usernames.
  const dummy = "0".repeat(32);
  const hash = await passwordHash(password, account?.salt ?? dummy);
  const equal = timingSafeEqual(
    hash,
    Buffer.from(account?.hash ?? dummy + dummy, "hex"),
  );
  return equal && account !== undefined;
}

export const localTenantUser = ({
  id,
  email,
  verifiedEmail,
  name,
}: LocalTenantAccount) => ({
  id,
  email: verifiedEmail ?? email,
  name,
});

function parseAccounts(text: string): LocalTenantAccount[] {
  const raw: unknown = JSON.parse(text);
  if (!Array.isArray(raw) || raw.length > MAX_ACCOUNTS)
    throw new Error("Invalid local tenant account list.");
  const ids = new Set<string>();
  const usernames = new Set<string>();
  return raw.map((entry: unknown) => {
    if (!entry || typeof entry !== "object")
      throw new Error("Invalid local tenant account.");
    const a = entry as Partial<LocalTenantAccount>;
    // The first local build used email addresses as usernames. Keep the IDs and hashes.
    const username = a.username ?? a.email;
    if (
      typeof a.id !== "string" ||
      !/^[a-f0-9-]{36}$/.test(a.id) ||
      typeof username !== "string" ||
      !username.trim() ||
      username.length > LOCAL_TENANT_LOGIN_MAX ||
      CONTROL_CHARACTERS.test(username) ||
      (a.email !== undefined &&
        (typeof a.email !== "string" ||
          a.email.length > LOCAL_TENANT_LOGIN_MAX)) ||
      (a.verifiedEmail !== undefined &&
        (typeof a.verifiedEmail !== "string" ||
          !a.verifiedEmail.trim() ||
          a.verifiedEmail.length > LOCAL_TENANT_LOGIN_MAX)) ||
      typeof a.name !== "string" ||
      !a.name.trim() ||
      a.name.length > 80 ||
      typeof a.salt !== "string" ||
      !/^[0-9a-f]{32}$/.test(a.salt) ||
      typeof a.hash !== "string" ||
      !/^[0-9a-f]{64}$/.test(a.hash)
    )
      throw new Error("Invalid local tenant account.");
    const key = accountKey(username);
    if (ids.has(a.id) || usernames.has(key))
      throw new Error("Duplicate local tenant account.");
    ids.add(a.id);
    usernames.add(key);
    return {
      id: a.id,
      username,
      email: a.email,
      verifiedEmail: a.verifiedEmail,
      name: a.name,
      salt: a.salt,
      hash: a.hash,
    };
  });
}
