import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

function loadApiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  if (process.env.GOOGLE_API_KEY) return process.env.GOOGLE_API_KEY;

  const envCandidates = [
    path.join(PROJECT_ROOT, '.env'),
    path.join(PROJECT_ROOT, 'render', '.env'),
    path.resolve(PROJECT_ROOT, '..', 'tarih-shorts-projesi', 'render', '.env'),
  ];

  for (const envPath of envCandidates) {
    if (!fs.existsSync(envPath)) continue;
    for (const line of fs.readFileSync(envPath, 'utf-8').split(/\r?\n/)) {
      const m = line.match(/^(GEMINI_API_KEY|GOOGLE_API_KEY)=(.+)$/);
      if (m) return m[2].trim();
    }
  }
  return null;
}

export function getAudioDurationSec(audioPath) {
  const res = spawnSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', audioPath],
    { encoding: 'utf-8' }
  );
  return parseFloat(res.stdout.trim()) || 0;
}

function sanitizeCueText(raw) {
  return String(raw || '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildCuesFromEpisode(episode, lang = 'tr') {
  const cues = [];
  const hookRaw =
    typeof episode.openingHook === 'string'
      ? episode.openingHook
      : (episode.openingHook?.[lang] ?? episode.openingHook?.tr);
  const hookText = sanitizeCueText(hookRaw);
  if (hookText) {
    cues.push({ index: cues.length, type: 'hook', nodeIndex: null, text: hookText });
  }

  for (let i = 0; i < episode.nodes.length; i++) {
    const n = episode.nodes[i];
    const raw = typeof n.narration === 'string' ? n.narration : (n.narration?.[lang] ?? n.narration?.tr);
    const text = sanitizeCueText(raw);
    if (text) {
      cues.push({ index: cues.length, type: 'node', nodeIndex: i, text });
    }
  }

  const finaleRaw =
    typeof episode.finaleNarration === 'string'
      ? episode.finaleNarration
      : (episode.finaleNarration?.[lang] ?? episode.finaleNarration?.tr);
  const finaleText = sanitizeCueText(finaleRaw);
  if (finaleText) {
    cues.push({ index: cues.length, type: 'finale', nodeIndex: null, text: finaleText });
  }
  return cues;
}

function extractAudioFromInteractionsResponse(data) {
  if (Array.isArray(data?.steps)) {
    const audios = [];
    for (const step of data.steps) {
      if (step?.type && step.type !== 'model_output') continue;
      for (const item of step?.content || []) {
        if (item?.type === 'audio' && item?.data) {
          audios.push({ data: item.data, mimeType: item.mime_type || 'audio/wav' });
        }
      }
    }
    if (audios.length > 0) return audios[audios.length - 1];
  }

  if (data?.output_audio?.data) {
    return {
      data: data.output_audio.data,
      mimeType: data.output_audio.mime_type || 'audio/wav',
    };
  }
  return null;
}

function readCanonicalWavSamples(wavPath) {
  const buf = fs.readFileSync(wavPath);
  if (buf.length < 44 || buf.subarray(0, 4).toString('ascii') !== 'RIFF') {
    throw new Error(`Invalid RIFF WAV file: ${wavPath}`);
  }

  let sampleRate = 24000;
  let dataOffset = -1;
  let dataSize = 0;
  let offset = 12;

  while (offset + 8 <= buf.length) {
    const id = buf.subarray(offset, offset + 4).toString('ascii');
    const size = buf.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    if (id === 'fmt ' && size >= 16) {
      sampleRate = buf.readUInt32LE(chunkStart + 4);
    } else if (id === 'data') {
      dataOffset = chunkStart;
      dataSize = Math.min(size, buf.length - chunkStart);
      break;
    }
    offset = chunkStart + size + (size % 2);
  }

  if (dataOffset < 0 || dataSize <= 0) {
    throw new Error(`WAV data chunk not found in ${wavPath}`);
  }

  const sampleCount = Math.floor(dataSize / 2);
  const samples = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    samples[i] = buf.readInt16LE(dataOffset + i * 2);
  }
  return { sampleRate, samples };
}

