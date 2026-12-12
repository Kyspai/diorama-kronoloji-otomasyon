import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

const IGNORE_DIRS = new Set(['node_modules', 'output', '.git', 'model']);
const IGNORE_FILES = new Set([
  '.env',
  'youtube-client-secret.json',
  'youtube-token.json',
  '.DS_Store',
  'MANAGER_MEMORY.md',
  'DAILY_REPORTS.md',
  'DIORAMA-PROJE-PAKETI.md',
  'GEMINI.md',
  'README.md',
]);

function collectFiles(dir, relBase = '') {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      results.push(...collectFiles(path.join(dir, entry.name), path.posix.join(relBase, entry.name)));
    } else if (entry.isFile()) {
      if (IGNORE_FILES.has(entry.name) || entry.name.endsWith('.log')) continue;
      results.push({
        fullPath: path.join(dir, entry.name),
        repoPath: path.posix.join(relBase, entry.name),
      });
    }
  }
  return results;
}

async function ghApi(token, method, endpoint, body = null) {
  const res = await fetch(`https://api.github.com${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error(`GitHub API ${method} ${endpoint} failed (${res.status}): ${text.slice(0, 300)}`);
  }
  return data;
}

async function main() {
  const repoName = process.argv.find((a) => a.startsWith('--repo='))?.split('=')[1] || 'diorama-kronoloji-otomasyon';
  const visibility = process.argv.includes('--public') ? 'public' : 'private';
  const token = execFileSync('gh', ['auth', 'token'], { encoding: 'utf-8' }).trim();
  const user = await ghApi(token, 'GET', '/user');
  const owner = user.login;

  // Ensure repo exists (create with auto_init so main branch exists for Git Trees API)
  let repo;
  try {
    repo = await ghApi(token, 'GET', `/repos/${owner}/${repoName}`);
    console.log(`[GitHub] Existing repo found: ${repo.html_url}`);
  } catch {
    console.log(`[GitHub] Creating ${visibility} repo ${owner}/${repoName}...`);
    repo = await ghApi(token, 'POST', '/user/repos', {
      name: repoName,
      private: visibility === 'private',
      description: '3D İzometrik Tarihsel Diorama v3.5 — Otomatik YouTube Shorts & Instagram Reels Bulut Motoru',
      auto_init: true,
    });
    console.log(`[GitHub] Created: ${repo.html_url}`);
    await new Promise((r) => setTimeout(r, 1500));
  }

  const branch = repo.default_branch || 'main';
  const ref = await ghApi(token, 'GET', `/repos/${owner}/${repoName}/git/ref/heads/${branch}`);
  const parentSha = ref.object.sha;

  // Safeguard 1: Download any cloud-generated episodes/*.json missing locally so push NEVER deletes them!
  try {
    const remoteEpDir = await ghApi(token, 'GET', `/repos/${owner}/${repoName}/contents/episodes?ref=${branch}`);
    if (Array.isArray(remoteEpDir)) {
      let syncedEpCount = 0;
      for (const item of remoteEpDir) {
        if (item.type !== 'file' || !item.name.endsWith('.json') || item.name === 'queue.json' || item.name === 'topic-bank.json') continue;
        const localEpPath = path.join(PROJECT_ROOT, 'episodes', item.name);
        if (!fs.existsSync(localEpPath) && item.download_url) {
          const r = await fetch(item.download_url);
          if (r.ok) {
            fs.writeFileSync(localEpPath, await r.text(), 'utf-8');
            syncedEpCount++;
          }
        }
      }
      if (syncedEpCount > 0) {
        console.log(`[GitHub] ✓ Safeguard: synced ${syncedEpCount} cloud-generated episode JSON(s) to local episodes/`);
      }
    }
  } catch {
    // Safe to skip on first push
  }

  // Safeguard 2: auto-merge remote episodes/queue.json published/partial records so local push NEVER reverts a cloud publish
  try {
    const remoteQueueFile = await ghApi(token, 'GET', `/repos/${owner}/${repoName}/contents/episodes/queue.json?ref=${branch}`);
    if (remoteQueueFile?.content) {
      const remoteQueue = JSON.parse(Buffer.from(remoteQueueFile.content, 'base64').toString('utf-8'));
      const localQueuePath = path.join(PROJECT_ROOT, 'episodes', 'queue.json');
      const localQueue = JSON.parse(fs.readFileSync(localQueuePath, 'utf-8'));
      let mergedCount = 0;
      let addedCount = 0;
      localQueue.episodes = localQueue.episodes || [];
      for (const rEp of remoteQueue.episodes || []) {
        const lEp = localQueue.episodes.find((e) => e.slug === rEp.slug);
        if (!lEp) {
          localQueue.episodes.push(rEp);
          addedCount++;
          continue;
        }
        if (rEp.status !== 'published' && rEp.status !== 'partial' && rEp.status !== 'yt-only') continue;
        if (lEp.status !== 'published' && lEp.status !== 'yt-only' && (rEp.status === 'published' || !lEp.youtubeUrl || !lEp.instagramId)) {
          lEp.status = rEp.status;
          if (rEp.youtubeUrl) lEp.youtubeUrl = rEp.youtubeUrl;
          if (rEp.instagramId) lEp.instagramId = rEp.instagramId;
          if (rEp.publishedAt) lEp.publishedAt = rEp.publishedAt;
          mergedCount++;
        }
      }
      if (mergedCount > 0 || addedCount > 0) {
        fs.writeFileSync(localQueuePath, JSON.stringify(localQueue, null, 2) + '\n', 'utf-8');
        console.log(`[GitHub] ✓ Safeguard: preserved ${mergedCount} updated & ${addedCount} cloud-only record(s) in episodes/queue.json`);
      }
    }
  } catch {
    // First push or queue.json not on remote yet — safe to skip
  }

  const files = collectFiles(PROJECT_ROOT);
  console.log(`[GitHub] Uploading ${files.length} project files to ${owner}/${repoName}@${branch}...`);

  const treeItems = [];
  for (const f of files) {
    const contentB64 = fs.readFileSync(f.fullPath).toString('base64');
    const blob = await ghApi(token, 'POST', `/repos/${owner}/${repoName}/git/blobs`, {
      content: contentB64,
      encoding: 'base64',
    });
    treeItems.push({
      path: f.repoPath,
      mode: '100644',
      type: 'blob',
      sha: blob.sha,
    });
  }

  const tree = await ghApi(token, 'POST', `/repos/${owner}/${repoName}/git/trees`, {
    tree: treeItems,
  });

  const isOrphan = process.argv.includes('--orphan');
  const commit = await ghApi(token, 'POST', `/repos/${owner}/${repoName}/git/commits`, {
    message: isOrphan
      ? 'chore: clean runtime release'
      : 'feat: 3D Isometric Historical Diorama v3.5 + YouTube/Instagram GitHub Actions automation',
    tree: tree.sha,
    parents: isOrphan ? [] : [parentSha],
  });

  await ghApi(token, 'PATCH', `/repos/${owner}/${repoName}/git/refs/heads/${branch}`, {
    sha: commit.sha,
    force: false,
  });

  console.log(`\n[GitHub] ✓ Successfully published to ${repo.html_url}`);
  console.log(`[GitHub] Actions URL: ${repo.html_url}/actions`);
  console.log(`[GitHub] Secrets URL: ${repo.html_url}/settings/secrets/actions\n`);
}

main().catch((err) => {
  console.error('[GitHub Push Error]', err.message);
  process.exit(1);
});
