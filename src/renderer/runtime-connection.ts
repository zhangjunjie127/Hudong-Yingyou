export interface RuntimeConnectionState {
  status: "ready";
  generation: number;
  recovered: false;
}

const WEB_RUNTIME: RuntimeConnectionState = {
  status: "ready",
  generation: 0,
  recovered: false,
};

export async function initializeRuntimeConnection(): Promise<void> {}

export function runtimeConnection(): RuntimeConnectionState {
  return WEB_RUNTIME;
}

export function useRuntimeConnection(): RuntimeConnectionState {
  return WEB_RUNTIME;
}

export function useReadyRuntimeGeneration(): number {
  return WEB_RUNTIME.generation;
}