/**
 * Synthesizes the ENTIRE episode narration in ONE Gemini TTS API call using ONE
 * locked voice (Sadaltager). Uses Gemini 3.8 Interactions API with separate
 * speech_metadata.style so style instructions are NEVER read aloud verbatim.
 */
async function synthesizeRawFullNarration({ cues, rawMasterWav, apiKey, voiceConfig, lang, cacheDir }) {
  const scriptSig = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        version: 3,
        voiceName: voiceConfig.voiceName,
        models: voiceConfig.models,
        lang,
        texts: cues.map((c) => c.text),
      })
    )
    .digest('hex')
    .slice(0, 16);

  const hashPath = path.join(cacheDir, 'script-hash.txt');
  if (
    fs.existsSync(rawMasterWav) &&
    fs.statSync(rawMasterWav).size > 16000 &&
    fs.existsSync(hashPath) &&
    fs.readFileSync(hashPath, 'utf-8').trim() === scriptSig
  ) {
    console.log(`[TTS] Using verified cached master voiceover: ${rawMasterWav}`);
    return rawMasterWav;
  }

  const styleDesc =
    typeof voiceConfig.stylePrompt === 'string'
      ? voiceConfig.stylePrompt
      : (voiceConfig.stylePrompt?.[lang] ??
          voiceConfig.stylePrompt?.tr ??
          'authoritative, warm documentary narrator');

  const joinedForInteractions = cues.map((c) => c.text).join('\n\n<long pause> <long pause>\n\n');
  const joinedPlainFallback = cues.map((c) => c.text).join(' ... \n\n');

  let lastError = 'No Gemini TTS model attempted';

  for (const model of voiceConfig.models) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      let audioBytes = null;

      if (model.startsWith('gemini-3.8')) {
        console.log(`[TTS] Requesting 1-take Interactions TTS via ${model} (${voiceConfig.voiceName})...`);
        const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            model,
            input: [
              {
                type: 'user_input',
                content: [
                  {
                    type: 'text',
                    text: joinedForInteractions,
                    annotations: [
                      {
                        type: 'speech_metadata',
                        style: styleDesc,
                      },
                    ],
                  },
                ],
              },
            ],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: [{ voice: voiceConfig.voiceName }],
            },
          }),
        });

        if (!res.ok) {
          const errText = await res.text();
          lastError = `${model} interactions HTTP ${res.status}: ${errText.slice(0, 260)}`;
          if (res.status === 429 && attempt === 1) {
            await new Promise((r) => setTimeout(r, 4000));
            continue;
          }
          break;
        }

        const data = await res.json();
        const extracted = extractAudioFromInteractionsResponse(data);
        if (!extracted?.data) {
          lastError = `${model} interactions response lacked audio payload`;
          break;
        }
        audioBytes = Buffer.from(extracted.data, 'base64');
      } else {
        // Legacy/fallback generateContent models: pass ONLY verbatim text (never prose prompt instructions!)
        console.log(`[TTS] Requesting fallback TTS via ${model} (${voiceConfig.voiceName})...`);
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify({
              contents: [{ parts: [{ text: joinedPlainFallback }] }],
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: voiceConfig.voiceName },
                  },
                },
              },
            }),
          }
        );

        if (!res.ok) {
          const errText = await res.text();
          lastError = `${model} generateContent HTTP ${res.status}: ${errText.slice(0, 260)}`;
          if (res.status === 429 && attempt === 1) {
            await new Promise((r) => setTimeout(r, 4000));
            continue;
          }
          break;
        }

        const data = await res.json();
        const inlineData = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
        if (!inlineData?.data) {
          lastError = `${model} returned empty audio payload`;
          break;
        }
        audioBytes = Buffer.from(inlineData.data, 'base64');
      }

      const isRiffWav = audioBytes.length >= 12 && audioBytes.subarray(0, 4).toString('ascii') === 'RIFF';
      const tmpInput = path.join(cacheDir, isRiffWav ? '.raw-tts.wav' : '.raw-tts.pcm');
      fs.writeFileSync(tmpInput, audioBytes);

      const ffArgs = isRiffWav
        ? ['-y', '-loglevel', 'error', '-i', tmpInput, '-af', 'highpass=f=70', '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', rawMasterWav]
        : [
            '-y',
            '-loglevel',
            'error',
            '-f',
            's16le',
            '-ar',
            String(voiceConfig.sampleRate ?? 24000),
            '-ac',
            String(voiceConfig.channels ?? 1),
            '-i',
            tmpInput,
            '-af',
            'highpass=f=70',
            '-ar',
            '24000',
            '-ac',
            '1',
            '-c:a',
            'pcm_s16le',
            rawMasterWav,
          ];

      execFileSync('ffmpeg', ffArgs);
      if (fs.existsSync(tmpInput)) fs.unlinkSync(tmpInput);

      fs.writeFileSync(hashPath, scriptSig, 'utf-8');
      console.log(`[TTS] ✓ Clean 1-take master audio generated via ${model} (${voiceConfig.voiceName})`);
      return rawMasterWav;
    }
  }

  throw new Error(`All Gemini TTS models unavailable or failed. Last error: ${lastError}`);
}

