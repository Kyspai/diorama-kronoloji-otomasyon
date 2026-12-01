import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { findChromeExecutable } from '../render/render-video.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(PROJECT_ROOT, 'output', 'brand');

const LOGO_HTML = `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8" />
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,600;0,700;1,500&family=Inter:wght@500;600;700&display=swap" rel="stylesheet" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1080px;
    height: 1080px;
    background: radial-gradient(circle at 50% 42%, #1C2530 0%, #0D1117 68%, #07090C 100%);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    position: relative;
    color: #F2EFE9;
  }
  .grid-bg {
    position: absolute;
    inset: -200px;
    background-image:
      linear-gradient(rgba(212, 168, 67, 0.06) 1px, transparent 1px),
      linear-gradient(90deg, rgba(212, 168, 67, 0.06) 1px, transparent 1px);
    background-size: 64px 64px;
    transform: perspective(700px) rotateX(56deg) rotateZ(45deg);
    opacity: 0.85;
  }
  .badge-wrap {
    position: relative;
    z-index: 2;
    width: 820px;
    height: 820px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
  }
  .compass-svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    filter: drop-shadow(0 18px 48px rgba(0, 0, 0, 0.75));
  }
  .monogram {
    position: relative;
    z-index: 3;
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-size: 310px;
    font-weight: 700;
    line-height: 0.88;
    letter-spacing: -0.03em;
    background: linear-gradient(180deg, #FFF3CA 0%, #E0B54E 48%, #9C721C 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    filter: drop-shadow(0 10px 26px rgba(0, 0, 0, 0.8));
    margin-top: -28px;
  }
  .sub-title {
    position: relative;
    z-index: 3;
    margin-top: 22px;
    font-family: 'Inter', sans-serif;
    font-size: 34px;
    font-weight: 700;
    letter-spacing: 0.34em;
    color: #F2EFE9;
    text-transform: uppercase;
    padding-left: 0.34em;
  }
  .sub-tag {
    position: relative;
    z-index: 3;
    margin-top: 10px;
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-style: italic;
    font-size: 30px;
    color: #D4A843;
    letter-spacing: 0.08em;
  }
</style>
</head>
<body>
  <div class="grid-bg"></div>
  <div class="badge-wrap">
    <svg class="compass-svg" viewBox="0 0 820 820">
      <defs>
        <linearGradient id="goldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#F7DF94" />
          <stop offset="50%" stop-color="#D4A843" />
          <stop offset="100%" stop-color="#8A6418" />
        </linearGradient>
      </defs>
      <circle cx="410" cy="410" r="380" fill="rgba(13, 17, 23, 0.74)" stroke="url(#goldGrad)" stroke-width="5" />
      <circle cx="410" cy="410" r="346" fill="none" stroke="rgba(212, 168, 67, 0.42)" stroke-width="2" stroke-dasharray="8 10" />
      <circle cx="410" cy="410" r="312" fill="none" stroke="rgba(242, 239, 233, 0.14)" stroke-width="1.5" />
      <!-- Cardinal compass diamonds -->
      <polygon points="410,14 424,62 410,50 396,62" fill="url(#goldGrad)" />
      <polygon points="410,806 424,758 410,770 396,758" fill="rgba(212, 168, 67, 0.65)" />
      <polygon points="14,410 62,424 50,410 62,396" fill="rgba(212, 168, 67, 0.65)" />
      <polygon points="806,410 758,424 770,410 758,396" fill="rgba(212, 168, 67, 0.65)" />
      <!-- Isometric 3D layer motif under monogram -->
      <polygon points="410,152 478,186 410,220 342,186" fill="rgba(212, 168, 67, 0.18)" stroke="url(#goldGrad)" stroke-width="2.5" />
      <polygon points="410,174 478,208 410,242 342,208" fill="none" stroke="rgba(212, 168, 67, 0.55)" stroke-width="2" />
    </svg>
    <div class="monogram">KT</div>
    <div class="sub-title">KATMAN TARİH</div>
    <div class="sub-tag">3D Tarih Dioraması</div>
  </div>
</body>
</html>`;

