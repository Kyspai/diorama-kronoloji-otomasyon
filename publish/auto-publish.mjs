import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { uploadToYouTube } from './upload-youtube.mjs';
import { uploadToInstagramReels } from './upload-instagram.mjs';
import { verifyVideoQuality } from './verify-video-qc.mjs';
import { generateNextEpisode } from '../scripts/generate-next-episode.mjs';
import { generateNext2DEpisode } from '../scripts/generate-next-2d-episode.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const QUEUE_PATH = path.join(PROJECT_ROOT, 'episodes', 'queue.json');

function parseArgs(argv) {
  const opts = {
    episode: null,
    lang: null,
    dryRun: false,
    noVoice: false,
    fps: 30,
    recoverOnly: false,
  };
  for (const arg of argv.slice(2)) {
    if (arg.startsWith('--episode=')) opts.episode = arg.split('=')[1];
    else if (arg.startsWith('--lang=')) opts.lang = arg.split('=')[1];
    else if (arg.startsWith('--fps=')) opts.fps = Number(arg.split('=')[1]) || 30;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--no-voice') opts.noVoice = true;
    else if (arg === '--recover-only') opts.recoverOnly = true;
  }
  return opts;
}

function buildMetadata(episode, brand, lang, tags = []) {
  const title =
    (typeof episode.title === 'string' ? episode.title : episode.title?.[lang]) ||
    episode.slug;
  const handle = brand?.handle?.[lang] || 'katmantarih3d';
  const hashLine = tags.map((t) => `#${t.replace(/^#/, '')}`).join(' ');

  const poll =
    (typeof episode.commentPoll === 'string' ? episode.commentPoll : episode.commentPoll?.[lang]) ||
    (lang === 'en'
      ? 'Which city or landmark should we build next? Comment below! 👇'
      : 'Sıradaki şehir veya yapı hangisi olsun? Yorumlara yaz! 👇');

  const is2D = episode.format === '2d-infographic';
  if (lang === 'en') {
    const tagline = is2D
      ? 'Watch history decoded through bespoke 2D vector maps, tactical diagrams & infographics.'
      : 'Watch centuries of history unfold in a single continuous 3D isometric diorama.';
    const desc = [
      `${title} — ${tagline}`,
      '',
      poll,
      `Save & Follow @${handle}`,
      '',
      hashLine,
    ].join('\n');
    return { title: `${title} #shorts`, description: desc, caption: `${title}\n\n${desc}`, poll };
  }

  const taglineTr = is2D
    ? 'Tarihin dönüm noktalarını özel haritalar, savaş diyagramları ve infografik belgeselle izle.'
    : 'Yüzyılların değişimini kesmesiz 3D izometrik diorama ile tek planda izle.';
  const desc = [
    `${title} — ${taglineTr}`,
    '',
    poll,
    `Kaydet · Takip et @${handle}`,
    '',
    hashLine,
  ].join('\n');
  return { title: `${title} #shorts`, description: desc, caption: `${title}\n\n${desc}`, poll };
}

