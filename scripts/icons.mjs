// Renders the launcher icons, splash screens and Play Store icon from the game's logo.
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const logo = /`(<svg[\s\S]*?<\/svg>)`/.exec(readFileSync('src/ui/logo.ts', 'utf8'))[1].replace(' class="logo"', '');
const res = 'android/app/src/main/res';
const browser = await chromium.launch({ channel: process.env.E2E_BROWSER ?? 'msedge' });
const page = await browser.newPage();

/** shape: 'square' | 'round' | 'rounded' | 'none' (transparent, for adaptive foreground) */
async function render(file, width, height, logoSize, shape) {
  const radius = shape === 'round' ? '50%' : shape === 'rounded' ? '18%' : '0';
  const bg = shape === 'none' ? 'transparent' : 'radial-gradient(circle at 50% 30%, #2b3170, #0d1022 75%)';
  await page.setViewportSize({ width, height });
  await page.setContent(`<style>html,body{margin:0;background:transparent}
    div{width:${width}px;height:${height}px;display:grid;place-items:center;background:${bg};border-radius:${radius}}
    svg{width:${logoSize}px;height:${logoSize}px}</style><div>${logo}</div>`);
  writeFileSync(file, await page.screenshot({ omitBackground: true }));
}

for (const [density, scale] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
  const dir = `${res}/mipmap-${density}`;
  const size = 48 * scale;
  await render(`${dir}/ic_launcher.png`, size, size, size * 0.72, 'rounded');
  await render(`${dir}/ic_launcher_round.png`, size, size, size * 0.66, 'round');
  await render(`${dir}/ic_launcher_foreground.png`, 108 * scale, 108 * scale, 58 * scale, 'none');
}
mkdirSync(`${res}/drawable-nodpi`, { recursive: true });
await render(`${res}/drawable-nodpi/splash_logo.png`, 640, 640, 360, 'none');
mkdirSync('store', { recursive: true });
await render('store/play-icon-512.png', 512, 512, 360, 'square');
await render('store/feature-graphic-1024x500.png', 1024, 500, 320, 'square');
await browser.close();
console.log('Icons written');
