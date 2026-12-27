import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

const fieldCatalogHash = createHash('sha256').update(readFileSync(new URL('./src/generated/fields.json', import.meta.url))).digest('hex');

export default defineConfig({
  output: 'static',
  integrations: [react()],
  vite: {
    define: { __CST_LOCAL_RESEARCH__: 'false', __CST_HOSTED_RESEARCH__: 'false', __CST_FIELD_CATALOG_SHA256__: JSON.stringify(fieldCatalogHash) },
    plugins: [tailwindcss()],
  },
});
