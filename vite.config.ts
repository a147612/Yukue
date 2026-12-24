import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

/** version.json next to index.html, so 設定 can name the version that waits. */
const versionFile = (): Plugin => ({
  name: 'yukue-version-file',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: pkg.version }) + '\n' });
  },
});

/** home-light.html and home-dark.html: the same page, each with its own icon for the home screen. */
const homePages = (): Plugin => ({
  name: 'yukue-home-pages',
  apply: 'build',
  generateBundle() {
    const page = readFileSync('src/pages/home-icon.html', 'utf8'), light = { name: '淺色', icon: 'icons/home-calendar.png', file: 'home-light.html' }, dark = { name: '深色', icon: 'icons/home-calendar-dark.png', file: 'home-dark.html' };
    for (const [one, other] of [[light, dark], [dark, light]]) {
      const words: Record<string, string> = { name: one.name, icon: one.icon, other: other.file, otherName: other.name };
      this.emitFile({ type: 'asset', fileName: one.file, source: page.replace(/{{(\w+)}}/g, (_, k: string) => words[k]) });
    }
  },
});

/** The same app with either set of icons: it is told by its start_url, so Chrome sees the dark one as a change of icon, not as another app. */
const manifest = (icon: 'icon' | 'dark') => ({
  name: 'ゆくえ',
  short_name: 'ゆくえ',
  description: '看見每一筆錢的去向。個人記帳本。',
  lang: 'zh-Hant',
  start_url: './',
  scope: './',
  display: 'standalone' as const,
  background_color: '#ECEFF0',
  theme_color: '#ECEFF0',
  icons: [
    { src: `icons/${icon}-192.png`, sizes: '192x192', type: 'image/png' },
    { src: `icons/${icon}-512.png`, sizes: '512x512', type: 'image/png' },
    { src: `icons/${icon}-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' as const },
  ],
  shortcuts: [{ name: '記一筆', url: './#/add' }],
});
/** manifest-dark.webmanifest, for a computer where the dark icon was chosen. The script after the link in index.html picks between the two. */
const darkManifest = (): Plugin => ({
  name: 'yukue-dark-manifest',
  apply: 'build',
  enforce: 'post',
  generateBundle() { this.emitFile({ type: 'asset', fileName: 'manifest-dark.webmanifest', source: JSON.stringify(manifest('dark')) }); },
  transformIndexHtml: { order: 'post', handler: (html) => html.replace(/<link rel="manifest"[^>]*>/, (link) => `${link}\n    <script>try { if (localStorage.getItem('yukue.icon') === 'dark') document.querySelector('link[rel=manifest]').href = './manifest-dark.webmanifest'; } catch {}</script>`) },
});

// Relative base: the same build works at https://<user>.github.io/<repo>/.
// Pages use the URL hash.
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: { target: 'es2023', chunkSizeWarningLimit: 900 },
  plugins: [
    react(),
    versionFile(),
    homePages(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'icons/home-calendar.png', 'icons/home-calendar-dark.png'],
      manifest: manifest('icon'),
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'], navigateFallback: 'index.html' },
    }),
    darkManifest(),
  ],
});
