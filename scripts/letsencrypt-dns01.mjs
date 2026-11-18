/**
 * Issues (or renews) the HTTPS certificate for the browser edition through a
 * DNS-01 challenge against the Spaceship DNS API, because the host itself may
 * not be reachable from the internet.
 *
 * Run it on a machine with internet access and the Spaceship credentials:
 *   SPACESHIP_ENV=~/.config/spaceship/api.env node scripts/letsencrypt-dns01.mjs
 * Set ACME_STAGING=1 to test the flow without touching the production CA.
 * Certificates last 90 days; run it again before they expire.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { Resolver } from "node:dns/promises";
import acme from "acme-client";

const DOMAIN = process.env.CERT_DOMAIN ?? "hudong.putongputong.cfd";
const ZONE = process.env.CERT_ZONE ?? "putongputong.cfd";
const RECORD = `_acme-challenge.${DOMAIN.slice(0, -ZONE.length - 1)}`;
const BASE = `https://spaceship.dev/api/v1/dns/records/${ZONE}`;
const OUT = process.env.CERT_OUT ?? "out";

const pairs = {};
for (const line of readFileSync(process.env.SPACESHIP_ENV ?? "sp-api.env", "utf8").split(/\r?\n/)) {
  const [k, ...rest] = line.split("=");
  if (k && rest.length) pairs[k.trim()] = rest.join("=").trim();
}
const headers = {
  "X-Api-Key": pairs.SPACESHIP_API_KEY,
  "X-Api-Secret": pairs.SPACESHIP_API_SECRET,
  "Content-Type": "application/json",
};

async function putTxt(value) {
  const body = JSON.stringify({ force: true, items: [{ type: "TXT", name: RECORD, value, ttl: 300 }] });
  const res = await fetch(BASE, { method: "PUT", headers, body });
  console.log("  TXT add ->", res.status);
  if (!res.ok) throw new Error(`TXT add failed ${res.status} ${await res.text()}`);
}
async function deleteTxt() {
  const res = await fetch(`${BASE}/TXT/${RECORD}`, { method: "DELETE", headers });
  console.log("  TXT delete ->", res.status);
}
async function waitForTxt(value) {
  // Query the authoritative servers directly; public resolvers lag behind here.
  const resolver = new Resolver({ timeout: 5000, tries: 2 });
  resolver.setServers(["162.159.27.32", "162.159.26.38"]);
  await new Promise((r) => setTimeout(r, 15000));
  for (let i = 0; i < 60; i += 1) {
    try {
      const records = await resolver.resolveTxt(`${RECORD}.${ZONE}`);
      const flat = records.map((chunks) => chunks.join(""));
      if (flat.some((entry) => entry.includes(value))) {
        console.log("  authoritative TXT ready after", 15 + i * 5, "s; extra settle 45s");
        await new Promise((r) => setTimeout(r, 45000));
        return;
      }
    } catch (error) { if (i % 6 === 0) console.log("  dns wait:", String(error).slice(0, 60)); }
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error("TXT did not reach the authoritative servers");
}

mkdirSync(OUT, { recursive: true });
const accountKey = await acme.crypto.createPrivateKey();
const client = new acme.Client({ directoryUrl: process.env.ACME_STAGING ? acme.directory.letsencrypt.staging : acme.directory.letsencrypt.production, accountKey });
const [key, csr] = await acme.crypto.createCsr({ commonName: DOMAIN, altNames: [DOMAIN] });
console.log("requesting", DOMAIN);
const cert = await client.auto({
  csr,
  email: "cooldoorfox@gmail.com",
  termsOfServiceAgreed: true,
  challengePriority: ["dns-01"],
  skipChallengeVerification: true,
  challengeCreateFn: async (_authz, _challenge, keyAuthorization) => {
    // acme-client already hands over the dns-01 digest for this challenge type.
    const value = keyAuthorization;
    console.log("  challenge value", value.slice(0, 12) + "…");
    await deleteTxt();
    await putTxt(value);
    await waitForTxt(value);
  },
  challengeRemoveFn: async () => { await deleteTxt(); },
});
writeFileSync(`${OUT}\\fullchain.pem`, cert);
writeFileSync(`${OUT}\\key.pem`, key);
console.log("cert written:", cert.split("\n")[0]);
