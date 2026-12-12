import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { findChromeExecutable } from '../render/render-video.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

async function main() {
  const imgPath = process.argv[2];
  const outMp4 = process.argv[3] || path.join(PROJECT_ROOT, 'output', 'intro-test', 'istanbul-1453-intro-3s.mp4');
  const titleTop = process.argv[4] || '22 NİSAN 1453 · İSTANBUL';
  const titleMain = process.argv[5] || '72 GEMİ, TEK GECE';
  const titleSub = process.argv[6] || 'Denize değmeden tepeleri aşan donanma';

  if (!imgPath || !fs.existsSync(imgPath)) {
    throw new Error(`Image not found: ${imgPath}`);
  }
  fs.mkdirSync(path.dirname(outMp4), { recursive: true });

  const imgDataUrl = 'data:image/jpeg;base64,' + fs.readFileSync(imgPath).toString('base64');
  const bgMusic = path.join(PROJECT_ROOT, 'audio', 'assets', 'default-bg.mp3');

  const fps = 30;
  const durationSec = 3.2;
  const totalFrames = Math.ceil(durationSec * fps);

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    *{margin:0;padding:0;box-sizing:border-box}
    html,body,canvas{width:1080px;height:1920px;overflow:hidden;background:#0a0b0e;display:block}
  </style></head><body><canvas id="c" width="1080" height="1920"></canvas><script>
    const W = 1080, H = 1920;
    const ctx = document.getElementById('c').getContext('2d');
    const img = new Image();
    img.src = ${JSON.stringify(imgDataUrl)};
    const imgReady = new Promise(r => img.onload = r);

    // Deterministic glowing fire embers
    let seed = 1453;
    function rand(){ seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    const embers = Array.from({length: 65}, () => ({
      x: rand() * W,
      y: 700 + rand() * 1300,
      vx: -35 + rand() * 90,
      vy: -(90 + rand() * 190),
      r: 2 + rand() * 5.5,
      phase: rand() * 6.28,
    }));

    function spring(t, delay, dur){
      const x = (t - delay) / dur;
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      return 1 - Math.exp(-6.5 * x) * Math.cos(10.5 * x);
    }
    function rr(x,y,w,h,r){
      ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r);
      ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath();
    }

    window.renderIntroFrame = async function(t) {
      await imgReady;
      const p = Math.min(1, t / ${durationSec});

      // Smooth IMAX push-in zoom (1.0 -> 1.11) + subtle drift
      const scale = 1.0 + 0.11 * (1 - Math.pow(1 - p, 2));
      const panX = Math.sin(p * Math.PI) * -14;
      const panY = -18 * p;

      ctx.save();
      ctx.translate(W/2 + panX, H/2 + panY);
      ctx.scale(scale, scale);
      // Cover fit
      const arImg = img.width / img.height;
      const arCan = W / H;
      let dw = W, dh = H;
      if (arImg > arCan) { dh = H; dw = H * arImg; } else { dw = W; dh = W / arImg; }
      ctx.drawImage(img, -dw/2, -dh/2, dw, dh);
      ctx.restore();

      // Subtle warm torch flicker overlay
      const flicker = 0.06 + 0.04 * Math.sin(t * 21) * Math.cos(t * 13);
      const warm = ctx.createRadialGradient(W*0.52, H*0.62, 60, W*0.52, H*0.62, 720);
      warm.addColorStop(0, 'rgba(255, 145, 45, ' + flicker.toFixed(3) + ')');
      warm.addColorStop(1, 'rgba(255, 120, 30, 0)');
      ctx.fillStyle = warm;
      ctx.fillRect(0, 0, W, H);

      // Rising glowing embers
      for (const e of embers) {
        const ex = (e.x + e.vx * t + Math.sin(t * 4 + e.phase) * 18 + W) % W;
        const ey = e.y + e.vy * t;
        if (ey < -20 || ey > H + 20) continue;
        const alpha = Math.max(0, Math.min(1, 0.55 + 0.45 * Math.sin(t * 9 + e.phase)));
        ctx.save();
        ctx.shadowColor = '#ff8c24';
        ctx.shadowBlur = 14;
        ctx.fillStyle = 'rgba(255, 210, 110, ' + alpha.toFixed(2) + ')';
        ctx.beginPath(); ctx.arc(ex, ey, e.r, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }

      // Dramatic cinematic top & bottom gradient scrims
      const topGrad = ctx.createLinearGradient(0, 0, 0, 420);
      topGrad.addColorStop(0, 'rgba(8, 11, 18, 0.78)');
      topGrad.addColorStop(1, 'rgba(8, 11, 18, 0)');
      ctx.fillStyle = topGrad; ctx.fillRect(0, 0, W, 420);

      const botGrad = ctx.createLinearGradient(0, H - 560, 0, H);
      botGrad.addColorStop(0, 'rgba(8, 11, 18, 0)');
      botGrad.addColorStop(0.55, 'rgba(8, 11, 18, 0.72)');
      botGrad.addColorStop(1, 'rgba(8, 11, 18, 0.94)');
      ctx.fillStyle = botGrad; ctx.fillRect(0, H - 560, W, 560);

      // Top brand badge
      const sBrand = spring(t, 0.05, 0.45);
      ctx.save();
      ctx.translate(W/2, 160);
      ctx.scale(sBrand, sBrand);
      ctx.fillStyle = 'rgba(18, 25, 38, 0.85)';
      rr(-220, -28, 440, 56, 28); ctx.fill();
      ctx.strokeStyle = '#F4C553'; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = '#F4C553';
      ctx.font = 'bold 24px Georgia, serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(${JSON.stringify(titleTop)}, 0, 1);
      ctx.restore();

      // Main dramatic golden title slam
      const sMain = spring(t, 0.20, 0.55);
      ctx.save();
      ctx.translate(W/2, 1525);
      ctx.scale(sMain, sMain);
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = 28;
      ctx.fillStyle = '#F6CA5E';
      ctx.font = '900 84px Georgia, serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(${JSON.stringify(titleMain)}, 0, 0);

      ctx.shadowBlur = 14;
      ctx.fillStyle = '#F4EFE4';
      ctx.font = '600 34px "Segoe UI", Arial, sans-serif';
      ctx.fillText(${JSON.stringify(titleSub)}, 0, 74);
      ctx.restore();

      // Quick fade-in at 0..0.18s and crisp transition flash at end 3.0..3.2s
      if (t < 0.18) {
        ctx.fillStyle = 'rgba(0,0,0,' + (1 - t/0.18).toFixed(3) + ')';
        ctx.fillRect(0, 0, W, H);
      }
      if (t > 2.95) {
        ctx.fillStyle = 'rgba(15,12,8,' + ((t - 2.95)/0.25).toFixed(3) + ')';
        ctx.fillRect(0, 0, W, H);
      }
    };
  </script></body></html>`;

  const browser = await puppeteer.launch({
    headless: true,
    executablePath: findChromeExecutable(),
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1080,1920'],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'load' });

    const ffmpegArgs = [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-framerate', String(fps),
      '-i', 'pipe:0',
    ];
    if (fs.existsSync(bgMusic)) {
      ffmpegArgs.push(
        '-ss', '2',
        '-t', String(durationSec),
        '-i', bgMusic,
        '-filter_complex', '[1:a]afade=t=in:st=0:d=0.4,afade=t=out:st=2.7:d=0.5,volume=0.85[a]',
        '-map', '0:v:0',
        '-map', '[a]',
        '-c:a', 'aac',
        '-b:a', '192k',
      );
    } else {
      ffmpegArgs.push('-map', '0:v:0');
    }
    ffmpegArgs.push(
      '-c:v', 'libx264',
      '-preset', 'fast',
      '-crf', '17',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      '-shortest',
      outMp4,
    );

    const ff = spawn('ffmpeg', ffmpegArgs, { stdio: ['pipe', 'inherit', 'pipe'] });
    let errTxt = '';
    ff.stderr.on('data', d => { errTxt += d.toString(); });
    const done = new Promise((res, rej) => ff.on('close', c => c === 0 ? res() : rej(new Error(errTxt.slice(-600)))));

    for (let f = 0; f < totalFrames; f++) {
      await page.evaluate((t) => window.renderIntroFrame(t), f / fps);
      const buf = await page.screenshot({ type: 'jpeg', quality: 95 });
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    }
    ff.stdin.end();
    await done;
    console.log(`[Intro Done] Saved ${outMp4} (${durationSec}s @ ${fps}fps)`);
  } finally {
    await browser.close();
  }
}

main().catch(e => { console.error(e); process.exit(1); });
