/// <reference types="vite/client" />

declare const __APP_VERSION__: string;
declare const __APP_CHANGELOG__: readonly import("./shared/changelog.js").ChangelogEntry[];

interface ImportMetaEnv {
  /** Comma-separated extra hostnames allowed to use local debug sign-in (LAN development). */
  readonly VITE_LOCAL_DEBUG_HOSTS?: string;
  /** Keeps local debug sign-in enabled in a production build. */
  readonly VITE_LOCAL_DEBUG?: string;
}