/**
 * Splits the 1-take master WAV cleanly along inter-sentence <long pause> valleys
 * using Dynamic Programming anchored by proportional character length, then renders
 * individual loudness-normalized WAV clips so each cue aligns 1:1 with visual scenes.
 */
function segmentMasterAudioIntoCues({ rawMasterWav, cues, cacheDir, tempo = 1.06 }) {
  const { sampleRate, samples } = readCanonicalWavSamples(rawMasterWav);
  const hop = Math.round(sampleRate * 0.02); // 20ms frame resolution
  const frameDurSec = hop / sampleRate;
  const numFrames = Math.floor(samples.length / hop);

  const rms = new Float64Array(numFrames);
  const activeVals = [];
  for (let f = 0; f < numFrames; f++) {
    let sumSq = 0;
    const base = f * hop;
    for (let k = 0; k < hop; k++) {
      const s = samples[base + k] / 32768;
      sumSq += s * s;
    }
    const v = Math.sqrt(sumSq / hop);
    rms[f] = v;
    if (v > 0.002) activeVals.push(v);
  }

  activeVals.sort((a, b) => a - b);
  const p96 = activeVals.length > 0 ? activeVals[Math.floor(activeVals.length * 0.96)] : 0.25;
  const silThresh = Math.max(0.008, p96 * 0.042);

  let speechStartF = 0;
  while (speechStartF < numFrames - 1 && rms[speechStartF] < silThresh) speechStartF++;
  speechStartF = Math.max(0, speechStartF - 3); // 60ms breath pad

  let speechEndF = numFrames - 1;
  while (speechEndF > speechStartF && rms[speechEndF] < silThresh) speechEndF--;
  speechEndF = Math.min(numFrames - 1, speechEndF + 5); // 100ms decay pad

  // Smoothed energy over +/- 2 frames (100ms window)
  const smoothRms = new Float64Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    let acc = 0;
    let cnt = 0;
    for (let d = -2; d <= 2; d++) {
      const idx = f + d;
      if (idx >= 0 && idx < numFrames) {
        acc += rms[idx];
        cnt++;
      }
    }
    smoothRms[f] = acc / cnt;
  }

  const boundariesCount = cues.length - 1;
  let cutFrames = [];

  if (boundariesCount > 0) {
    // Expected cut times proportional to cue character weight (+ punctuation pause weight)
    const weights = cues.map((c) => {
      const punct = (c.text.match(/[.,;:!?]/g) || []).length;
      return Math.max(12, c.text.replace(/\s+/g, '').length + punct * 6);
    });
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    const activeFrames = speechEndF - speechStartF;
    const expSecs = [];
    let cumW = 0;
    for (let b = 0; b < boundariesCount; b++) {
      cumW += weights[b];
      expSecs.push((speechStartF + (cumW / totalWeight) * activeFrames) * frameDurSec);
    }

    // Collect every silent valley + 0.5s soft local minima inside [speechStartF+25, speechEndF-25]
    const candidates = [];
    let f = speechStartF + 25;
    while (f <= speechEndF - 25) {
      if (rms[f] < silThresh) {
        const sStart = f;
        while (f <= speechEndF - 25 && rms[f] < silThresh) f++;
        const sEnd = f - 1;
        const runLen = sEnd - sStart + 1;
        if (runLen >= 4) {
          let bestF = Math.round((sStart + sEnd) / 2);
          let bestR = smoothRms[bestF];
          for (let k = sStart; k <= sEnd; k++) {
            if (smoothRms[k] < bestR) {
              bestR = smoothRms[k];
              bestF = k;
            }
          }
          candidates.push({
            frame: bestF,
            sec: bestF * frameDurSec,
            silenceSec: runLen * frameDurSec,
            rmsNorm: bestR / Math.max(p96, 1e-4),
          });
        }
      } else {
        f++;
      }
    }

    // Ensure dense soft local-energy minima every 0.45s as fallback if a pause was short
    const stepF = 22;
    for (let winStart = speechStartF + 25; winStart <= speechEndF - 25; winStart += stepF) {
      const winEnd = Math.min(speechEndF - 25, winStart + stepF - 1);
      let minF = winStart;
      for (let k = winStart + 1; k <= winEnd; k++) {
        if (smoothRms[k] < smoothRms[minF]) minF = k;
      }
      const nearExisting = candidates.some((c) => Math.abs(c.frame - minF) < 12);
      if (!nearExisting) {
        candidates.push({
          frame: minF,
          sec: minF * frameDurSec,
          silenceSec: 0,
          rmsNorm: smoothRms[minF] / Math.max(p96, 1e-4),
        });
      }
    }

    // Prefer genuine <long pause> valleys (>= 0.48s silence) whenever enough exist,
    // so DP NEVER mistakenly cuts inside a short mid-sentence comma breath!
    const longValleys = candidates.filter((c) => c.silenceSec >= 0.48);
    const activeCandidates = longValleys.length >= boundariesCount ? longValleys : candidates;
    activeCandidates.sort((a, b) => a.frame - b.frame);

    const C = activeCandidates.length;
    const minCueSecs = cues.map((c) => Math.max(1.4, (c.text.length / 26) * 0.48));
    const INF = 1e12;
    const dp = Array.from({ length: boundariesCount }, () => new Float64Array(C).fill(INF));
    const prevIdx = Array.from({ length: boundariesCount }, () => new Int32Array(C).fill(-1));

    const speechStartSec = speechStartF * frameDurSec;
    const speechEndSec = speechEndF * frameDurSec;

    function candCost(b, cand) {
      const diff = (cand.sec - expSecs[b]) / 4.2;
      const pauseReward = -4.5 * Math.min(2.6, cand.silenceSec);
      const energyPenalty = (cand.silenceSec >= 0.45 ? 0 : cand.silenceSec >= 0.18 ? 6.0 : 18.0) + 15.0 * cand.rmsNorm;
      return diff * diff + pauseReward + energyPenalty;
    }

    for (let c = 0; c < C; c++) {
      if (activeCandidates[c].sec - speechStartSec < minCueSecs[0]) continue;
      if (boundariesCount === 1 && speechEndSec - activeCandidates[c].sec < minCueSecs[1]) continue;
      dp[0][c] = candCost(0, activeCandidates[c]);
    }

    for (let b = 1; b < boundariesCount; b++) {
      for (let c = 0; c < C; c++) {
        if (b === boundariesCount - 1 && speechEndSec - activeCandidates[c].sec < minCueSecs[b + 1]) continue;
        const costC = candCost(b, activeCandidates[c]);
        for (let p = 0; p < c; p++) {
          if (dp[b - 1][p] >= INF * 0.5) continue;
          if (activeCandidates[c].sec - activeCandidates[p].sec < minCueSecs[b]) continue;
          const total = dp[b - 1][p] + costC;
          if (total < dp[b][c]) {
            dp[b][c] = total;
            prevIdx[b][c] = p;
          }
        }
      }
    }

    let bestLast = -1;
    let bestCost = INF;
    for (let c = 0; c < C; c++) {
      if (dp[boundariesCount - 1][c] < bestCost) {
        bestCost = dp[boundariesCount - 1][c];
        bestLast = c;
      }
    }

    if (bestLast >= 0 && bestCost < INF * 0.5) {
      const picked = new Array(boundariesCount);
      let cur = bestLast;
      for (let b = boundariesCount - 1; b >= 0; b--) {
        picked[b] = activeCandidates[cur].frame;
        cur = prevIdx[b][cur];
      }
      cutFrames = picked;
      console.log(`[TTS Split] Locked ${boundariesCount} cue boundaries from ${longValleys.length} long pauses (>=0.48s)`);
    } else {
      console.warn('[TTS] DP splitter fell back to proportional framing');
      cutFrames = expSecs.map((s) => Math.round(s / frameDurSec));
    }
  }

  const segResults = [];
  const boundaries = [speechStartF, ...cutFrames, speechEndF];

  for (let i = 0; i < cues.length; i++) {
    let sF = boundaries[i];
    let eF = boundaries[i + 1];

    // Trim silence strictly inside each individual slice so cue onset matches video frame cleanly
    while (sF < eF - 10 && rms[sF] < silThresh * 0.85) sF++;
    sF = Math.max(boundaries[i], sF - 2); // 40ms soft head

    while (eF > sF + 10 && rms[eF - 1] < silThresh * 0.85) eF--;
    eF = Math.min(boundaries[i + 1], eF + 4); // 80ms soft tail

    const startSec = +(sF * frameDurSec).toFixed(3);
    const sliceDurSec = +Math.max(0.4, (eF - sF) * frameDurSec).toFixed(3);

    const cueWav = path.join(cacheDir, `cue-${String(i).padStart(2, '0')}.wav`);
    const safeTempo = Math.max(0.85, Math.min(1.25, tempo));
    const afChain = [
      ...(Math.abs(safeTempo - 1.0) > 0.01 ? [`atempo=${safeTempo.toFixed(3)}`] : []),
      'highpass=f=70',
      'loudnorm=I=-16:TP=-1.5:LRA=11',
      'afade=t=in:st=0:d=0.015',
      'areverse',
      'afade=t=in:st=0:d=0.015',
      'areverse',
    ].join(',');

    execFileSync('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-ss',
      startSec.toFixed(3),
      '-t',
      sliceDurSec.toFixed(3),
      '-i',
      rawMasterWav,
      '-af',
      afChain,
      '-ar',
      '48000',
      '-ac',
      '2',
      cueWav,
    ]);

    const actualDur = +getAudioDurationSec(cueWav).toFixed(3);
    segResults.push({
      ...cues[i],
      rawStartSec: startSec,
      rawEndSec: +(startSec + sliceDurSec).toFixed(3),
      wav: cueWav,
      durationSec: actualDur,
    });
  }

  return segResults;
}

