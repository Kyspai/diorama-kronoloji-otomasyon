import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer';
import { findChromeExecutable } from '../render/render-video.mjs';
import { generateSoundscape } from '../audio/generate-soundscape.mjs';
import { prepareSyncedVoiceover, mixSyncedVoiceover } from '../audio/generate-voiceover.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = { episode: 'malazgirt-1071-2d', lang: 'tr', fps: 30 };
  for (const arg of argv.slice(2)) {
    if (arg.startsWith('--episode=')) opts.episode = arg.split('=')[1];
    else if (arg.startsWith('--lang=')) opts.lang = arg.split('=')[1];
    else if (arg.startsWith('--fps=')) opts.fps = Number(arg.split('=')[1]) || 30;
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv);
  const epPath = path.join(PROJECT_ROOT, 'episodes', `${opts.episode}.json`);
  if (!fs.existsSync(epPath)) {
    throw new Error(`Episode not found: ${epPath}`);
  }
  const episode = JSON.parse(fs.readFileSync(epPath, 'utf-8'));
  const outDir = path.join(PROJECT_ROOT, 'output', opts.episode);
  fs.mkdirSync(outDir, { recursive: true });

  console.log(`[2D Render] Preparing 1-take Sadaltager TTS for '${opts.episode}' (${opts.lang})...`);
  const prepared = await prepareSyncedVoiceover({
    episodeSlug: opts.episode,
    lang: opts.lang,
  });
  const timing = prepared.timing;

  // Sync every node's exact start & duration to the real Sadaltager voice cues
  const syncedEpisode = JSON.parse(JSON.stringify(episode));
  const nodeCues = (timing.cues || []).filter((c) => c.type === 'node');
  for (let i = 0; i < syncedEpisode.nodes.length; i++) {
    const cue = nodeCues.find((c) => c.nodeIndex === i);
    if (cue && cue.slotDurationSec) {
      syncedEpisode.nodes[i].durationSec = cue.slotDurationSec;
    } else if (Array.isArray(timing.nodeDurations) && timing.nodeDurations[i]) {
      syncedEpisode.nodes[i].durationSec = timing.nodeDurations[i];
    }
  }

  const totalNodesSec = syncedEpisode.nodes.reduce((s, n) => s + (n.durationSec || 4.2), 0);
  const lastCue = (timing.cues || [])[timing.cues.length - 1];
  const lastCueEnd = lastCue ? Number(lastCue.endSec || 0) : 0;
  const baseTotalSec = Number(timing.totalDurationSec) || totalNodesSec;
  const totalSec = +Math.max(baseTotalSec, lastCueEnd > 0 ? lastCueEnd + 1.2 : 0).toFixed(2);

  if (totalSec > Number(timing.totalDurationSec || 0)) {
    const extraTail = +(totalSec - Number(timing.totalDurationSec || totalNodesSec)).toFixed(2);
    timing.totalDurationSec = totalSec;
    timing.outroDurationSec = +(Number(timing.outroDurationSec || 0) + extraTail).toFixed(2);
    if (prepared.timingPath && fs.existsSync(prepared.timingPath)) {
      fs.writeFileSync(prepared.timingPath, JSON.stringify(timing, null, 2), 'utf-8');
      console.log(`[2D Render] Extended end-tail padding to ${totalSec.toFixed(2)}s (+${extraTail.toFixed(2)}s after last cue ${lastCueEnd.toFixed(2)}s) -> ${prepared.timingPath}`);
    }
  }

  // Mix Forest Mist Whispers documentary soundtrack underneath Sadaltager
  const soundscapePath = path.join(outDir, `${opts.episode}-${opts.lang}-bg.wav`);
  generateSoundscape(opts.episode, soundscapePath, null, timing);

  const masteredAudioPath = path.join(outDir, `${opts.episode}-${opts.lang}-voiced.wav`);
  mixSyncedVoiceover({
    soundscapeWavPath: soundscapePath,
    mixedOutWavPath: masteredAudioPath,
    timing,
  });

  const totalFrames = Math.ceil(totalSec * opts.fps);
  const outMp4 = path.join(outDir, `${opts.episode}-${opts.lang}.mp4`);

  const executablePath = findChromeExecutable();
  console.log(`[2D Render] Launching headless Chromium (${totalFrames} frames @ ${opts.fps}fps, ${totalSec.toFixed(1)}s)...`);
  const browser = await puppeteer.launch({
    headless: true,
    executablePath,
    protocolTimeout: 120000,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1080,1920'],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
    const htmlUrl = pathToFileURL(path.join(__dirname, 'canvas-renderer.html')).href;
    await page.goto(htmlUrl, { waitUntil: 'load' });
    await page.evaluate((ep) => window.loadEpisode2D(ep), syncedEpisode);

    const ffmpeg = spawn('ffmpeg', [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-framerate', String(opts.fps),
      '-i', 'pipe:0',
      '-i', masteredAudioPath,
      '-map', '0:v:0',
      '-map', '1:a:0',
      '-c:v', 'libx264',
      '-preset', 'fast',
      '-crf', '18',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-movflags', '+faststart',
      '-shortest',
      outMp4,
    ], { stdio: ['pipe', 'inherit', 'pipe'] });

    let ffmpegErr = '';
    ffmpeg.stderr.on('data', (d) => { ffmpegErr += d.toString(); });
    const ffmpegDone = new Promise((resolve, reject) => {
      ffmpeg.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg exited with code ${code}:\n${ffmpegErr.slice(-800)}`));
      });
    });

    const t0 = Date.now();
    for (let f = 0; f < totalFrames; f++) {
      const timeSec = f / opts.fps;
      await page.evaluate((t) => window.renderFrame2D(t), timeSec);
      const buf = await page.screenshot({ type: 'jpeg', quality: 94 });
      if (!ffmpeg.stdin.write(buf)) {
        await new Promise((r) => ffmpeg.stdin.once('drain', r));
      }
      if ((f + 1) % 180 === 0 || f === totalFrames - 1) {
        const pct = Math.round(((f + 1) / totalFrames) * 100);
        const elapsed = ((Date.now() - t0) / 1000).toFixed(0);
        console.log(`[2D Render ${opts.episode}] ${f + 1}/${totalFrames} (${pct}%) - ${elapsed}s`);
      }
    }
    ffmpeg.stdin.end();
    await ffmpegDone;

    console.log(`[2D Done] Saved ${outMp4} (${totalSec.toFixed(1)}s @ ${opts.fps}fps)`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('[2D Render Error]', err);
  process.exit(1);
});
