import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

function redactSecrets(text) {
  return String(text || '')
    .replace(/access_token=[^&\s"']+/gi, 'access_token=[REDACTED]')
    .replace(/(Bearer|OAuth)\s+[A-Za-z0-9._-]+/gi, '$1 [REDACTED]');
}

async function fetchRetry(url, opts = {}, retries = 3) {
  let lastErr;
  for (let i = 1; i <= retries; i++) {
    try {
      return await fetch(url, opts);
    } catch (err) {
      lastErr = err;
      if (i < retries) {
        console.warn(`[Instagram] Ağ/bağlantı hatası (${err.cause?.code || err.message}), ${i * 3}s sonra tekrar deneniyor...`);
        await new Promise((r) => setTimeout(r, i * 3000));
      }
    }
  }
  throw lastErr;
}

function loadEnvFallback() {
  const envPath = path.join(PROJECT_ROOT, '.env');
  const map = {};
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf-8').split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.+)$/);
      if (m) map[m[1]] = m[2].trim();
    }
  }
  return map;
}

/**
 * Re-encodes video into strict Meta Reels baseline (standard yuv420p, AAC 48kHz stereo,
 * faststart moov atom, compact bitrate ~10-14 MB so rupload finishes well under Meta's 35s limit).
 */
function prepareInstagramMp4(videoPath) {
  const igVideoPath = videoPath.replace(/\.mp4$/, '.ig.mp4');
  const res = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel', 'error',
      '-i', videoPath,
      '-vf', 'format=yuv420p',
      '-c:v', 'libx264',
      '-profile:v', 'high',
      '-level', '4.0',
      '-preset', 'fast',
      '-crf', '24',
      '-maxrate', '3200k',
      '-bufsize', '6400k',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-ar', '48000',
      '-ac', '2',
      '-movflags', '+faststart',
      '-shortest',
      igVideoPath,
    ],
    { encoding: 'utf-8' }
  );

  if (res.status !== 0 || !fs.existsSync(igVideoPath)) {
    throw new Error(`Instagram MP4 normalizasyon hatası: ${res.stderr || 'çıktı oluşmadı'}`);
  }
  return igVideoPath;
}

function getThumbOffsetMs(videoPath) {
  const probe = spawnSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', videoPath],
    { encoding: 'utf-8' }
  );
  const dur = parseFloat(probe.stdout?.trim() || '0');
  if (!dur || dur < 10) return 15000;
  // Pick a bright iconic mid-early era frame (~35% into video) instead of dark t=0 frame
  return Math.round(dur * 0.35 * 1000);
}

