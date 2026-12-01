import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer';
import { createStaticServer, PROJECT_ROOT } from './serve.mjs';
import { findChromeExecutable, renderEpisodeLanguage } from '../render/render-video.mjs';
import { generateSoundscape } from '../audio/generate-soundscape.mjs';

async function runVerification() {
  const argEp = process.argv.find((a) => a.startsWith('--episode='))?.split('=')[1];
  const framesOnly = process.argv.includes('--frames-only');
  const episode = argEp || 'demo-diorama';
  const outDir = path.join(PROJECT_ROOT, 'output', episode);
  const framesDir = path.join(outDir, 'verify-frames');
  fs.mkdirSync(framesDir, { recursive: true });

  const server = createStaticServer(PROJECT_ROOT);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  const executablePath = findChromeExecutable();
  console.log(`[Verify] Using browser: ${executablePath || 'bundled chromium'}`);

  const browser = await puppeteer.launch({
    headless: true,
    executablePath,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--use-gl=angle',
      '--window-size=1080,1920',
    ],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    const url = `http://127.0.0.1:${port}/engine/index.html?episode=${episode}&lang=tr&render=1`;
    await page.goto(url, { waitUntil: 'networkidle0', timeout: 30000 });
    await page.waitForFunction(() => Boolean(window.dioramaEngine?.ready || window.__DIORAMA_ERROR__), {
      timeout: 20000,
    });

    const initErr = await page.evaluate(() => window.__DIORAMA_ERROR__ || null);
    if (initErr) throw new Error(`Init error: ${initErr}`);

    const duration = await page.evaluate(() => window.dioramaEngine.durationSec);
    console.log(`[Verify] Engine ready! Full episode duration: ${duration.toFixed(2)}s`);

    // Capture 6 key v2 milestone screenshots
    const checkpoints = [
      { name: '01-dawn-origin-tr.png', t: 2.0, lang: 'tr' },
      { name: '02-secret-100m-tr.png', t: 24.5, lang: 'tr' },
      { name: '03-siege-red-drop-tr.png', t: 31.8, lang: 'tr' },
      { name: '04-winter-snow-tr.png', t: 46.5, lang: 'tr' },
      { name: '05-split-wipe-finale-tr.png', t: duration - 7.0, lang: 'tr' },
      { name: '06-outro-cta-en.png', t: duration - 1.5, lang: 'en' },
    ];

    for (const cp of checkpoints) {
      await page.evaluate(({ sec, lang }) => {
        window.dioramaEngine.setLanguage(lang);
        window.dioramaEngine.seekTo(sec);
      }, { sec: cp.t, lang: cp.lang });
      const fp = path.join(framesDir, cp.name);
      await page.screenshot({ path: fp, type: 'png' });
      console.log(`[Verify] Captured ${cp.name} @ t=${cp.t.toFixed(1)}s (${cp.lang.toUpperCase()})`);
    }
    await page.close();

    if (errors.length > 0) {
      throw new Error(`Console/page errors detected:\n${errors.join('\n')}`);
    }

    if (framesOnly) {
      console.log('[Verify] Frames-only check completed cleanly.');
      return;
    }

    // Generate short 4-second preview MP4 with audio to prove full Three.js -> Puppeteer -> FFmpeg pipe
    const audioPath = path.join(outDir, `${episode}-verify.wav`);
    generateSoundscape(episode, audioPath, 4.0);
    const res = await renderEpisodeLanguage({
      episode,
      lang: 'tr',
      fps: 15,
      maxSeconds: 4.0,
      serverPort: port,
      browser,
      audioPath,
      outputDir: outDir,
      suffix: '-smoke',
    });
    console.log(`[Verify] Smoke MP4 rendered successfully: ${res.outMp4}`);
  } finally {
    await browser.close();
    server.close();
  }
}

runVerification().catch((err) => {
  console.error('[Verify FAILED]', err);
  process.exit(1);
});
