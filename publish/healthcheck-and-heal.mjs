import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { google } from 'googleapis';
import { generateNextEpisode } from '../scripts/generate-next-episode.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const QUEUE_PATH = path.join(PROJECT_ROOT, 'episodes', 'queue.json');

function redactSecrets(text) {
  return String(text || '')
    .replace(/access_token=[^&\s"']+/gi, 'access_token=[REDACTED]')
    .replace(/(Bearer|OAuth)\s+[A-Za-z0-9._-]+/gi, '$1 [REDACTED]');
}

function loadEnv() {
  const map = {};
  const p = path.join(PROJECT_ROOT, '.env');
  if (fs.existsSync(p)) {
    for (const l of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const i = l.indexOf('=');
      if (i > 0) map[l.slice(0, i).trim()] = l.slice(i + 1).trim();
    }
  }
  return map;
}

async function createAlertIssue(title, body) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY || 'Kyspai/diorama-kronoloji-otomasyon';
  if (!token) return;
  try {
    const existing = await fetch(`https://api.github.com/repos/${repo}/issues?state=open&per_page=10`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    }).then((r) => r.json());
    if (Array.isArray(existing) && existing.some((i) => i.title === title)) return;
    await fetch(`https://api.github.com/repos/${repo}/issues`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: redactSecrets(title), body: redactSecrets(body) }),
    });
    console.log(`[Healthcheck] ⚠ GitHub Issue alert opened: ${title}`);
  } catch (err) {
    console.warn(`[Healthcheck] Issue alert skipped: ${err.message}`);
  }
}

async function triggerWorkflow(workflowFile) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY || 'Kyspai/diorama-kronoloji-otomasyon';
  if (!token) return false;
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${workflowFile}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ref: 'main' }),
  });
  return res.ok;
}

