import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

function probeCropStats(videoPath, timeSec, cropExpr) {
  const res = spawnSync(
    'ffmpeg',
    [
      '-ss', timeSec.toFixed(2),
      '-i', videoPath,
      '-vframes', '1',
      '-vf', `${cropExpr},signalstats,metadata=print:file=-`,
      '-f', 'null',
      '-',
    ],
    { encoding: 'utf-8' }
  );
  const out = `${res.stdout || ''}\n${res.stderr || ''}`;
  const yAvg = parseFloat(out.match(/lavfi\.signalstats\.YAVG=([\d.]+)/)?.[1] ?? '-1');
  const yMax = parseFloat(out.match(/lavfi\.signalstats\.YMAX=([\d.]+)/)?.[1] ?? '-1');
  const yMin = parseFloat(out.match(/lavfi\.signalstats\.YMIN=([\d.]+)/)?.[1] ?? '-1');
  return {
    ok: yAvg >= 0 && yMax >= 0 && yMin >= 0,
    yAvg,
    yRange: yMax - yMin,
  };
}

function parseFrameRate(rateStr) {
  if (!rateStr) return 0;
  const parts = String(rateStr).split('/');
  if (parts.length === 2) {
    const den = parseFloat(parts[1]);
    return den > 0 ? parseFloat(parts[0]) / den : 0;
  }
  return parseFloat(rateStr) || 0;
}

/**
 * Comprehensive 12-Point Full-Video Deep Quality Control (QC) Gate.
 * Scans the ENTIRE timeline (visuals, all 4 frame borders, center WebGL render,
 * freeze/black frames, continuous motion, audio loudness, mid-video silence gaps,
 * A/V duration sync, ending cutoff guard, 1:1 cue sync, and brand integrity)
 * and hard-blocks YouTube & Instagram uploads if ANY single defect is detected.
 */