async function main() {
  const opts = parseArgs(process.argv);
  let queue = JSON.parse(fs.readFileSync(QUEUE_PATH, 'utf-8'));
  const brand = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'config', 'brand.json'), 'utf-8'));

  // Step 0: ALWAYS finish any 'partial' episode first (missing YouTube OR Instagram)
  // before moving on to a 'pending' episode or generating a new scenario!
  let entry = null;
  if (opts.episode) {
    entry = queue.episodes.find((e) => e.slug === opts.episode) || {
      slug: opts.episode,
      lang: opts.lang || 'tr',
      status: 'pending',
      tags: ['tarih', 'katmantarih', '3ddiorama', 'shorts', 'reels'],
    };
  } else {
    entry = queue.episodes.find(
      (e) => e.status === 'partial' && fs.existsSync(path.join(PROJECT_ROOT, 'episodes', `${e.slug}.json`))
    );
    if (entry) {
      console.log(
        `[AutoPublish] Eksik platformu olan 'partial' bölüm tamamlanıyor: ${entry.slug} (YT=${Boolean(entry.youtubeUrl)}, IG=${Boolean(entry.instagramId)})`
      );
    }

    if (!entry) {
      // Hybrid Alternating Strategy: alternate 2D Infographic <-> 3D Diorama v5!
      const published = queue.episodes
        .filter((e) => e.status === 'published' && e.publishedAt)
        .sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
      const lastFmt = published[0]?.format || '3d-diorama';
      const targetFmt = lastFmt === '2d-infographic' ? '3d-diorama' : '2d-infographic';

      const getEpFormat = (e) => {
        if (e.format) return e.format;
        const p = path.join(PROJECT_ROOT, 'episodes', `${e.slug}.json`);
        if (fs.existsSync(p)) {
          try {
            const j = JSON.parse(fs.readFileSync(p, 'utf-8'));
            return j.format || '3d-diorama';
          } catch {}
        }
        return '3d-diorama';
      };

      const readyPending = queue.episodes.filter(
        (e) => e.status === 'pending' && fs.existsSync(path.join(PROJECT_ROOT, 'episodes', `${e.slug}.json`))
      );
      entry = readyPending.find((e) => getEpFormat(e) === targetFmt) || null;

      if (!entry) {
        console.log(`[AutoPublish] Karma takvim sıradaki format: '${targetFmt}' (kuyrukta hazır yok -> otomatik üretiliyor)...`);
        const created = targetFmt === '2d-infographic' ? await generateNext2DEpisode() : await generateNextEpisode();
        queue = JSON.parse(fs.readFileSync(QUEUE_PATH, 'utf-8'));
        entry = queue.episodes.find((e) => e.slug === created.slug);
      } else {
        console.log(`[AutoPublish] Karma takvim seçimi: ${entry.slug} (format=${targetFmt}, önceki=${lastFmt})`);
      }
    }
  }

  if (!entry) {
    throw new Error('Yayınlanacak bölüm bulunamadı veya üretilemedi.');
  }

  // Recovery runs must ONLY finish a missing platform — never publish a brand-new episode (prevents 6-7 videos/day spam!)
  if (opts.recoverOnly && entry.status !== 'partial') {
    console.log(`[AutoPublish] --recover-only: '${entry.slug}' partial değil (${entry.status}) -> yeni bölüm yayınlanmadan çıkılıyor.`);
    return;
  }

  const lang = opts.lang || entry.lang || 'tr';
  const epPath = path.join(PROJECT_ROOT, 'episodes', `${entry.slug}.json`);
  if (!fs.existsSync(epPath)) {
    throw new Error(`Bölüm JSON dosyası bulunamadı: ${epPath}`);
  }
  const episode = JSON.parse(fs.readFileSync(epPath, 'utf-8'));

  const videoPath = path.join(PROJECT_ROOT, 'output', entry.slug, `${entry.slug}-${lang}.mp4`);

  // Step 1: Render full 1080x1920 30fps video (skip if partial retry already has rendered MP4)
  if (entry.status === 'partial' && fs.existsSync(videoPath)) {
    console.log(`[AutoPublish] Mevcut render dosyası bulundu, yeniden render atlanıyor: ${videoPath}`);
  } else {
    const is2D = episode.format === '2d-infographic';
    const useVoice = !opts.noVoice && Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
    const workers = process.platform === 'linux' ? 2 : 1;
    const renderArgs = is2D
      ? [
          path.join(PROJECT_ROOT, 'render-2d', 'render-2d-video.mjs'),
          `--episode=${entry.slug}`,
          `--lang=${lang}`,
          `--fps=${opts.fps}`,
        ]
      : [
          path.join(PROJECT_ROOT, 'render', 'render-video.mjs'),
          `--episode=${entry.slug}`,
          `--lang=${lang}`,
          `--fps=${opts.fps}`,
          `--workers=${workers}`,
          useVoice ? '--voice' : '--no-voice',
        ];

    console.log(`[AutoPublish] Rendering ${entry.slug} (${lang.toUpperCase()}) | format=${is2D ? '2D-Infographic' : '3D-Diorama'} | single-call-TTS=${useVoice}`);
    const renderRes = spawnSync(process.execPath, renderArgs, { stdio: 'inherit' });
    if (renderRes.status !== 0) {
      throw new Error(`Render failed with exit code ${renderRes.status}`);
    }
  }

  // Step 2: Strict 8-Point Quality Control Gate BEFORE uploading anywhere!
  console.log('\n[QC Gate] Running pre-upload video quality & integrity verification...');
  const qc = verifyVideoQuality({ videoPath });
  for (const c of qc.checks) {
    console.log(`  ${c.ok ? '✓' : '✗'} [${c.name}] ${c.detail}`);
  }
  if (!qc.passed) {
    throw new Error(
      `[QC FAILED] Video kalite kontrolünden geçemedi — YouTube ve Instagram yüklemesi GÜVENLİK GEREĞİ İPTAL EDİLDİ!`
    );
  }
  console.log('[QC Gate] ✓ Tüm kalite kontrolleri kusursuz geçti — yayın onaylandı!\n');

  const meta = buildMetadata(episode, brand, lang, entry.tags);
  if (opts.dryRun) {
    console.log('[AutoPublish] DRY-RUN tamamlandı. Yükleme atlandı.');
    console.log('  Video:', videoPath);
    console.log('  Title:', meta.title);
    return;
  }

  // Step 3-5: Immediate Self-Healing Dual-Platform Upload Loop
  // If one platform fails, DO NOT wait for the next day — retry ONLY the missing platform immediately!
  const retryDelaysSec = [0, 45, 90, 150];
  let ytRes = entry.youtubeUrl ? { ok: true, alreadyPublished: true, url: entry.youtubeUrl } : null;
  let igRes = entry.instagramId ? { ok: true, alreadyPublished: true, id: entry.instagramId } : null;

  for (let round = 0; round < retryDelaysSec.length; round++) {
    if (retryDelaysSec[round] > 0) {
      console.log(
        `\n[AutoPublish] Eksik platform tespit edildi (YT=${Boolean(entry.youtubeUrl)}, IG=${Boolean(entry.instagramId)}) -> ertesi günü beklemeden ${retryDelaysSec[round]}s sonra hemen tekrar deneniyor (Tur ${round + 1}/${retryDelaysSec.length})...`
      );
      await new Promise((r) => setTimeout(r, retryDelaysSec[round] * 1000));
    }

    if (!entry.youtubeUrl) {
      console.log('[AutoPublish] Uploading to YouTube Shorts...');
      try {
        ytRes = await uploadToYouTube({
          videoPath,
          title: meta.title,
          description: meta.description,
          tags: entry.tags,
          defaultLanguage: lang,
          firstComment: meta.poll,
        });
      } catch (err) {
        ytRes = { ok: false, reason: err.message || String(err) };
      }
      console.log('[YouTube]', ytRes);
      if (ytRes?.ok && ytRes.url) entry.youtubeUrl = ytRes.url;
    } else if (round === 0) {
      console.log(`[YouTube] Zaten yüklü, atlanıyor: ${entry.youtubeUrl}`);
    }

    if (!entry.instagramId) {
      console.log('[AutoPublish] Uploading to Instagram Reels...');
      try {
        igRes = await uploadToInstagramReels({
          videoPath,
          caption: meta.caption,
          firstComment: meta.poll,
        });
      } catch (err) {
        igRes = { ok: false, reason: err.message || String(err) };
      }
      console.log('[Instagram]', igRes);
      if (igRes?.ok && igRes.id) entry.instagramId = igRes.id;
    } else if (round === 0) {
      console.log(`[Instagram] Zaten yüklü, atlanıyor: ${entry.instagramId}`);
    }

    if (entry.youtubeUrl && entry.instagramId) {
      break;
    }
  }

  // Strict Dual-Platform Gate — mark 'published' ONLY when BOTH YouTube AND Instagram succeeded!
  const bothDone = Boolean(entry.youtubeUrl && entry.instagramId);
  if (bothDone) {
    entry.status = 'published';
    entry.publishedAt = new Date().toISOString();
    delete entry.lastAttemptAt;
    fs.writeFileSync(QUEUE_PATH, JSON.stringify(queue, null, 2) + '\n', 'utf-8');
    console.log(`[AutoPublish] ✓ BOTH YouTube & Instagram completed -> ${entry.slug} marked 'published'.`);

    // Proactively auto-refill queue whenever ready pending episodes drop below 2 (never run dry!)
    const remainingPending = queue.episodes.filter(
      (e) => e.status === 'pending' && fs.existsSync(path.join(PROJECT_ROOT, 'episodes', `${e.slug}.json`))
    ).length;
    if (remainingPending < 2) {
      console.log(`[AutoPublish] Hazır kuyruk ${remainingPending} bölüme düştü -> otomatik yeni senaryo tampona ekleniyor...`);
      try {
        await generateNextEpisode();
      } catch (err) {
        console.warn(`[AutoPublish] Tampon senaryo üretimi ertelendi (yayın etkilenmedi): ${err.message}`);
      }
    }
  } else if (entry.youtubeUrl || entry.instagramId) {
    entry.recoverAttempts = (entry.recoverAttempts || 0) + 1;
    entry.lastAttemptAt = new Date().toISOString();
    // Stop infinite recovery loops: after 4 failed attempts, freeze as single-platform so the pipeline moves on
    entry.status = entry.recoverAttempts >= 4 ? (entry.youtubeUrl ? 'yt-only' : 'ig-only') : 'partial';
    fs.writeFileSync(QUEUE_PATH, JSON.stringify(queue, null, 2) + '\n', 'utf-8');
    console.log(
      `[AutoPublish] ⚠ Tüm anlık denemelere rağmen tek platform eksik kaldı -> ${entry.slug} 'partial' kaydedildi; bulut kurtarma bekçisi 30 dk içinde tekrar tamamlayacak!`
    );
  } else {
    console.log('[AutoPublish] Hiçbir platforma yüklenemedi. Kuyruk durumu korundu.');
  }
}

main().catch((err) => {
  console.error('[AutoPublish ERROR]', err);
  process.exit(1);
});
