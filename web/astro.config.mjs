import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  output: 'static',
  integrations: [react()],
  vite: {
    define: { __CST_LOCAL_RESEARCH__: 'false', __CST_HOSTED_RESEARCH__: 'false' },
    plugins: [tailwindcss()],
  },
});
