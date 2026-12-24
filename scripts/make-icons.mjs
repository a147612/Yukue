// Draws public/favicon.svg as the PNG icons that iOS and the manifest need.
// Uses Playwright's Chromium: a global install, or `npx playwright install chromium`.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const file = (p) => fileURLToPath(new URL(`../public/${p}`, import.meta.url));
const svg = readFileSync(file('favicon.svg'), 'utf8');
// iOS rounds the corners itself. A maskable icon may be cut to a circle, so its art stays inside one.
const square = svg.replace('rx="112"', 'rx="0"');
const inside = square.replace('<g id="art"', '<g id="art" transform="translate(256 256) scale(.78) translate(-256 -256)"');
// The dark one is the same drawing with ink and paper changed over.
const [INK, PAPER] = ['#17191B', '#FBFCFC'], dark = (art) => art.replace(/#17191B|#FBFCFC/g, (c) => (c === INK ? PAPER : INK));
const targets = [['icons/icon-192.png', 192, svg], ['icons/icon-512.png', 512, svg], ['icons/home-calendar.png', 180, square], ['icons/home-calendar-dark.png', 180, dark(square)], ['icons/icon-maskable-512.png', 512, inside],
  ['icons/dark-192.png', 192, dark(svg)], ['icons/dark-512.png', 512, dark(svg)], ['icons/dark-maskable-512.png', 512, dark(inside)]];
const rounded = /^icons\/(icon|dark)-\d/;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const page = await browser.newPage();
for (const [name, size, art] of targets) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0">${art.replace('<svg ', `<svg width="${size}" height="${size}" style="display:block" `)}`);
  await page.screenshot({ path: file(name), omitBackground: rounded.test(name) });
}
await browser.close();
