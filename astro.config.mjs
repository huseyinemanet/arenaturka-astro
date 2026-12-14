import {SEO} from './src/lib/site-config.mjs';
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig({
  integrations: [react()],
  site: SEO.origin,
  output: 'server',
  security: {
    // Astro hashes only compiler-owned scripts, including island hydration.
    // Keep inline style compatibility for the existing responsive templates.
    csp: {
      scriptDirective: { resources: ["'self'", 'https://www.googletagmanager.com', 'https://www.google-analytics.com', 'https://platform.twitter.com', 'https://cdn.syndication.twimg.com', 'https://static.cloudflareinsights.com', 'https://challenges.cloudflare.com'] },
      styleDirective: { resources: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://platform.twitter.com'] },
    },
    allowedDomains: [{ protocol: new URL(SEO.origin).protocol.slice(0,-1), hostname: new URL(SEO.origin).hostname, ...(new URL(SEO.origin).port?{port:new URL(SEO.origin).port}:{}) }],
  },
  // Complete native rendering before sending headers so delayed render failures
  // retain the logged/private HTTP 500 behavior of the former middleware pass.
  adapter: node({ mode: 'standalone', experimentalDisableStreaming: true }),
  vite: { plugins: [tailwindcss()], ssr: { external: ['node:sqlite'] } },
});
