/**
 * Browsers only expose `crypto.randomUUID` and `navigator.clipboard` in a secure
 * context, which means HTTPS or `localhost`. The browser edition is also opened
 * over plain HTTP from a LAN address, so restore both from APIs that are
 * available everywhere before any component reads them.
 */

function randomUuid(): string {
  const cryptoApi = globalThis.crypto;
  const bytes = new Uint8Array(16);
  if (typeof cryptoApi?.getRandomValues === "function") cryptoApi.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function copyText(text: string): Promise<void> {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.append(textarea);
  textarea.select();
  try {
    if (!document.execCommand("copy")) throw new Error("Copy was rejected");
  } finally {
    textarea.remove();
  }
}

/** Adds the secure-context APIs a plain-HTTP LAN page is missing. */
export function installInsecureContextFallbacks(): void {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID !== "function") {
    Object.defineProperty(cryptoApi, "randomUUID", { value: randomUuid, configurable: true, writable: true });
  }
  if (typeof navigator !== "undefined" && !navigator.clipboard) {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: copyText },
      configurable: true,
    });
  }
}
