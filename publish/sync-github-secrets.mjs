import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const REPO = process.argv.find((a) => a.startsWith('--repo='))?.split('=')[1] || 'Kyspai/diorama-kronoloji-otomasyon';

function loadEnvMap() {
  const map = {};
  const candidates = [
    path.join(PROJECT_ROOT, '.env'),
    path.join(PROJECT_ROOT, 'render', '.env'),
    path.resolve(PROJECT_ROOT, '..', 'tarih-shorts-projesi', 'render', '.env'),
  ];
  for (const p of candidates) {
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf-8').split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.+)$/);
      if (m && !map[m[1]]) map[m[1]] = m[2].trim();
    }
  }
  return map;
}

function setSecret(name, value) {
  execFileSync('gh', ['secret', 'set', name, '--repo', REPO], {
    input: value,
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  console.log(`[Secrets] ✓ ${name} -> ${REPO}`);
}

const envMap = loadEnvMap();
let count = 0;

if (envMap.GEMINI_API_KEY) {
  setSecret('GEMINI_API_KEY', envMap.GEMINI_API_KEY);
  count++;
}

const ytCreds = path.join(PROJECT_ROOT, 'publish', 'youtube-client-secret.json');
if (fs.existsSync(ytCreds)) {
  setSecret('YOUTUBE_CLIENT_SECRET_JSON', fs.readFileSync(ytCreds, 'utf-8'));
  count++;
}

const ytToken = path.join(PROJECT_ROOT, 'publish', 'youtube-token.json');
if (fs.existsSync(ytToken)) {
  setSecret('YOUTUBE_TOKEN_JSON', fs.readFileSync(ytToken, 'utf-8'));
  count++;
}

if (envMap.KATMAN_INSTAGRAM_ACCOUNT_ID || envMap.INSTAGRAM_ACCOUNT_ID) {
  const igId = envMap.KATMAN_INSTAGRAM_ACCOUNT_ID || (fs.existsSync(path.join(PROJECT_ROOT, '.env')) ? envMap.INSTAGRAM_ACCOUNT_ID : null);
  const igTok = envMap.KATMAN_INSTAGRAM_ACCESS_TOKEN || (fs.existsSync(path.join(PROJECT_ROOT, '.env')) ? envMap.INSTAGRAM_ACCESS_TOKEN : null);
  if (igId && igTok) {
    setSecret('INSTAGRAM_ACCOUNT_ID', igId);
    setSecret('INSTAGRAM_ACCESS_TOKEN', igTok);
    count += 2;
  }
}

console.log(`\n[Secrets] Toplam ${count} gizli anahtar ${REPO} reposuna senkronize edildi.`);
