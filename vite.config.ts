import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { viteSingleFile } from 'vite-plugin-singlefile';

// SINGLE=1 で 1ファイルのHTMLにまとめる（Claude アーティファクト公開用）
// PRIVATE=1 で非公開ステージ（private/ 以下、リポジトリには含めない）を同梱する
const priv = !!process.env.PRIVATE;
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: process.env.SINGLE ? [viteSingleFile()] : [],
  resolve: { alias: { '@private-stages': fileURLToPath(new URL(priv ? './private/expo/index.ts' : './src/data/private-none.ts', import.meta.url)) } },
  build: { outDir: priv ? 'dist-private' : process.env.SINGLE ? 'dist-single' : 'dist', chunkSizeWarningLimit: 4000, target: 'es2020' },
  server: { host: true },
  define: { __MODE__: JSON.stringify(mode) },
}));
