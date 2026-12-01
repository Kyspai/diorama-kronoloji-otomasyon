import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { createStaticServer, PROJECT_ROOT } from '../scripts/serve.mjs';
import { generateSoundscape } from '../audio/generate-soundscape.mjs';
import { prepareSyncedVoiceover, mixSyncedVoiceover } from '../audio/generate-voiceover.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function findChromeExecutable() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates = process.platform === 'win32'
    ? [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      ]
    : [
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable',
        '/usr/bin/chromium-browser',
        '/usr/bin/chromium',
      ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return undefined;
}

function parseArgs(argv) {
  const opts = {
    episode: 'demo-diorama',
    lang: 'tr',
    fps: 30,
    preview: false,
    maxSeconds: null,
    voice: true,
    workers: process.platform === 'linux' ? 2 : 1,
  };
  for (const arg of argv.slice(2)) {
    if (arg.startsWith('--episode=')) opts.episode = arg.split('=')[1];
    else if (arg.startsWith('--lang=')) opts.lang = arg.split('=')[1];
    else if (arg.startsWith('--fps=')) opts.fps = Number(arg.split('=')[1]) || 30;
    else if (arg.startsWith('--workers=')) opts.workers = Math.max(1, Math.min(4, Number(arg.split('=')[1]) || 1));
    else if (arg === '--no-voice') opts.voice = false;
    else if (arg === '--voice') opts.voice = true;
    else if (arg === '--preview') {
      opts.preview = true;
      opts.fps = 15;
      opts.maxSeconds = 6;
    } else if (arg.startsWith('--seconds=')) {
      opts.maxSeconds = Number(arg.split('=')[1]);
    }
  }
  return opts;
}

async function launchIsolatedBrowser(isCloud) {
  const executablePath = findChromeExecutable();
  const vpW = isCloud ? 720 : 1080;
  const vpH = isCloud ? 1280 : 1920;
  const launchArgs = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-gl=angle',
    `--window-size=${vpW},${vpH}`,
  ];
  if (process.platform === 'linux') {
    launchArgs.push('--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader');
  }
  return puppeteer.launch({
    headless: true,
    executablePath,
    protocolTimeout: 120000,
    args: launchArgs,
  });
}

async function renderFrameShard({
  shardIdx,
  startFrame,
  endFrame,
  fps,
  url,
  sharedBrowser,
  isCloud,
  shardMp4,
  episode,
  lang,
}) {
  // On Linux cloud, each shard uses its own isolated Chromium process to avoid SwiftShader compositor deadlocks
  const ownBrowser = !sharedBrowser ? await launchIsolatedBrowser(isCloud) : null;
  const browser = sharedBrowser || ownBrowser;
  const vpW = isCloud ? 720 : 1080;
  const vpH = isCloud ? 1280 : 1920;

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: vpW, height: vpH, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(url, { waitUntil: 'networkidle0', timeout: 45000 });
    await page.waitForFunction(() => Boolean(window.dioramaEngine?.ready || window.__DIORAMA_ERROR__), {
      timeout: 30000,
    });
    const initErr = await page.evaluate(() => window.__DIORAMA_ERROR__ || null);
    if (initErr) throw new Error(`DioramaEngine init error (shard ${shardIdx}): ${initErr}`);

    const vfArgs = isCloud ? ['-vf', 'scale=1080:1920:flags=lanczos'] : [];
    const ff = spawn(
      'ffmpeg',
      [
        '-y',
        '-f', 'image2pipe',
        '-vcodec', 'mjpeg',
        '-r', String(fps),
        '-i', 'pipe:0',
        ...vfArgs,
        '-c:v', 'libx264',
        '-preset', isCloud ? 'veryfast' : 'medium',
        '-crf', '18',
        '-pix_fmt', 'yuv420p',
        shardMp4,
      ],
      { stdio: ['pipe', 'ignore', 'pipe'] }
    );
    let ffStderr = '';
    ff.stderr.on('data', (c) => { ffStderr += c.toString(); });

    const total = endFrame - startFrame;
    const startMs = Date.now();
    for (let f = startFrame; f < endFrame; f++) {
      await page.evaluate((sec) => window.dioramaEngine.seekTo(sec), f / fps);
      const buf = await page.screenshot({ type: 'jpeg', quality: 90 });
      if (!ff.stdin.write(buf)) {
        await new Promise((r) => ff.stdin.once('drain', r));
      }
      const done = f - startFrame + 1;
      if (done % Math.max(1, Math.floor(fps * 5)) === 0 || done === total) {
        const pct = ((done / total) * 100).toFixed(0);
        const elapsed = ((Date.now() - startMs) / 1000).toFixed(0);
        console.log(`[Render ${episode} (${lang.toUpperCase()}) S${shardIdx + 1}] ${done}/${total} (${pct}%) - ${elapsed}s`);
      }
    }

    ff.stdin.end();
    const code = await new Promise((r) => ff.on('close', r));
    await page.close();
    if (code !== 0) throw new Error(`FFmpeg shard ${shardIdx} exited ${code}:\n${ffStderr}`);
    if (errors.length) console.warn(`[Shard ${shardIdx}] Warnings:`, errors);
    return shardMp4;
  } finally {
    if (ownBrowser) await ownBrowser.close();
  }
}