/**
 * Generates or reuses 1-take TTS audio, segments per-node cues, and writes
 * output/<slug>/timing-<lang>.json so video 3D animation, HUD plaques, soundscape,
 * and narration share an exact 1:1 timeline without start prompt leaks or tail clipping.
 */
export async function prepareSyncedVoiceover({ episodeSlug, lang = 'tr' }) {
  const apiKey = loadApiKey();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY not found in environment or .env files.');
  }

  const episodePath = path.join(PROJECT_ROOT, 'episodes', `${episodeSlug}.json`);
  const episode = JSON.parse(fs.readFileSync(episodePath, 'utf-8'));
  const voiceConfig = JSON.parse(
    fs.readFileSync(path.join(PROJECT_ROOT, 'render', 'voice-config.json'), 'utf-8')
  );

  const cacheDir = path.join(PROJECT_ROOT, 'output', episodeSlug, `voice-${lang}`);
  fs.mkdirSync(cacheDir, { recursive: true });

  const cues = buildCuesFromEpisode(episode, lang);
  const rawMasterWav = path.join(cacheDir, 'full-narration.wav');

  await synthesizeRawFullNarration({
    cues,
    rawMasterWav,
    apiKey,
    voiceConfig,
    lang,
    cacheDir,
  });

  const tempo = voiceConfig.tempo ?? 1.06;
  const segmentedCues = segmentMasterAudioIntoCues({
    rawMasterWav,
    cues,
    cacheDir,
    tempo,
  });

  const baseRewindSec = episode.rewindHookSec ?? 1.8;
  const hookCue = segmentedCues.find((c) => c.type === 'hook');
  const rewindHookSec = hookCue
    ? +(Math.max(baseRewindSec, 0.14 + hookCue.durationSec + 0.25)).toFixed(2)
    : baseRewindSec;

  const leadPad = 0.12;
  const tailPad = 0.20;
  const nodeDurations = [];
  const placedCues = [];

  if (hookCue) {
    placedCues.push({
      index: hookCue.index,
      type: 'hook',
      nodeIndex: null,
      startSec: 0.12,
      endSec: +(0.12 + hookCue.durationSec).toFixed(2),
      durationSec: hookCue.durationSec,
      wav: hookCue.wav,
      text: hookCue.text,
    });
  }

  let cursor = rewindHookSec;
  for (let i = 0; i < episode.nodes.length; i++) {
    const n = episode.nodes[i];
    const cue = segmentedCues.find((c) => c.type === 'node' && c.nodeIndex === i);
    const dur = cue
      ? Math.max(3.2, +(leadPad + cue.durationSec + tailPad).toFixed(2))
      : +(n.durationSec ?? 5.0).toFixed(2);
    nodeDurations.push(dur);

    if (cue) {
      const startSec = +(cursor + leadPad).toFixed(2);
      const endSec = +(startSec + cue.durationSec).toFixed(2);
      placedCues.push({
        index: cue.index,
        type: 'node',
        nodeIndex: i,
        startSec,
        endSec,
        durationSec: cue.durationSec,
        wav: cue.wav,
        text: cue.text,
      });
    }
    cursor += dur;
  }

  const splitStartSec = +cursor.toFixed(2);
  const baseSplitDur = Math.min(episode.splitWipeDurationSec ?? 3.6, 3.8);
  const baseOutroDur = Math.min(episode.outroDurationSec ?? 3.4, 3.6);
  let splitWipeDurationSec = baseSplitDur;
  let outroDurationSec = baseOutroDur;

  const finaleCue = segmentedCues.find((c) => c.type === 'finale');
  if (finaleCue) {
    const finaleStartSec = +(splitStartSec + 0.25).toFixed(2);
    const finaleEndSec = +(finaleStartSec + finaleCue.durationSec).toFixed(2);
    const finaleNeed = +(0.25 + finaleCue.durationSec + 1.35).toFixed(2); // 1.35s clean outro buffer after last word!

    outroDurationSec = +(Math.max(baseOutroDur, finaleNeed - splitWipeDurationSec)).toFixed(2);
    if (outroDurationSec > baseOutroDur + 2.0) {
      const shift = +((outroDurationSec - baseOutroDur) * 0.38).toFixed(2);
      splitWipeDurationSec = +(baseSplitDur + shift).toFixed(2);
      outroDurationSec = +(Math.max(baseOutroDur, finaleNeed - splitWipeDurationSec)).toFixed(2);
    }

    placedCues.push({
      index: finaleCue.index,
      type: 'finale',
      nodeIndex: null,
      startSec: finaleStartSec,
      endSec: finaleEndSec,
      durationSec: finaleCue.durationSec,
      wav: finaleCue.wav,
      text: finaleCue.text,
    });
  }

  const totalDurationSec = +(splitStartSec + splitWipeDurationSec + outroDurationSec).toFixed(2);
  const timing = {
    episode: episodeSlug,
    lang,
    rewindHookSec,
    nodeDurations,
    splitStartSec,
    splitWipeDurationSec,
    outroDurationSec,
    totalDurationSec,
    cues: placedCues,
  };

  const timingPath = path.join(PROJECT_ROOT, 'output', episodeSlug, `timing-${lang}.json`);
  fs.writeFileSync(timingPath, JSON.stringify(timing, null, 2), 'utf-8');

  for (const c of placedCues) {
    const label =
      c.type === 'hook' ? 'HOOK' : c.type === 'finale' ? 'FINALE' : `NODE ${String(c.nodeIndex).padStart(2, '0')}`;
    console.log(`[TTS Sync] ${label}: ${c.startSec.toFixed(2)}s -> ${c.endSec.toFixed(2)}s (${c.durationSec.toFixed(2)}s)`);
  }
  console.log(`[TTS Sync] Total duration locked at ${totalDurationSec.toFixed(2)}s -> ${timingPath}`);

  return { timing, timingPath };
}

