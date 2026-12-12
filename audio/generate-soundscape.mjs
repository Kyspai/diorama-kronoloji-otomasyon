import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

/**
 * Synthesizes a rich multi-layered orchestral + era-reactive Foley soundscape:
 * - Opening time-rewind whoosh + chime (during rewindHookSec)
 * - Evolving orchestral cello/strings harmonic progression (D-minor -> Bb -> C -> A)
 * - Coastal sea-breeze ambience
 * - Deep sub-bass siege cannon impacts during siege nodes
 * - Steam train whistle harmonic + rhythmic rail chug during industrial nodes
 */
export function generateSoundscape(episodeSlug, outputWavPath, overrideDurationSec = null, timing = null) {
  const episodePath = path.join(PROJECT_ROOT, 'episodes', `${episodeSlug}.json`);
  const episode = JSON.parse(fs.readFileSync(episodePath, 'utf-8'));

  const rewindSec = timing?.rewindHookSec ?? episode.rewindHookSec ?? 0;
  const nodeDurs = Array.isArray(timing?.nodeDurations) && timing.nodeDurations.length === episode.nodes.length
    ? timing.nodeDurations
    : episode.nodes.map((n) => n.durationSec ?? 7.5);
  const nodesDur = nodeDurs.reduce((acc, d) => acc + d, 0);
  const splitDur = timing?.splitWipeDurationSec ?? episode.splitWipeDurationSec ?? 4.5;
  const outroDur = timing?.outroDurationSec ?? episode.outroDurationSec ?? 4.5;
  const totalDur = overrideDurationSec ?? timing?.totalDurationSec ?? (rewindSec + nodesDur + splitDur + outroDur);

  fs.mkdirSync(path.dirname(outputWavPath), { recursive: true });

  // Collect all siege, industrial & era-transition windows shifted by rewindSec
  let cursor = rewindSec;
  const siegeTerms = [];
  const indTerms = [];
  const transTerms = [];
  for (let i = 0; i < episode.nodes.length; i++) {
    const n = episode.nodes[i];
    const dur = nodeDurs[i];
    if (i > 0) {
      transTerms.push(`exp(-12*pow(t-${cursor.toFixed(2)},2))`);
    }
    if (n.sfx === 'siege') {
      siegeTerms.push(`between(t,${cursor.toFixed(1)},${(cursor + dur).toFixed(1)})`);
    }
    if (n.sfx === 'industrial') {
      indTerms.push(`between(t,${cursor.toFixed(1)},${(cursor + dur).toFixed(1)})`);
    }
    cursor += dur;
  }

  const siegeExpr = siegeTerms.length ? `(${siegeTerms.join('+')})` : '0';
  const indExpr = indTerms.length ? `(${indTerms.join('+')})` : '0';
  const transExpr = transTerms.length ? `(${transTerms.join('+')})` : '0';
  const rewindExpr = rewindSec > 0 ? `between(t,0,${rewindSec.toFixed(2)})` : '0';
  const dStr = totalDur.toFixed(2);
  const fadeOutStart = Math.max(0, totalDur - 2.2).toFixed(2);

  // Drop-in custom orchestral/foley master file override (episode-specific, then channel default Forest Mist Whispers)
  // Mixes subtle era-transition & siege accents underneath the warm -22 LUFS soundtrack so SFX are never silenced.
  const overrideCandidates = [
    ...['.wav', '.mp3', '.m4a'].map((ext) => path.join(PROJECT_ROOT, 'audio', 'assets', `${episodeSlug}${ext}`)),
    path.join(PROJECT_ROOT, 'audio', 'assets', 'default-bg.mp3'),
  ];
  for (const customPath of overrideCandidates) {
    if (fs.existsSync(customPath)) {
      const hasSfxAccents = transTerms.length > 0 || siegeTerms.length > 0 || rewindSec > 0;
      const bgFilter = [
        'highpass=f=45',
        'lowpass=f=5800',
        'loudnorm=I=-22:TP=-2.0:LRA=11',
        'afade=t=in:st=0:d=0.6',
        `afade=t=out:st=${fadeOutStart}:d=2.2`,
      ].join(',');

      if (hasSfxAccents) {
        const sfxExpr = [
          `0.11*${transExpr}*(sin(2*PI*65.4*t)+0.45*sin(2*PI*293.66*t))`,
          `+0.16*${siegeExpr}*sin(2*PI*54*t)*exp(-5.0*mod(t,2.2))`,
          `+0.14*${rewindExpr}*sin(2*PI*(520-210*t)*t)*sin(PI*t/${Math.max(0.5, rewindSec).toFixed(2)})`,
        ].join('');
        const mixedFilter = [
          `[0:a]${bgFilter}[bg]`,
          `aevalsrc=exprs='${sfxExpr}':s=48000:d=${dStr},lowpass=f=900,volume=0.22[tone]`,
          `anoisesrc=color=pink:s=48000:d=${dStr},bandpass=f=480:width_type=q:w=1.4,volume='0.05*${transExpr}+0.07*${rewindExpr}':eval=frame[whoosh]`,
          `[bg][tone][whoosh]amix=inputs=3:duration=first:normalize=0,afade=t=out:st=${fadeOutStart}:d=2.2,alimiter=limit=0.92[out]`,
        ].join(';');
        const resMixed = spawnSync(
          'ffmpeg',
          [
            '-y',
            '-stream_loop', '-1',
            '-i', customPath,
            '-t', dStr,
            '-filter_complex', mixedFilter,
            '-map', '[out]',
            '-ar', '48000',
            '-ac', '2',
            outputWavPath,
          ],
          { stdio: 'pipe', encoding: 'utf-8' }
        );
        if (resMixed.status === 0) {
          console.log(`[Audio] ✓ Using documentary soundtrack + subtle SFX accents: ${path.basename(customPath)} (${totalDur.toFixed(1)}s)`);
          return outputWavPath;
        }
      }

      // Clean fallback: pure soundtrack loop covering full extended duration
      const res = spawnSync(
        'ffmpeg',
        [
          '-y',
          '-stream_loop', '-1',
          '-i', customPath,
          '-t', dStr,
          '-af', bgFilter,
          '-ar', '48000',
          '-ac', '2',
          outputWavPath,
        ],
        { stdio: 'pipe', encoding: 'utf-8' }
      );
      if (res.status === 0) {
        console.log(`[Audio] ✓ Using documentary soundtrack: ${path.basename(customPath)} (${totalDur.toFixed(1)}s)`);
        return outputWavPath;
      }
    }
  }

  const synthFadeOutStart = Math.max(0, totalDur - 2.4).toFixed(2);

  // Layer 0: Lush detuned cello/strings harmonic pad + rewind sweep + era-transition sub-bloom + siege/industrial SFX
  const padExpr = [
    `0.18*sin(2*PI*73.42*t)*(0.75+0.25*sin(2*PI*0.07*t))`,
    `+0.08*sin(2*PI*73.9*t)*(0.7+0.3*cos(2*PI*0.06*t))`,
    `+0.12*sin(2*PI*110.0*t)*(0.7+0.3*sin(2*PI*0.05*t))`,
    `+0.09*sin(2*PI*146.83*t)*(0.65+0.35*cos(2*PI*0.04*t))`,
    `+0.07*sin(2*PI*174.61*t)*(0.55+0.45*sin(2*PI*0.09*t))`,
    `+0.05*sin(2*PI*220.0*t)*(0.5+0.5*sin(2*PI*0.12*t))`,
    `+0.20*${rewindExpr}*sin(2*PI*(520-210*t)*t)*sin(PI*t/${Math.max(0.5, rewindSec).toFixed(2)})`,
    // Subtle deep orchestral bloom & shimmer at every era transition
    `+0.16*${transExpr}*(sin(2*PI*65.4*t)+0.5*sin(2*PI*293.66*t))`,
    `+0.30*${siegeExpr}*sin(2*PI*52*t)*exp(-4.5*mod(t,2.2))`,
    `+0.11*${indExpr}*(sin(2*PI*370*t)+0.7*sin(2*PI*440*t))*exp(-1.4*mod(t,5.0))`,
  ].join('');

  const filterComplex = [
    `aevalsrc=exprs='${padExpr}':s=48000:d=${dStr},lowpass=f=980,aecho=0.8:0.72:140:0.24,volume=0.56[pad]`,
    `anoisesrc=color=pink:s=48000:d=${dStr},bandpass=f=420:width_type=q:w=1.5,volume='0.07+0.11*${rewindExpr}+0.10*${transExpr}':eval=frame[wind]`,
    `anoisesrc=color=brown:s=48000:d=${dStr},lowpass=f=155,volume='0.40*${siegeExpr}+0.18*${indExpr}*(0.5+0.5*sin(2*PI*3.4*t))':eval=frame[foley]`,
    `[pad][wind][foley]amix=inputs=3:duration=first:normalize=0,afade=t=in:st=0:d=0.5,afade=t=out:st=${synthFadeOutStart}:d=2.4,alimiter=limit=0.92[out]`,
  ].join(';');

  const res = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-filter_complex', filterComplex,
      '-map', '[out]',
      '-ac', '2',
      '-ar', '48000',
      outputWavPath,
    ],
    { stdio: 'pipe', encoding: 'utf-8' }
  );

  if (res.status !== 0) {
    throw new Error(`FFmpeg soundscape generation failed:\n${res.stderr}`);
  }
  return outputWavPath;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const argEpisode = process.argv.find((a) => a.startsWith('--episode='))?.split('=')[1] || 'istanbul-2600';
  const outPath = path.join(PROJECT_ROOT, 'output', argEpisode, `${argEpisode}-soundscape.wav`);
  generateSoundscape(argEpisode, outPath);
  console.log(`[Audio] Generated soundscape: ${outPath}`);
}
