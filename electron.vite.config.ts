import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import type { Plugin } from 'vite';

const root = import.meta.dirname;
const alias = {
  '@shared': resolve(root, 'src/shared'),
  '@renderer': resolve(root, 'src/renderer'),
};

/**
 * Injects the Content-Security-Policy meta tag (spec §9.4).
 * Dev needs inline scripts (React Refresh preamble) and a websocket for HMR;
 * production is strict.
 */
function cspPlugin(): Plugin {
  let isDev = false;
  return {
    name: 'cutroom-csp',
    configResolved(config) {
      isDev = config.command === 'serve';
    },
    transformIndexHtml() {
      const common = [
        "default-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: cutroom-media:",
        "media-src 'self' blob: cutroom-media:",
        "font-src 'self' data:",
        "object-src 'none'",
        "base-uri 'none'",
      ];
      const policy = isDev
        ? [...common, "script-src 'self' 'unsafe-inline'", "connect-src 'self' ws: cutroom-media:"]
        : [...common, "script-src 'self'", "connect-src 'self' cutroom-media:"];
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: policy.join('; ') },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}

export default defineConfig({
  main: {
    resolve: { alias },
  },
  preload: {
    resolve: { alias },
    build: {
      // Sandboxed preload scripts must be CommonJS (spec §9.4: sandbox: true).
      rolldownOptions: {
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    resolve: { alias },
    plugins: [react(), tailwindcss(), cspPlugin()],
  },
});
