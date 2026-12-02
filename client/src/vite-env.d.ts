/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** `http` points the dev server at the real API instead of the typed fake (WP5 tier 5.G). */
  readonly VITE_API?: 'http' | 'fake';
}
