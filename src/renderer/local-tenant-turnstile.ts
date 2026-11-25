import { useEffect, useRef, useState } from "react";
import {
  LOCAL_TENANT_EMAIL_CHALLENGE_ACTION,
  LOCAL_TENANT_TURNSTILE_ORIGIN,
} from "../shared/local-tenant.js";

interface TurnstileClient {
  render(
    element: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      size: "flexible";
      appearance: "interaction-only";
      "response-field": false;
      callback(token: string): void;
      "expired-callback"(): void;
      "error-callback"(): boolean;
      "timeout-callback"(): void;
      "unsupported-callback"(): void;
    },
  ): string | undefined;
  reset(id: string): void;
  remove(id: string): void;
}

type Challenge =
  { state: "waiting" | "failed" } | { state: "passed"; token: string };

let scriptReady: Promise<TurnstileClient> | undefined;

function loadTurnstile(): Promise<TurnstileClient> {
  if (scriptReady) return scriptReady;
  scriptReady = new Promise<TurnstileClient>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${LOCAL_TENANT_TURNSTILE_ORIGIN}/turnstile/v0/api.js?render=explicit`;
    script.async = true;
    const timeout = window.setTimeout(fail, 12_000);
    function fail() {
      window.clearTimeout(timeout);
      script.remove();
      reject(new Error("Could not load Turnstile."));
    }
    script.onerror = fail;
    script.onload = () => {
      const api = (window as Window & { turnstile?: TurnstileClient })
        .turnstile;
      if (!api) return fail();
      window.clearTimeout(timeout);
      resolve(api);
    };
    document.head.append(script);
  }).catch((error: unknown) => {
    scriptReady = undefined;
    throw error;
  });
  return scriptReady;
}

export function useLocalTenantTurnstile(siteKey: string | undefined, action = LOCAL_TENANT_EMAIL_CHALLENGE_ACTION) {
  const container = useRef<HTMLDivElement>(null);
  const widget = useRef<{ api: TurnstileClient; id: string }>(null);
  const [challenge, setChallenge] = useState<Challenge>({ state: "waiting" });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const element = container.current;
    if (!siteKey || !element) return;
    let active = true;
    setChallenge({ state: "waiting" });
    function update(value: Challenge): void {
      if (active) setChallenge(value);
    }
    function fail(): true {
      update({ state: "failed" });
      return true;
    }
    void loadTurnstile()
      .then((api) => {
        if (!active) return;
        const id = api.render(element, {
          sitekey: siteKey,
          action,
          size: "flexible",
          appearance: "interaction-only",
          "response-field": false,
          callback: (token) => update({ state: "passed", token }),
          "expired-callback": () => update({ state: "waiting" }),
          "error-callback": fail,
          "timeout-callback": fail,
          "unsupported-callback": fail,
        });
        if (id) widget.current = { api, id };
        else fail();
      })
      .catch(fail);
    return () => {
      active = false;
      const instance = widget.current;
      widget.current = null;
      if (instance) instance.api.remove(instance.id);
    };
  }, [siteKey, retry, action]);

  function reset(): void {
    setChallenge({ state: "waiting" });
    const instance = widget.current;
    if (instance) {
      try {
        instance.api.reset(instance.id);
        return;
      } catch {
        // If the widget was removed or failed, create a fresh one.
      }
    }
    setRetry((value) => value + 1);
  }

  return {
    container,
    state: challenge.state,
    token: challenge.state === "passed" ? challenge.token : undefined,
    reset,
  };
}