export async function renderEpisodeLanguage({
  episode,
  lang,
  fps = 30,
  maxSeconds = null,
  workers = 1,
  serverPort,
  browser,
  audioPath,
  outputDir,
  suffix = '',
  timingRelUrl = '',
}) {
  const isCloud = process.platform === 'linux';
  const cloudParam = isCloud ? '&cloud=1' : '';
  const timingParam = timingRelUrl ? `&timing=${encodeURIComponent(timingRelUrl)}` : '';
  const url = `http://127.0.0.1:${serverPort}/engine/index.html?episode=${encodeURIComponent(episode)}&lang=${lang}&render=1${cloudParam}${timingParam}`;

  // Probe total episode duration cleanly
  const probePage = await browser.newPage();
  await probePage.setViewport({ width: isCloud ? 720 : 1080, height: isCloud ? 1280 : 1920, deviceScaleFactor: 1 });
  await probePage.goto(url, { waitUntil: 'networkidle0', timeout: 45000 });
  await probePage.waitForFunction(() => Boolean(window.dioramaEngine?.ready || window.__DIORAMA_ERROR__), {
    timeout: 30000,
  });
  const initErr = await probePage.evaluate(() => window.__DIORAMA_ERROR__ || null);
  if (initErr) {
    await probePage.close();
    throw new Error(`DioramaEngine init error: ${initErr}`);
  }
  const fullDuration = await probePage.evaluate(() => window.dioramaEngine.durationSec);
  await probePage.close();

  const renderDuration = maxSeconds ? Math.min(fullDuration, maxSeconds) : fullDuration;
  const totalFrames = Math.ceil(renderDuration * fps);
  const outMp4 = path.join(outputDir, `${episode}-${lang}${suffix}.mp4`);

  const numWorkers = Math.max(1, Math.min(workers, Math.floor(totalFrames / 30) || 1));
  console.log(`[Render ${episode} (${lang.toUpperCase()})] ${totalFrames} frames @ ${fps}fps using ${numWorkers} isolated worker(s)...`);

  const chunkSize = Math.ceil(totalFrames / numWorkers);
  const shardPaths = [];
  const tasks = [];
  for (let w = 0; w < numWorkers; w++) {
    const startFrame = w * chunkSize;
    const endFrame = Math.min(totalFrames, startFrame + chunkSize);
    if (startFrame >= endFrame) break;
    const shardMp4 = path.join(outputDir, `.shard-${lang}-${w}.mp4`);
    shardPaths.push(shardMp4);
    tasks.push(
      renderFrameShard({
        shardIdx: w,
        startFrame,
        endFrame,
        fps,
        url,
        sharedBrowser: numWorkers === 1 ? browser : null,
        isCloud,
        shardMp4,
        episode,
        lang,
      })
    );
  }

  await Promise.all(tasks);

  // Losslessly concatenate shards + mux audio track into final faststart MP4
  const concatListPath = path.join(outputDir, `.concat-${lang}.txt`);
  fs.writeFileSync(
    concatListPath,
    shardPaths.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n'),
    'utf-8'
  );

  const muxArgs = [
    '-y',
    '-f', 'concat',
    '-safe', '0',
    '-i', concatListPath,
    '-i', audioPath,
    '-t', renderDuration.toFixed(2),
    '-c:v', 'copy',
    '-c:a', 'aac',
    '-b:a', '192k',
    '-movflags', '+faststart',
    '-shortest',
    outMp4,
  ];

  const ffMux = spawn('ffmpeg', muxArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
  let muxErr = '';
  ffMux.stderr.on('data', (c) => { muxErr += c.toString(); });
  const exitCode = await new Promise((r) => ffMux.on('close', r));

  // Cleanup temp shard files
  for (const p of shardPaths) {
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  if (fs.existsSync(concatListPath)) fs.unlinkSync(concatListPath);

  if (exitCode !== 0) {
    throw new Error(`FFmpeg mux exited with code ${exitCode}:\n${muxErr}`);
  }

  return { outMp4, totalFrames, renderDuration };
}

async function main() {
  const opts = parseArgs(process.argv);
  const langs = opts.lang === 'both' ? ['tr', 'en'] : [opts.lang === 'en' ? 'en' : 'tr'];
  const outputDir = path.join(PROJECT_ROOT, 'output', opts.episode);
  fs.mkdirSync(outputDir, { recursive: true });

  // 1. Prepare synced TTS & era-aligned audio tracks BEFORE spinning up WebGL workers
  const preparedByLang = {};
  for (const lang of langs) {
    const langSoundscapePath = path.join(outputDir, `${opts.episode}-${lang}-soundscape.wav`);
    let timing = null;
    let timingRelUrl = '';
    let finalAudioPath = langSoundscapePath;

    if (opts.voice && !opts.preview) {
      const prepared = await prepareSyncedVoiceover({ episodeSlug: opts.episode, lang });
      timing = prepared.timing;
      timingRelUrl = `/output/${encodeURIComponent(opts.episode)}/timing-${lang}.json`;

      console.log(`[Audio] Synthesizing voice-synced soundscape for '${opts.episode}' (${lang})...`);
      generateSoundscape(opts.episode, langSoundscapePath, opts.maxSeconds, timing);

      const mixedPath = path.join(outputDir, `${opts.episode}-${lang}-voiced.wav`);
      finalAudioPath = mixSyncedVoiceover({
        soundscapeWavPath: langSoundscapePath,
        mixedOutWavPath: mixedPath,
        timing,
      });
    } else {
      console.log(`[Audio] Synthesizing soundscape for '${opts.episode}' (${lang})...`);
      generateSoundscape(opts.episode, langSoundscapePath, opts.maxSeconds);
    }

    preparedByLang[lang] = { finalAudioPath, timingRelUrl };
  }

  // 2. Start ephemeral static server
  const server = createStaticServer(PROJECT_ROOT);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  // 3. Launch headless browser with WebGL enabled
  const executablePath = findChromeExecutable();
  console.log(`[Browser] Launching headless Chromium${executablePath ? ` (${path.basename(executablePath)})` : ''}...`);
  const launchArgs = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-gl=angle',
    '--window-size=1080,1920',
  ];
  if (process.platform === 'linux') {
    launchArgs.push('--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader');
  }

  const browser = await puppeteer.launch({
    headless: true,
    executablePath,
    args: launchArgs,
  });

  try {
    for (const lang of langs) {
      const { finalAudioPath, timingRelUrl } = preparedByLang[lang];
      const result = await renderEpisodeLanguage({
        episode: opts.episode,
        lang,
        fps: opts.fps,
        maxSeconds: opts.maxSeconds,
        workers: opts.workers,
        serverPort: port,
        browser,
        audioPath: finalAudioPath,
        outputDir,
        suffix: opts.preview ? '-preview' : '',
        timingRelUrl,
      });
      console.log(`[Done] Saved ${result.outMp4} (${result.renderDuration.toFixed(1)}s @ ${opts.fps}fps)`);
    }
  } finally {
    await browser.close();
    server.close();
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((err) => {
    console.error('[Render Error]', err);
    process.exit(1);
  });
}