async function tryDirectResumableUpload({ igUserId, igToken, igVideoPath, caption, thumbOffsetMs }) {
  try {
    const createRes = await fetchRetry(`https://graph.facebook.com/v21.0/${igUserId}/media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        media_type: 'REELS',
        upload_type: 'resumable',
        caption,
        thumb_offset: thumbOffsetMs,
        share_to_feed: true,
        access_token: igToken,
      }),
    });
    const createData = await createRes.json();
    if (!createData.id || !createData.uri) {
      return { ok: false, reason: redactSecrets(`Instagram resumable container hatası: ${JSON.stringify(createData)}`) };
    }

    const videoBytes = fs.readFileSync(igVideoPath);
    const fileSize = videoBytes.length;

    const upRes = await fetchRetry(createData.uri, {
      method: 'POST',
      headers: {
        Authorization: `OAuth ${igToken}`,
        offset: '0',
        file_size: String(fileSize),
        'Content-Length': String(fileSize),
        'Content-Type': 'application/octet-stream',
      },
      body: videoBytes,
    });
    const upText = await upRes.text();
    if (!upRes.ok) {
      return { ok: false, reason: `Meta direct upload hatası (${upRes.status}): ${upText.slice(0, 240)}` };
    }

    return { ok: true, creationId: createData.id };
  } catch (err) {
    return { ok: false, reason: redactSecrets(`Direct resumable ağ hatası: ${err.cause?.code || err.message}`) };
  }
}

async function resolveGitHubToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN.trim();
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN.trim();
  try {
    const r = spawnSync('gh', ['auth', 'token'], { encoding: 'utf-8' });
    if (r.status === 0 && r.stdout?.trim()) return r.stdout.trim();
  } catch {}
  return null;
}

async function uploadToGitHubReleaseCdn(igVideoPath) {
  const ghToken = await resolveGitHubToken();
  if (!ghToken) {
    return { ok: false, reason: 'GITHUB_TOKEN bulunamadı' };
  }
  const repo = process.env.GITHUB_REPOSITORY || 'Kyspai/diorama-kronoloji-otomasyon';
  const headers = {
    Authorization: `Bearer ${ghToken}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  try {
    // Ensure rolling 'ig-staging' release exists on our Public repo
    let relRes = await fetchRetry(`https://api.github.com/repos/${repo}/releases/tags/ig-staging`, { headers });
    let release;
    if (relRes.status === 404) {
      const cr = await fetchRetry(`https://api.github.com/repos/${repo}/releases`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tag_name: 'ig-staging',
          name: 'Instagram Reels Staging CDN',
          body: 'Ephemeral staging release for Meta Reels ingestion (assets auto-deleted after publish).',
          prerelease: true,
        }),
      });
      release = await cr.json();
      if (!cr.ok || !release.id) {
        return { ok: false, reason: `GitHub release oluşturulamadı (${cr.status}): ${JSON.stringify(release).slice(0, 180)}` };
      }
    } else {
      release = await relRes.json();
      if (!relRes.ok || !release.id) {
        return { ok: false, reason: `GitHub release okunamadı (${relRes.status})` };
      }
    }

    const bytes = fs.readFileSync(igVideoPath);
    const safeName = `ig-${Date.now()}-${path.basename(igVideoPath).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const upUrl = `https://uploads.github.com/repos/${repo}/releases/${release.id}/assets?name=${encodeURIComponent(safeName)}`;
    const upRes = await fetchRetry(upUrl, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'video/mp4',
        'Content-Length': String(bytes.length),
      },
      body: bytes,
    });
    const asset = await upRes.json();
    if (!upRes.ok || !asset.browser_download_url) {
      return { ok: false, reason: `GitHub asset yükleme hatası (${upRes.status}): ${JSON.stringify(asset).slice(0, 180)}` };
    }

    const cleanup = async () => {
      try {
        await fetch(`https://api.github.com/repos/${repo}/releases/assets/${asset.id}`, {
          method: 'DELETE',
          headers,
        });
      } catch {}
    };

    return { ok: true, url: asset.browser_download_url, cleanup };
  } catch (err) {
    return { ok: false, reason: `GitHub CDN hatası: ${err.message}` };
  }
}

