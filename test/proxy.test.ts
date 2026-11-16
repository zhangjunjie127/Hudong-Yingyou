import { describe, expect, it } from "vitest";
import { applyNetworkProxyEnvironment, networkBypassList, normalizeProxyUrl, proxyUrlsFromEnvironment, resolveNetworkProxy } from "../src/daemon/proxy.js";
import { DEFAULT_NETWORK_SETTINGS } from "../src/shared/network-settings.js";

const automaticSettings = { ...DEFAULT_NETWORK_SETTINGS, mode: "auto" as const };

describe("normalizeProxyUrl", () => {
  it("accepts URLs with http:// scheme", () => {
    expect(normalizeProxyUrl("http://127.0.0.1:7890")).toBe("http://127.0.0.1:7890");
  });

  it("accepts URLs with https:// scheme", () => {
    expect(normalizeProxyUrl("https://proxy.example:8443")).toBe("https://proxy.example:8443");
  });

  it("adds http:// scheme when URL is missing a protocol", () => {
    expect(normalizeProxyUrl("127.0.0.1:3067")).toBe("http://127.0.0.1:3067");
  });

  it("rejects completely invalid URLs", () => {
    expect(() => normalizeProxyUrl("not a url at all :// broken")).toThrow("Enter a valid HTTP or HTTPS proxy URL");
  });
});

describe("proxyUrlsFromEnvironment", () => {
  it("does nothing without an HTTP proxy", () => {
    expect(proxyUrlsFromEnvironment({})).toBeUndefined();
  });

  it("accepts lowercase proxy variables", () => {
    expect(proxyUrlsFromEnvironment({
      http_proxy: "http://127.0.0.1:7890",
      https_proxy: "http://127.0.0.1:7890",
      no_proxy: "example.test",
    })).toEqual({
      httpProxy: "http://127.0.0.1:7890",
      httpsProxy: "http://127.0.0.1:7890",
    });
  });

  it("prefers uppercase proxy variables", () => {
    expect(proxyUrlsFromEnvironment({
      HTTP_PROXY: "http://upper-http.test",
      http_proxy: "http://lower-http.test",
      HTTPS_PROXY: "http://upper-https.test",
    })).toMatchObject({
      httpProxy: "http://upper-http.test",
      httpsProxy: "http://upper-https.test",
    });
  });
});

describe("application network policy", () => {
  const automatic = { mode: "auto" as const, proxyUrl: "", noProxy: "internal.test" };

  it("preserves the all-hosts NO_PROXY wildcard when adding mandatory local bypasses", () => {
    expect(resolveNetworkProxy(automatic, { HTTP_PROXY: "http://proxy.test:8080", NO_PROXY: "*" }).noProxy).toBe("*");
  });

  it("prefers explicit application modes, then supported environment proxies", () => {
    const environment = { HTTPS_PROXY: "http://environment.test:8080", NO_PROXY: "env.test" };
    expect(resolveNetworkProxy({ ...automatic, mode: "manual", proxyUrl: "http://127.0.0.1:7890/" }, environment))
      .toMatchObject({ source: "manual", httpProxy: "http://127.0.0.1:7890", noProxy: networkBypassList("internal.test") });
    expect(resolveNetworkProxy({ ...automatic, mode: "direct" }, environment))
      .toEqual({ source: "direct", noProxy: networkBypassList("internal.test") });
    const inherited = resolveNetworkProxy(automatic, environment);
    expect(inherited).toMatchObject({ source: "environment", httpsProxy: "http://environment.test:8080" });
    expect(inherited.noProxy).toBe(networkBypassList("env.test,internal.test"));
    expect(resolveNetworkProxy(automatic, {})).toMatchObject({ source: "direct" });
  });

  it("normalizes SDK and child process variables and clears inherited proxies for direct mode", () => {
    const environment = { http_proxy: "http://old.test", HTTPS_PROXY: "http://other.test", ALL_PROXY: "socks5://old.test:1080" };
    applyNetworkProxyEnvironment(environment, resolveNetworkProxy({ ...automatic, mode: "manual", proxyUrl: "http://127.0.0.1:7890" }, {}));
    expect(environment).toMatchObject({ HTTP_PROXY: "http://127.0.0.1:7890", http_proxy: "http://127.0.0.1:7890", HTTPS_PROXY: "http://127.0.0.1:7890", https_proxy: "http://127.0.0.1:7890" });
    expect(environment).not.toHaveProperty("ALL_PROXY");
    applyNetworkProxyEnvironment(environment, resolveNetworkProxy({ ...automatic, mode: "direct" }, {}));
    expect(environment).not.toHaveProperty("HTTP_PROXY");
    expect(environment).not.toHaveProperty("http_proxy");
    expect(environment).not.toHaveProperty("HTTPS_PROXY");
  });

  it("explains unsupported SOCKS and ALL_PROXY configurations", () => {
    expect(resolveNetworkProxy(automatic, {})).toMatchObject({ source: "direct" });
    expect(resolveNetworkProxy(automatic, { ALL_PROXY: "socks5://127.0.0.1:1080" })).toMatchObject({ source: "direct", warning: expect.stringContaining("ALL_PROXY") });
  });
});