const BANNER_HTML = `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8" />
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,600;0,700;1,500&family=Inter:wght@500;600;700&display=swap" rel="stylesheet" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 2560px;
    height: 1440px;
    background: radial-gradient(circle at 50% 50%, #1F2A36 0%, #0E1319 62%, #07090C 100%);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    position: relative;
    color: #F2EFE9;
  }
  .iso-grid {
    position: absolute;
    inset: -400px;
    background-image:
      linear-gradient(rgba(212, 168, 67, 0.065) 1.5px, transparent 1.5px),
      linear-gradient(90deg, rgba(212, 168, 67, 0.065) 1.5px, transparent 1.5px);
    background-size: 84px 84px;
    transform: perspective(1100px) rotateX(58deg) rotateZ(35deg);
  }
  .vignette {
    position: absolute;
    inset: 0;
    background: radial-gradient(circle at 50% 50%, transparent 32%, rgba(6, 8, 11, 0.88) 100%);
  }
  /* Exact YouTube Safe Zone: 1546 x 423 centered */
  .safe-zone {
    position: relative;
    z-index: 3;
    width: 1500px;
    height: 400px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 54px;
    padding: 0 40px;
  }
  .emblem-circle {
    width: 220px;
    height: 220px;
    border-radius: 50%;
    background: rgba(14, 18, 24, 0.88);
    border: 3.5px solid #D4A843;
    box-shadow: 0 0 42px rgba(212, 168, 67, 0.28), inset 0 0 24px rgba(212, 168, 67, 0.15);
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-size: 112px;
    font-weight: 700;
    color: #F2D27A;
    flex-shrink: 0;
  }
  .text-col {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    font-family: 'Inter', sans-serif;
    font-size: 20px;
    font-weight: 700;
    letter-spacing: 0.28em;
    color: #D4A843;
    text-transform: uppercase;
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #D4A843;
    box-shadow: 0 0 12px #D4A843;
  }
  h1 {
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-size: 114px;
    font-weight: 700;
    line-height: 0.94;
    letter-spacing: 0.04em;
    color: #F2EFE9;
    text-shadow: 0 8px 28px rgba(0, 0, 0, 0.85);
  }
  .tagline {
    font-family: 'Cormorant Garamond', Georgia, serif;
    font-style: italic;
    font-size: 38px;
    color: rgba(242, 239, 233, 0.88);
  }
  .timeline-strip {
    margin-top: 8px;
    display: flex;
    align-items: center;
    gap: 18px;
  }
  .t-node {
    width: 13px;
    height: 13px;
    border-radius: 50%;
    background: #D4A843;
    box-shadow: 0 0 10px rgba(212, 168, 67, 0.8);
  }
  .t-line {
    width: 72px;
    height: 2.5px;
    background: linear-gradient(90deg, #D4A843, rgba(212, 168, 67, 0.35));
  }
  .handle-pill {
    margin-left: 12px;
    padding: 6px 18px;
    border-radius: 999px;
    background: rgba(212, 168, 67, 0.14);
    border: 1px solid rgba(212, 168, 67, 0.55);
    font-family: 'Inter', sans-serif;
    font-size: 20px;
    font-weight: 600;
    letter-spacing: 0.06em;
    color: #F2EFE9;
  }
</style>
</head>
<body>
  <div class="iso-grid"></div>
  <div class="vignette"></div>
  <div class="safe-zone">
    <div class="emblem-circle">KT</div>
    <div class="text-col">
      <div class="eyebrow"><span class="dot"></span> 3D İZOMETRİK TARİH DİORAMASI</div>
      <h1>KATMAN TARİH</h1>
      <div class="tagline">Şehirlerin ve efsane yapıların binlerce yıllık evrimi · 90 saniyede</div>
      <div class="timeline-strip">
        <div class="t-node"></div><div class="t-line"></div>
        <div class="t-node"></div><div class="t-line"></div>
        <div class="t-node"></div><div class="t-line"></div>
        <div class="t-node"></div><div class="t-line"></div>
        <div class="t-node"></div>
        <div class="handle-pill">@katmantarih3d</div>
      </div>
    </div>
  </div>
</body>
</html>`;

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const executablePath = findChromeExecutable();
  const browser = await puppeteer.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  try {
    const page = await browser.newPage();

    // 1. Render 1080x1080 Profile Logo
    await page.setViewport({ width: 1080, height: 1080, deviceScaleFactor: 1 });
    await page.setContent(LOGO_HTML, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.fonts.ready);
    const logoPath = path.join(OUT_DIR, 'katman-tarih-logo.png');
    await page.screenshot({ path: logoPath, type: 'png' });
    console.log(`[Brand] ✓ Logo saved: ${logoPath}`);

    // 2. Render 2560x1440 YouTube Banner
    const bannerPage = await browser.newPage();
    await bannerPage.setViewport({ width: 2560, height: 1440, deviceScaleFactor: 1 });
    await bannerPage.setContent(BANNER_HTML, { waitUntil: 'domcontentloaded' });
    await bannerPage.evaluate(() => document.fonts.ready);
    const bannerPath = path.join(OUT_DIR, 'katman-tarih-banner.png');
    await bannerPage.screenshot({ path: bannerPath, type: 'png' });
    console.log(`[Brand] ✓ Banner saved: ${bannerPath}`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('[Brand Error]', err);
  process.exit(1);
});