async function main() {
  const env = loadEnv();
  const queue = JSON.parse(fs.readFileSync(QUEUE_PATH, 'utf8'));
  let queueChanged = false;
  const alerts = [];

  // 1. Live YouTube API check & Ghost-Publish Reconciliation
  const ytCredsRaw = process.env.YOUTUBE_CLIENT_SECRET_JSON || (fs.existsSync(path.join(__dirname, 'youtube-client-secret.json')) ? fs.readFileSync(path.join(__dirname, 'youtube-client-secret.json'), 'utf8') : null);
  const ytTokenRaw = process.env.YOUTUBE_TOKEN_JSON || (fs.existsSync(path.join(__dirname, 'youtube-token.json')) ? fs.readFileSync(path.join(__dirname, 'youtube-token.json'), 'utf8') : null);
  const liveYtVideos = [];

  if (ytCredsRaw && ytTokenRaw) {
    try {
      const creds = JSON.parse(ytCredsRaw);
      const { client_id, client_secret } = creds.installed || creds.web;
      const auth = new google.auth.OAuth2(client_id, client_secret, 'http://127.0.0.1:3456');
      auth.setCredentials(JSON.parse(ytTokenRaw));
      const yt = google.youtube({ version: 'v3', auth });
      const ch = await yt.channels.list({ part: ['contentDetails'], mine: true });
      const uploadsId = ch.data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
      if (uploadsId) {
        const pl = await yt.playlistItems.list({ part: ['snippet', 'contentDetails'], playlistId: uploadsId, maxResults: 10 });
        for (const it of pl.data.items || []) {
          liveYtVideos.push({
            id: it.contentDetails.videoId,
            title: (it.snippet.title || '').toLowerCase(),
            publishedAt: it.snippet.publishedAt,
          });
        }
      }
      console.log(`[Healthcheck] ✓ YouTube API healthy (${liveYtVideos.length} recent uploads verified)`);
    } catch (err) {
      const safeMsg = redactSecrets(err.message);
      alerts.push(`YouTube API / OAuth Hatası: ${safeMsg}`);
      console.error('[Healthcheck] ✗ YouTube API error:', safeMsg);
    }
  }

  // 2. Live Instagram Graph API check & Ghost-Publish Reconciliation
  const igId = process.env.INSTAGRAM_ACCOUNT_ID || env.INSTAGRAM_ACCOUNT_ID;
  const igTok = process.env.INSTAGRAM_ACCESS_TOKEN || env.INSTAGRAM_ACCESS_TOKEN;
  const liveIgMedia = [];

  if (igId && igTok) {
    try {
      const res = await fetch(`https://graph.facebook.com/v21.0/${igId}/media?fields=id,caption,timestamp&limit=10&access_token=${igTok}`);
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error?.message || `HTTP ${res.status}`);
      }
      for (const m of data.data || []) {
        liveIgMedia.push({
          id: m.id,
          caption: (m.caption || '').toLowerCase(),
          timestamp: m.timestamp,
        });
      }
      console.log(`[Healthcheck] ✓ Instagram API healthy (${liveIgMedia.length} recent Reels verified)`);
    } catch (err) {
      const safeMsg = redactSecrets(err.message);
      alerts.push(`Instagram Graph API / Token Hatası: ${safeMsg}`);
      console.error('[Healthcheck] ✗ Instagram API error:', safeMsg);
    }
  }

  // Hotfix #1: Reconcile any ghost-published episodes (uploaded live but git push missed!)
  for (const ep of queue.episodes) {
    if (ep.status === 'published' || ep.status === 'standby') continue;
    const epPath = path.join(PROJECT_ROOT, 'episodes', `${ep.slug}.json`);
    if (!fs.existsSync(epPath)) continue;
    const epJson = JSON.parse(fs.readFileSync(epPath, 'utf8'));
    const titleNeedle = String(epJson.title?.tr || epJson.cityName?.tr || ep.slug).toLowerCase().slice(0, 18);

    if (!ep.youtubeUrl) {
      const hit = liveYtVideos.find((v) => v.title.includes(titleNeedle));
      if (hit) {
        ep.youtubeUrl = `https://youtube.com/shorts/${hit.id}`;
        queueChanged = true;
        console.log(`[Hotfix #1] ✓ Reconciled ghost YouTube upload for ${ep.slug}: ${ep.youtubeUrl}`);
      }
    }
    if (!ep.instagramId) {
      const hit = liveIgMedia.find((m) => m.caption.includes(titleNeedle));
      if (hit) {
        ep.instagramId = hit.id;
        queueChanged = true;
        console.log(`[Hotfix #1] ✓ Reconciled ghost Instagram Reel for ${ep.slug}: ${ep.instagramId}`);
      }
    }
    if (ep.youtubeUrl && ep.instagramId && ep.status !== 'published') {
      ep.status = 'published';
      ep.publishedAt = ep.publishedAt || new Date().toISOString();
      delete ep.lastAttemptAt;
      queueChanged = true;
      console.log(`[Hotfix #1] ✓ Marked ${ep.slug} as 'published' after live verification!`);
    }
  }

  if (queueChanged) {
    fs.writeFileSync(QUEUE_PATH, JSON.stringify(queue, null, 2) + '\n', 'utf8');
  }

  // Hotfix #2: Check for stuck 'partial' episodes (only if < 4 attempts & JSON exists) -> trigger recover-partial.yml!
  const stuckPartial = queue.episodes.find(
    (e) =>
      e.status === 'partial' &&
      (e.recoverAttempts || 0) < 4 &&
      fs.existsSync(path.join(PROJECT_ROOT, 'episodes', `${e.slug}.json`))
  );
  if (stuckPartial) {
    console.log(`[Hotfix #2] ⚠ Stuck partial episode detected (${stuckPartial.slug}) -> triggering instant recovery!`);
    const triggered = await triggerWorkflow('recover-partial.yml');
    console.log(`[Hotfix #2] recover-partial.yml dispatch: ${triggered ? 'OK' : 'skipped (local/no token)'}`);
  }

  // Hotfix #3: Silence Guard — ONLY if > 28 hours since last publish (never overlaps normal 2/day schedule!)
  const publishedDates = queue.episodes
    .filter((e) => e.status === 'published' && e.publishedAt)
    .map((e) => new Date(e.publishedAt).getTime())
    .sort((a, b) => b - a);
  const lastPubMs = publishedDates[0] || 0;
  const hoursSinceLast = lastPubMs ? (Date.now() - lastPubMs) / 3600000 : 999;
  console.log(`[Healthcheck] Hours since last dual-platform publish: ${hoursSinceLast.toFixed(1)}h`);

  if (!stuckPartial && hoursSinceLast > 28) {
    console.log(`[Hotfix #3] ⚠ >28h silence detected (${hoursSinceLast.toFixed(1)}h) -> auto-triggering daily-diorama.yml!`);
    const triggered = await triggerWorkflow('daily-diorama.yml');
    console.log(`[Hotfix #3] daily-diorama.yml dispatch: ${triggered ? 'OK' : 'skipped (local/no token)'}`);
  }

  // Hotfix #4: Auto-refill queue if ready pending < 2
  const readyPending = queue.episodes.filter(
    (e) => e.status === 'pending' && fs.existsSync(path.join(PROJECT_ROOT, 'episodes', `${e.slug}.json`))
  ).length;
  if (readyPending < 2) {
    console.log(`[Hotfix #4] Pending buffer low (${readyPending}) -> generating next episode automatically...`);
    try {
      await generateNextEpisode();
    } catch (err) {
      console.warn(`[Hotfix #4] Auto-refill deferred: ${err.message}`);
    }
  }

  // Hotfix #5: Open GitHub Issue alert if any auth/token error occurred
  if (alerts.length > 0) {
    await createAlertIssue(
      '[ACİL] Katman Tarih Otomasyon Token/API Uyarısı',
      `Otonom sağlık kontrolü aşağıdaki kritik sorunu tespit etti:\n\n- ${alerts.join('\n- ')}\n\nZaman: ${new Date().toISOString()}`
    );
  }

  console.log('[Healthcheck] ✓ Autonomous check & self-healing cycle complete.');
}

main().catch((err) => {
  console.error('[Healthcheck ERROR]', err);
  process.exit(1);
});