async function uploadToHostProvider(igVideoPath, provider) {
  if (provider === 'github-cdn') {
    return uploadToGitHubReleaseCdn(igVideoPath);
  }
  const bytes = fs.readFileSync(igVideoPath);
  const filename = path.basename(igVideoPath);

  if (provider === 'uguu') {
    try {
      const form = new FormData();
      form.append('files[]', new Blob([bytes], { type: 'video/mp4' }), filename);
      const res = await fetchRetry('https://uguu.se/upload', {
        method: 'POST',
        body: form,
      });
      const data = await res.json();
      const url = data?.files?.[0]?.url;
      if (res.ok && typeof url === 'string' && url.startsWith('https://')) {
        return { ok: true, url };
      }
      return { ok: false, reason: `uguu.se yanıtı: ${JSON.stringify(data).slice(0, 160)}` };
    } catch (err) {
      return { ok: false, reason: `uguu.se hatası: ${err.message}` };
    }
  }

  if (provider === 'litterbox') {
    try {
      const form = new FormData();
      form.append('reqtype', 'fileupload');
      form.append('time', '1h');
      form.append('fileToUpload', new Blob([bytes], { type: 'video/mp4' }), filename);
      const res = await fetch('https://litterbox.catbox.moe/resources/internals/api.php', {
        method: 'POST',
        body: form,
      });
      const url = (await res.text()).trim();
      if (res.ok && url.startsWith('https://')) {
        return { ok: true, url };
      }
      return { ok: false, reason: `litterbox yanıtı: ${url.slice(0, 120)}` };
    } catch (err) {
      return { ok: false, reason: `litterbox hatası: ${err.message}` };
    }
  }

  if (provider === 'tmpfiles') {
    try {
      const form = new FormData();
      form.append('file', new Blob([bytes], { type: 'video/mp4' }), filename);
      const res = await fetch('https://tmpfiles.org/api/v1/upload', {
        method: 'POST',
        body: form,
      });
      const data = await res.json();
      const rawUrl = data?.data?.url;
      if (res.ok && typeof rawUrl === 'string' && rawUrl.startsWith('https://tmpfiles.org/')) {
        const directUrl = rawUrl.replace(/^https:\/\/tmpfiles\.org\/([^/]+)\//, 'https://tmpfiles.org/dl/$1/');
        return { ok: true, url: directUrl };
      }
      return { ok: false, reason: `tmpfiles.org hatası: ${JSON.stringify(data).slice(0, 180)}` };
    } catch (err) {
      return { ok: false, reason: `tmpfiles.org hatası: ${err.message}` };
    }
  }

  return { ok: false, reason: `Bilinmeyen host sağlayıcı: ${provider}` };
}

async function tryHostedVideoUrlUpload({ igUserId, igToken, igVideoPath, caption, provider, thumbOffsetMs }) {
  const hostRes = await uploadToHostProvider(igVideoPath, provider);
  if (!hostRes.ok) {
    return hostRes;
  }

  try {
    const createRes = await fetchRetry(`https://graph.facebook.com/v21.0/${igUserId}/media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        media_type: 'REELS',
        video_url: hostRes.url,
        caption,
        thumb_offset: thumbOffsetMs,
        share_to_feed: true,
        access_token: igToken,
      }),
    });
    const createData = await createRes.json();
    if (!createData.id) {
      return { ok: false, reason: redactSecrets(`Instagram video_url container hatası (${hostRes.url}): ${JSON.stringify(createData)}`) };
    }

    return { ok: true, creationId: createData.id, mediaUrl: hostRes.url, cleanup: hostRes.cleanup };
  } catch (err) {
    return { ok: false, reason: redactSecrets(`Instagram video_url ağ hatası: ${err.cause?.code || err.message}`) };
  }
}

async function waitForContainerReady({ creationId, igToken, maxWaitSec = 360 }) {
  const polls = Math.ceil(maxWaitSec / 5);
  let lastStatus = 'UNKNOWN';
  for (let i = 1; i <= polls; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    const stRes = await fetchRetry(
      `https://graph.facebook.com/v21.0/${creationId}?fields=status_code,status&access_token=${igToken}`
    );
    const st = await stRes.json();
    lastStatus = st.status_code || st.status || 'UNKNOWN';
    if (st.status_code === 'FINISHED') {
      return { ok: true };
    }
    if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') {
      return { ok: false, reason: redactSecrets(`Meta işleme hatası: ${JSON.stringify(st)}`) };
    }
    if (i % 6 === 0) {
      console.log(`[Instagram] Meta işleme bekleniyor (${i * 5}s/${maxWaitSec}s) -> ${lastStatus}`);
    }
  }
  return { ok: false, reason: `Meta video işleme süresi zaman aşımına uğradı (${maxWaitSec}s, son durum: ${lastStatus})` };
}

/**
 * Publishes an MP4 as an Instagram Reel via Meta's official Graph API:
 * 1) Normalizes MP4 to strict yuv420p + compact 3.2Mbps faststart H.264
 * 2) Tries Direct Resumable Upload -> litterbox.catbox.moe -> tmpfiles.org with 6-min Meta processing poll
 * 3) Publishes the Reel once FINISHED
 */
