import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {viteSingleFile} from 'vite-plugin-singlefile';

export default defineConfig(({mode}) => {
  const isOffline = mode === 'offline';

  return {
    base: isOffline ? './' : '/',
    publicDir: isOffline ? false : 'public',
    plugins: [
      react(),
      tailwindcss(),
      ...(isOffline
        ? [
            viteSingleFile(),
            {
              name: 'emberdune-offline-bundle',
              apply: 'build' as const,
              transformIndexHtml(html: string): string {
                return html
                  .replace(/<link[^>]+fonts\.googleapis\.com[^>]*>\s*/gi, '')
                  .replace(/<link[^>]+fonts\.gstatic\.com[^>]*>\s*/gi, '');
              },
              closeBundle(error?: Error): void {
                if (error) return;
                const offlineDir = path.resolve(__dirname, 'dist-offline');
                const builtHtml = path.join(offlineDir, 'index.html');
                if (!fs.existsSync(builtHtml)) return;

                const portableHtml = path.join(offlineDir, 'EmberduneChronicles.html');
                fs.copyFileSync(builtHtml, portableHtml);

                const desktopAppDir = path.resolve(__dirname, 'desktop', 'app');
                fs.mkdirSync(desktopAppDir, {recursive: true});
                fs.copyFileSync(builtHtml, path.join(desktopAppDir, 'index.html'));
              },
            },
          ]
        : []),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error || isOffline) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    build: isOffline
      ? {
          outDir: 'dist-offline',
          emptyOutDir: true,
          assetsInlineLimit: 100_000_000,
          cssCodeSplit: false,
        }
      : undefined,
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