export function mixSyncedVoiceover({ soundscapeWavPath, mixedOutWavPath, timing }) {
  const cues = timing.cues || [];
  if (cues.length === 0) {
    fs.copyFileSync(soundscapeWavPath, mixedOutWavPath);
    return mixedOutWavPath;
  }

  const inputs = ['-i', soundscapeWavPath];
  const filterParts = ['[0:a]volume=0.40[bed]'];
  const mixInputs = ['[bed]'];

  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    inputs.push('-i', c.wav);
    const delayMs = Math.max(0, Math.round(c.startSec * 1000));
    const tag = `[v${i}]`;
    filterParts.push(`[${i + 1}:a]adelay=${delayMs}|${delayMs},volume=1.18${tag}`);
    mixInputs.push(tag);
  }

  filterParts.push(
    `${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=first:normalize=0,alimiter=limit=0.95[mix]`
  );

  execFileSync('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    ...inputs,
    '-filter_complex',
    filterParts.join(';'),
    '-map',
    '[mix]',
    '-t',
    timing.totalDurationSec.toFixed(2),
    '-ar',
    '48000',
    '-ac',
    '2',
    mixedOutWavPath,
  ]);

  console.log(`[TTS] ✓ Synced voice + soundscape mastered (${timing.totalDurationSec.toFixed(2)}s): ${mixedOutWavPath}`);
  return mixedOutWavPath;
}

export async function generateVoiceoverAndMix({
  episodeSlug,
  lang = 'tr',
  soundscapeWavPath,
  mixedOutWavPath,
}) {
  const { timing } = await prepareSyncedVoiceover({ episodeSlug, lang });
  return mixSyncedVoiceover({ soundscapeWavPath, mixedOutWavPath, timing });
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const argEpisode = process.argv.find((a) => a.startsWith('--episode='))?.split('=')[1] || 'bursa-2200';
  const argLang = process.argv.find((a) => a.startsWith('--lang='))?.split('=')[1] || 'tr';
  prepareSyncedVoiceover({ episodeSlug: argEpisode, lang: argLang }).catch((err) => {
    console.error('[TTS Error]', err);
    process.exit(1);
  });
}