export async function uploadToInstagramReels({ videoPath, caption, firstComment = '' }) {
  const envMap = loadEnvFallback();
  const igUserId = process.env.INSTAGRAM_ACCOUNT_ID || envMap.INSTAGRAM_ACCOUNT_ID;
  const igToken = process.env.INSTAGRAM_ACCESS_TOKEN || envMap.INSTAGRAM_ACCESS_TOKEN;

  if (!igUserId || !igToken) {
    return {
      ok: false,
      skipped: true,
      reason: 'Instagram secrets eksik (INSTAGRAM_ACCOUNT_ID / INSTAGRAM_ACCESS_TOKEN)',
    };
  }

  const igVideoPath = prepareInstagramMp4(videoPath);
  try {
    const igSizeMb = (fs.statSync(igVideoPath).size / (1024 * 1024)).toFixed(2);
    const thumbOffsetMs = getThumbOffsetMs(igVideoPath);
    console.log(`[Instagram] Normalized MP4 (${igSizeMb} MB, yuv420p, cover=${(thumbOffsetMs / 1000).toFixed(1)}s) -> Uploading...`);

    const strategies = [
      {
        name: 'video_url (GitHub Release CDN)',
        maxWaitSec: 210,
        run: () => tryHostedVideoUrlUpload({ igUserId, igToken, igVideoPath, caption, provider: 'github-cdn', thumbOffsetMs }),
      },
      {
        name: 'video_url (uguu.se)',
        maxWaitSec: 180,
        run: () => tryHostedVideoUrlUpload({ igUserId, igToken, igVideoPath, caption, provider: 'uguu', thumbOffsetMs }),
      },
      {
        name: 'video_url (litterbox)',
        maxWaitSec: 180,
        run: () => tryHostedVideoUrlUpload({ igUserId, igToken, igVideoPath, caption, provider: 'litterbox', thumbOffsetMs }),
      },
      {
        name: 'video_url (tmpfiles)',
        maxWaitSec: 180,
        run: () => tryHostedVideoUrlUpload({ igUserId, igToken, igVideoPath, caption, provider: 'tmpfiles', thumbOffsetMs }),
      },
      {
        name: 'Direct Resumable',
        maxWaitSec: 180,
        run: () => tryDirectResumableUpload({ igUserId, igToken, igVideoPath, caption, thumbOffsetMs }),
      },
    ];

    let readyCreation = null;
    const cleanups = [];
    let lastError = 'Instagram yükleme stratejisi başarısız';

    try {
      for (const strat of strategies) {
        const upRes = await strat.run();
        if (upRes.cleanup) cleanups.push(upRes.cleanup);
        if (!upRes.ok) {
          lastError = `${strat.name}: ${upRes.reason}`;
          console.warn(`[Instagram] ${lastError} -> sonraki yöntem deneniyor...`);
          continue;
        }

        console.log(`[Instagram] ${strat.name} container (${upRes.creationId}) işleniyor...`);
        const waitRes = await waitForContainerReady({
          creationId: upRes.creationId,
          igToken,
          maxWaitSec: strat.maxWaitSec,
        });
        if (waitRes.ok) {
          readyCreation = upRes;
          break;
        }
        lastError = `${strat.name}: ${waitRes.reason}`;
        console.warn(`[Instagram] ${lastError} -> sonraki yöntem deneniyor...`);
      }

      if (!readyCreation) {
        return { ok: false, reason: lastError };
      }

      const pubRes = await fetch(`https://graph.facebook.com/v21.0/${igUserId}/media_publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          creation_id: readyCreation.creationId,
          access_token: igToken,
        }),
      });
      const pubData = await pubRes.json();
      if (!pubData.id) {
        return { ok: false, reason: redactSecrets(`Instagram yayınlama hatası: ${JSON.stringify(pubData)}`) };
      }

      // Automatically post engaging binary-choice first comment to kickstart comments
      if (firstComment && firstComment.trim()) {
        try {
          await new Promise((r) => setTimeout(r, 3000));
          const cRes = await fetchRetry(`https://graph.facebook.com/v21.0/${pubData.id}/comments`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: firstComment.trim(),
              access_token: igToken,
            }),
          });
          const cData = await cRes.json();
          if (cData.id) {
            console.log(`[Instagram] ✓ Otomatik ilk yorum atıldı (id=${cData.id})`);
          } else {
            console.warn(`[Instagram] İlk yorum atlanıyor: ${JSON.stringify(cData).slice(0, 140)}`);
          }
        } catch (err) {
          console.warn(`[Instagram] İlk yorum hatası (yayın etkilenmedi): ${err.message}`);
        }
      }

      return { ok: true, id: pubData.id, ...(readyCreation.mediaUrl ? { mediaUrl: readyCreation.mediaUrl } : {}) };
    } finally {
      for (const fn of cleanups) await fn();
    }
  } finally {
    if (fs.existsSync(igVideoPath)) {
      fs.unlinkSync(igVideoPath);
    }
  }
}
