// Draws public/favicon.svg as the PNG icons that iOS and the manifest need.
// Uses Playwright's Chromium: a global install, or `npx playwright install chromium`.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const file = (p) => fileURLToPath(new URL(`../public/${p}`, import.meta.url));
const svg = readFileSync(file('favicon.svg'), 'utf8');
// iOS rounds the corners itself, and a maskable icon is cut to any shape.
const square = svg.replace('rx="112"', 'rx="0"');
const targets = [['icons/icon-192.png', 192, svg], ['icons/icon-512.png', 512, svg], ['icons/apple-touch-icon.png', 180, square], ['icons/icon-maskable-512.png', 512, square]];

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const page = await browser.newPage();
for (const [name, size, art] of targets) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0">${art.replace('<svg ', `<svg width="${size}" height="${size}" style="display:block" `)}`);
  await page.screenshot({ path: file(name), omitBackground: art === svg });
}
await browser.close();
