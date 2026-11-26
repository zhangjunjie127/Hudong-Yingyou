import { describe, expect, it, vi } from "vitest";
import { TenantRegistration } from "../src/daemon/local-tenant-registration.js";
import { registrationHumanProvider } from "../src/daemon/local-tenant-registration-human.js";

function fixture() {
  let now = 1_800_000_000_000;
  const sender = vi.fn(async (_email: string, _code: string) => {});
  const register = new TenantRegistration(
    async () => ({
      prompt: { kind: "turnstile", siteKey: "fixture" },
      verify: async (v) => (v === "yes" ? "passed" : "invalid"),
    }),
    sender,
    () => now,
  );
  return {
    register,
    sender,
    advance: (ms: number) => {
      now += ms;
    },
    passing: async (email: string) => {
      const { flow } = await register.start(email);
      await register.passHuman(flow, "yes", "example.test");
      return flow;
    },
  };
}
describe("registration verification", () => {
  it("consumes a human challenge once and requires a new one for resends", async () => {
    const { register, sender, passing, advance } = fixture();
    const email = "one@example.test";
    const { flow: failed } = await register.start(email);
    await expect(
      register.passHuman(failed, "no", "example.test"),
    ).rejects.toMatchObject({ code: "challenge_invalid" });
    await expect(register.sendCode(failed)).rejects.toMatchObject({
      code: "challenge_required",
    });
    expect(sender).not.toHaveBeenCalled();
    const a = await passing(email);
    const results = await Promise.allSettled([
      register.sendCode(a),
      register.sendCode(a),
    ]);
    expect(results.map((x) => x.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    expect(sender).toHaveBeenCalledTimes(1);
    const old = sender.mock.calls[0]![1];
    const b = await passing(email);
    await expect(register.sendCode(b)).rejects.toMatchObject({
      code: "rate_limited",
    });
    advance(61000);
    const c = await passing(email);
    await register.sendCode(c);
    const create = vi.fn(async (e: string) => e);
    await expect(register.finish(a, old, create)).rejects.toMatchObject({
      code: "registration_expired",
    });
    expect(create).not.toHaveBeenCalled();
    expect(await register.finish(c, sender.mock.calls[1]![1], create)).toBe(
      email,
    );
    await expect(
      register.finish(c, sender.mock.calls[1]![1], create),
    ).rejects.toMatchObject({ code: "registration_expired" });
    expect(create).toHaveBeenCalledTimes(1);
  });
  it("rejects expired human proofs, expired mail codes, and exhausted attempts", async () => {
    const { register, sender, passing, advance } = fixture();
    const a = await passing("a@example.test");
    advance(120001);
    await expect(register.sendCode(a)).rejects.toMatchObject({
      code: "challenge_required",
    });
    const b = await passing("b@example.test");
    await register.sendCode(b);
    const create = vi.fn(async () => true);
    const c = await passing("c@example.test");
    await register.sendCode(c);
    for (let n = 0; n < 5; n++)
      await expect(register.finish(b, "bad", create)).rejects.toThrow();
    await expect(
      register.finish(b, sender.mock.calls[0]![1], create),
    ).rejects.toMatchObject({ code: "code_attempts" });
    advance(600001);
    await expect(
      register.finish(c, sender.mock.calls[1]![1], create),
    ).rejects.toMatchObject({ code: "registration_expired" });
    expect(create).not.toHaveBeenCalled();
  });
  it("leaves the account uncreated when mail fails or verification is not configured", async () => {
    const { register, sender, passing } = fixture();
    const f = await passing("a@example.test");
    sender.mockRejectedValueOnce(new Error("private transport detail"));
    await expect(register.sendCode(f)).rejects.toMatchObject({
      code: "mail_failed",
    });
    await expect(
      register.finish(f, "000000", async () => true),
    ).rejects.toMatchObject({ code: "email_code_required" });
    await expect(
      new TenantRegistration(undefined, sender).start("a@example.test"),
    ).rejects.toMatchObject({ status: 503 });
    expect(registrationHumanProvider("turnstile", undefined)).toBeUndefined();
  });
  it("issues only raster pixels for image verification and scopes Turnstile to registration", async () => {
    const image = await registrationHumanProvider("image", undefined)!();
    expect(Object.keys(image.prompt).sort()).toEqual(["image", "kind"]);
    if (image.prompt.kind !== "image") throw Error("expected image");
    expect(image.prompt.image).toMatch(/^data:image\/png;base64,iVBOR/);
    expect(await image.verify("", "host")).toBe("invalid");
    const verify = vi.fn(async () => "passed" as const);
    const provider = await registrationHumanProvider("turnstile", {
      siteKey: "widget",
      verify,
    })!();
    await provider.verify("token", "studio.example");
    expect(verify).toHaveBeenCalledWith(
      "token",
      "studio.example",
      "signup_email",
    );
  });
});
