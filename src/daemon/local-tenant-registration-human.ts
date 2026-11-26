import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { REGISTRATION_HUMAN_ACTION } from "../shared/local-tenant.js";
import type { HumanCheck } from "./local-tenant-registration.js";
import type { LocalTenantTurnstile } from "./local-tenant-turnstile.js";

export function registrationHumanProvider(
  mode: string | undefined,
  turnstile: LocalTenantTurnstile | undefined,
): (() => Promise<HumanCheck>) | undefined {
  if (mode === "image") return imageChallenge;
  if (!mode || mode === "turnstile") {
    if (!turnstile) return;
    return async () => ({
      prompt: { kind: "turnstile", siteKey: turnstile.siteKey },
      verify: (answer, hostname) =>
        turnstile.verify(answer, hostname, REGISTRATION_HUMAN_ACTION),
    });
  }
  throw new Error("Unknown HUDONG_REGISTRATION_HUMAN_CHECK.");
}

async function imageChallenge(): Promise<HumanCheck> {
  const { default: sharp } = await import("sharp");
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const word = Array.from(
    { length: 5 },
    () => alphabet[randomInt(alphabet.length)]!,
  ).join("");
  const ink = ["#192c53", "#134f49", "#5a2753", "#343469"];
  const glyphs = [...word].map((letter, i) => {
    const x = 14 + 37 * i + randomInt(6),
      y = 44 + randomInt(10);
    return (
      '<text x="' +
      x +
      '" y="' +
      y +
      '" transform="rotate(' +
      randomInt(-18, 19) +
      " " +
      x +
      " " +
      y +
      ')" font-size="' +
      randomInt(36, 44) +
      '" font-family="DejaVu Sans, sans-serif" font-weight="bold" fill="' +
      ink[randomInt(ink.length)] +
      '">' +
      letter +
      "</text>"
    );
  });
  const dots = Array.from(
    { length: 45 },
    () =>
      '<circle cx="' +
      randomInt(210) +
      '" cy="' +
      randomInt(68) +
      '" r="1.15" fill="#99adba"/>',
  );
  const strokes = Array.from(
    { length: 3 },
    () =>
      '<path d="M0 ' +
      randomInt(12, 60) +
      " Q " +
      randomInt(40, 130) +
      " " +
      randomInt(0, 68) +
      " 210 " +
      randomInt(8, 64) +
      '" fill="none" stroke="#8198aa" stroke-opacity="0.62" stroke-width="1.2"/>',
  );
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="210" height="68"><rect width="100%" height="100%" rx="7" fill="#f1f4eb"/>' +
    dots.join("") +
    glyphs.join("") +
    strokes.join("") +
    "</svg>";
  // Only pixels leave the server; neither markup, an answer nor an answer hash goes to the browser.
  const png = await sharp(Buffer.from(svg), { density: 110 }).png().toBuffer();
  const digest = (s: string) => createHash("sha256").update(s).digest();
  const expected = digest(word);
  return {
    prompt: {
      kind: "image",
      image: "data:image/png;base64," + png.toString("base64"),
    },
    verify: async (answer) =>
      typeof answer === "string" &&
      /^[A-Z2-9]{5}$/i.test(answer.trim()) &&
      timingSafeEqual(digest(answer.trim().toUpperCase()), expected)
        ? "passed"
        : "invalid",
  };
}
