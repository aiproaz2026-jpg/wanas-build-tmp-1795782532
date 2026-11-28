import Module from "node:module";

/**
 * Metro resolves `require("../assets/x.wav")` to an asset id. Under Vitest the same
 * call is a plain Node require, so binary assets are stubbed here instead of shipping
 * placeholder media in the repo. Only asset extensions are affected.
 */
const ASSET = /\.(wav|mp3|m4a|aac|ogg|png|jpe?g|gif|webp|svg|ttf|otf|woff2?|mp4|mov|webm)$/i;

type Loader = (request: string, parent: unknown, isMain: boolean) => unknown;
const mod = Module as unknown as { _load: Loader };
const original = mod._load;

mod._load = function patched(request: string, parent: unknown, isMain: boolean) {
  // The asset path stands in for Metro's numeric asset id, so tests can assert which file was used.
  if (ASSET.test(request)) return request;
  return original.call(this, request, parent, isMain);
};

// React Native / Expo modules expect the Metro-injected global.
(globalThis as unknown as { __DEV__: boolean }).__DEV__ = true;