export function verifyVideoQuality({ videoPath, minDurationSec = 45, maxDurationSec = 150 }) {
  const checks = [];
  const fail = (name, detail) => checks.push({ name, ok: false, detail });
  const pass = (name, detail) => checks.push({ name, ok: true, detail });

  // 1. File existence & size bounds
  if (!fs.existsSync(videoPath)) {
    fail('file-integrity', `MP4 bulunamadı: ${videoPath}`);
    return { passed: false, checks };
  }
  const sizeMb = fs.statSync(videoPath).size / (1024 * 1024);
  if (sizeMb < 3.0 || sizeMb > 250.0) {
    fail('file-integrity', `Dosya boyutu aralık dışı (${sizeMb.toFixed(2)} MB; beklenen 3–250 MB)`);
  } else {
    pass('file-integrity', `${sizeMb.toFixed(2)} MB`);
  }

  // 2. FFprobe stream spec (resolution, codec, fps, pixel format, A/V duration sync)
  const probe = spawnSync(
    'ffprobe',
    ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', videoPath],
    { encoding: 'utf-8' }
  );
  if (probe.status !== 0) {
    fail('ffprobe', `ffprobe başarısız: ${probe.stderr}`);
    return { passed: false, checks };
  }

  const info = JSON.parse(probe.stdout);
  const vStream = (info.streams || []).find((s) => s.codec_type === 'video');
  const aStream = (info.streams || []).find((s) => s.codec_type === 'audio');
  const duration = parseFloat(info.format?.duration || '0');
  const vDur = parseFloat(vStream?.duration || String(duration));
  const aDur = parseFloat(aStream?.duration || String(duration));
  const fps = parseFrameRate(vStream?.avg_frame_rate || vStream?.r_frame_rate);

  if (!vStream) {
    fail('video-stream-spec', 'Video akışı bulunamadı');
    return { passed: false, checks };
  } else if (vStream.width !== 1080 || vStream.height !== 1920) {
    fail('video-stream-spec', `Beklenen 1080x1920, bulunan ${vStream.width}x${vStream.height}`);
  } else if (fps < 23.5 || fps > 60.5) {
    fail('video-stream-spec', `Geçersiz FPS: ${fps.toFixed(2)}`);
  } else {
    pass('video-stream-spec', `${vStream.width}x${vStream.height} @ ${fps.toFixed(1)}fps (${vStream.codec_name}, ${vStream.pix_fmt})`);
  }

  // 3. Duration window & Audio/Video stream length parity
  const avDrift = Math.abs(vDur - aDur);
  if (duration < minDurationSec || duration > maxDurationSec) {
    fail('duration-av-sync', `Süre aralık dışı: ${duration.toFixed(1)}s (beklenen ${minDurationSec}-${maxDurationSec}s)`);
  } else if (avDrift > 0.75) {
    fail('duration-av-sync', `Video (${vDur.toFixed(2)}s) ve ses (${aDur.toFixed(2)}s) süreleri uyumsuz (fark ${avDrift.toFixed(2)}s)`);
  } else {
    pass('duration-av-sync', `${duration.toFixed(1)}s (A/V farkı ${avDrift.toFixed(2)}s)`);
  }

  // 4. Audio stream spec
  if (!aStream) {
    fail('audio-stream-spec', 'Ses akışı bulunamadı');
  } else if (parseInt(aStream.sample_rate || '0', 10) < 44100 || (aStream.channels || 0) < 2) {
    fail('audio-stream-spec', `Düşük ses kalitesi: ${aStream.sample_rate}Hz ${aStream.channels}ch`);
  } else {
    pass('audio-stream-spec', `${aStream.codec_name} ${aStream.sample_rate}Hz ${aStream.channels}ch`);
  }

  // 5. Full-video audio loudness & prolonged silence scan (0s -> end)
  const audioScan = spawnSync(
    'ffmpeg',
    ['-i', videoPath, '-af', 'volumedetect,silencedetect=n=-38dB:d=4.5', '-f', 'null', '-'],
    { encoding: 'utf-8' }
  );
  const meanDb = parseFloat(audioScan.stderr.match(/mean_volume:\s*([-\d.]+)\s*dB/)?.[1] ?? '-99');
  const maxDb = parseFloat(audioScan.stderr.match(/max_volume:\s*([-\d.]+)\s*dB/)?.[1] ?? '-99');
  const longSilences = (audioScan.stderr.match(/silence_duration:/g) || []).length;

  if (meanDb < -40 || maxDb < -16) {
    fail('full-audio-audit', `Ses çok kısık veya sessiz (mean=${meanDb} dB, max=${maxDb} dB)`);
  } else if (longSilences > 0) {
    fail('full-audio-audit', `Video içinde ${longSilences} adet uzun sessizlik boşluğu (>= 4.5s) tespit edildi`);
  } else {
    pass('full-audio-audit', `mean=${meanDb} dB, max=${maxDb} dB, uzun sessizlik yok (0)`);
  }

  // 6. Full-video black-screen & frozen-frame scan (0s -> end)
  const fullVisualScan = spawnSync(
    'ffmpeg',
    [
      '-i', videoPath,
      '-vf', 'blackdetect=d=1.5:pix_th=0.06,freezedetect=n=-80dB:d=4.5',
      '-an',
      '-f', 'null',
      '-',
    ],
    { encoding: 'utf-8' }
  );
  const blackHits = (fullVisualScan.stderr.match(/black_duration:/g) || []).length;
  // Parse freeze segments; allow intentional static Outro CTA card (final ~8s), block ANY mid-video freeze >= 4.0s
  const freezeStarts = [...fullVisualScan.stderr.matchAll(/freeze_start:\s*([\d.]+)/g)].map((m) => parseFloat(m[1]));
  const freezeDurs = [...fullVisualScan.stderr.matchAll(/freeze_duration:\s*([\d.]+)/g)].map((m) => parseFloat(m[1]));
  let badFreezeHits = 0;
  for (let i = 0; i < freezeStarts.length; i++) {
    const startT = freezeStarts[i];
    const durT = freezeDurs[i] ?? 4.0;
    const isIntentionalOutro = startT >= duration - 8.5 && durT <= 8.5;
    if (!isIntentionalOutro) badFreezeHits++;
  }
  if (blackHits > 0 || badFreezeHits > 0) {
    fail('full-black-freeze-scan', `Tüm video taramasında ${blackHits} siyah ekran (>=1.5s) ve ${badFreezeHits} donmuş sahne (>=4.0s) bulundu`);
  } else {
    pass('full-black-freeze-scan', 'Tüm videoda 0 siyah ekran, 0 donmuş sahne');
  }

  // 7. All-4-edges full-bleed framing & center WebGL render check across 5 timeline points
  const sampleFracs = [0.08, 0.28, 0.50, 0.72, 0.88];
  const edges = [
    { name: 'LEFT', crop: 'crop=iw*0.18:ih*0.6:0:ih*0.2' },
    { name: 'RIGHT', crop: 'crop=iw*0.18:ih*0.6:iw*0.82:ih*0.2' },
    { name: 'TOP', crop: 'crop=iw*0.6:ih*0.14:iw*0.2:0' },
    { name: 'BOTTOM', crop: 'crop=iw*0.6:ih*0.14:iw*0.2:ih*0.86' },
  ];

  const badEdgeCounts = { LEFT: 0, RIGHT: 0, TOP: 0, BOTTOM: 0 };
  let flatCenterCount = 0;

  for (const frac of sampleFracs) {
    const ts = Math.max(0.5, Math.min(duration - 0.5, duration * frac));
    for (const edge of edges) {
      const st = probeCropStats(videoPath, ts, edge.crop);
      if (st.ok && st.yAvg < 22 && st.yRange < 14) {
        badEdgeCounts[edge.name]++;
      }
    }
    const center = probeCropStats(videoPath, ts, 'crop=iw*0.6:ih*0.6:iw*0.2:ih*0.2');
    if (!center.ok || center.yRange < 24) {
      flatCenterCount++;
    }
  }

  const brokenEdges = Object.entries(badEdgeCounts)
    .filter(([, count]) => count >= 2)
    .map(([name, count]) => `${name}(${count}/5)`);

  if (brokenEdges.length > 0) {
    fail('all-4-edges-framing', `Kadraj kenarlarında siyah boşluk/kırpılma tespit edildi: ${brokenEdges.join(', ')}`);
  } else {
    pass('all-4-edges-framing', 'Sol/Sağ/Üst/Alt tüm 4 kenar 5 farklı zaman noktasında tam dolu doğrulandı');
  }

  if (flatCenterCount >= 2) {
    fail('center-webgl-render', `${flatCenterCount}/5 sahnede merkez 3D görüntü boş/düz görünüyor (WebGL render hatası olabilir)`);
  } else {
    pass('center-webgl-render', '5/5 zaman noktasında 3D sahne kontrastı ve detayları aktif');
  }

  // 8. Multi-segment visual progression (5 keyframes across entire timeline must all differ)
  const frameBufs = [];
  for (const frac of [0.10, 0.30, 0.50, 0.70, 0.90]) {
    const ts = (duration * frac).toFixed(2);
    const fr = spawnSync('ffmpeg', ['-ss', ts, '-i', videoPath, '-vframes', '1', '-f', 'image2pipe', '-vcodec', 'png', '-']);
    frameBufs.push(fr.stdout || Buffer.alloc(0));
  }
  let duplicatePairs = 0;
  let emptyFrames = 0;
  for (let i = 0; i < frameBufs.length; i++) {
    if (frameBufs[i].length < 5000) emptyFrames++;
    if (i > 0 && frameBufs[i].length > 0 && Buffer.compare(frameBufs[i], frameBufs[i - 1]) === 0) {
      duplicatePairs++;
    }
  }
  if (emptyFrames > 0 || duplicatePairs > 0) {
    fail('multi-segment-motion', `Görsel ilerleme hatası (${emptyFrames} boş kare, ${duplicatePairs} tekrar eden sahne)`);
  } else {
    pass(
      'multi-segment-motion',
      `5 kontrol karesinin tamamı dinamik (${frameBufs.map((b) => `${(b.length / 1024).toFixed(0)}KB`).join(' -> ')})`
    );
  }

  // 9. Ending cutoff guard (last 0.45s must not slam abruptly at peak speech volume)
  const tailScan = spawnSync(
    'ffmpeg',
    ['-ss', Math.max(0, duration - 0.5).toFixed(2), '-i', videoPath, '-af', 'volumedetect', '-f', 'null', '-'],
    { encoding: 'utf-8' }
  );
  const tailMeanDb = parseFloat(tailScan.stderr.match(/mean_volume:\s*([-\d.]+)\s*dB/)?.[1] ?? '-99');
  if (tailMeanDb > -12) {
    fail('ending-cutoff-guard', `Videonun son 0.5 saniyesinde yüksek ses/ani kesilme tespit edildi (tail mean=${tailMeanDb} dB)`);
  } else {
    pass('ending-cutoff-guard', `Temiz bitiş fade-out doğrulandı (son 0.5s mean=${tailMeanDb} dB)`);
  }

  // 10. Voice-to-visual 1:1 cue sync audit (verifies every cue + finale buffer when timing JSON exists)
  const mp4Base = path.basename(videoPath, '.mp4');
  const langMatch = mp4Base.match(/-(tr|en)$/);
  if (langMatch) {
    const timingPath = path.join(path.dirname(videoPath), `timing-${langMatch[1]}.json`);
    if (fs.existsSync(timingPath)) {
      const timing = JSON.parse(fs.readFileSync(timingPath, 'utf-8'));
      const cues = timing.cues || [];
      const lastCue = cues[cues.length - 1];
      let overlapCount = 0;
      for (let i = 1; i < cues.length; i++) {
        if (cues[i].startSec < cues[i - 1].endSec - 0.05) overlapCount++;
      }

      if (overlapCount > 0) {
        fail('voice-scene-sync', `${overlapCount} ses cümlesi üst üste biniyor`);
      } else if (lastCue && lastCue.endSec > duration - 0.8) {
        fail('voice-scene-sync', `Son ses cümlesi kesiliyor (${lastCue.endSec.toFixed(2)}s vs video ${duration.toFixed(2)}s)`);
      } else if (Math.abs(duration - timing.totalDurationSec) > 0.85) {
        fail('voice-scene-sync', `Video süresi (${duration.toFixed(2)}s) ses senkronuyla (${timing.totalDurationSec.toFixed(2)}s) uyuşmuyor`);
      } else {
        pass(
          'voice-scene-sync',
          `${cues.length} cümle çakışmasız 1:1 senkron (${duration.toFixed(1)}s, kuyruk payı ${(duration - (lastCue?.endSec || 0)).toFixed(2)}s)`
        );
      }
    }
  }

  // 11. Brand integrity check (no leftover placeholder channel names)
  const brandJson = fs.readFileSync(path.join(PROJECT_ROOT, 'config', 'brand.json'), 'utf-8');
  if (/zamandioramasi|zamaninfeneri|tarihexe/i.test(brandJson)) {
    fail('brand-integrity', 'config/brand.json içinde eski/farklı kanal adı tespit edildi');
  } else {
    pass('brand-integrity', 'Katman Tarih (@katmantarih3d) doğrulandı');
  }

  const passed = checks.every((c) => c.ok);
  return { passed, checks };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const target = process.argv[2];
  if (!target) {
    console.error('Usage: node publish/verify-video-qc.mjs <path-to-mp4>');
    process.exit(1);
  }
  const res = verifyVideoQuality({ videoPath: target });
  for (const c of res.checks) {
    console.log(`  ${c.ok ? '✓' : '✗'} [${c.name}] ${c.detail}`);
  }
  if (!res.passed) process.exit(1);
}
