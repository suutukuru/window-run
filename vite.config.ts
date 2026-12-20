import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// SINGLE=1 で 1ファイルのHTMLにまとめる（Claude アーティファクト公開用）
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: process.env.SINGLE ? [viteSingleFile()] : [],
  build: { outDir: process.env.SINGLE ? 'dist-single' : 'dist', chunkSizeWarningLimit: 2000, target: 'es2020' },
  server: { host: true },
  define: { __MODE__: JSON.stringify(mode) },
}));
