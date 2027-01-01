import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  site: 'https://dougame.fun',
  output: 'static',
  vite: {
    plugins: [tailwindcss()],
  },
});
