import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { google } from 'googleapis';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CREDS_PATH = path.join(__dirname, 'youtube-client-secret.json');
const TOKEN_PATH = path.join(__dirname, 'youtube-token.json');

if (!fs.existsSync(CREDS_PATH)) {
  console.error(`\n[Hata] ${CREDS_PATH} bulunamadı.`);
  console.error('Google Cloud Console -> APIs & Services -> Credentials -> OAuth 2.0 Client ID (Desktop app)');
  console.error('dosyasını indirip publish/youtube-client-secret.json olarak kaydedin ve bu komutu tekrar çalıştırın.\n');
  process.exit(1);
}

const creds = JSON.parse(fs.readFileSync(CREDS_PATH, 'utf-8'));
const { client_id, client_secret } = creds.installed || creds.web;
const redirectUri = 'http://127.0.0.1:3456';
const oauth2Client = new google.auth.OAuth2(client_id, client_secret, redirectUri);

const authUrl = oauth2Client.generateAuthUrl({
  access_type: 'offline',
  prompt: 'consent',
  scope: [
    'https://www.googleapis.com/auth/youtube.upload',
    'https://www.googleapis.com/auth/youtube.force-ssl',
  ],
});

console.log('\n[YouTube OAuth] Aşağıdaki bağlantıyı tarayıcıda açıp YouTube kanal hesabınızla onaylayın:\n');
console.log(authUrl + '\n');

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1:3456');
  const code = url.searchParams.get('code');
  if (!code) {
    res.writeHead(400);
    res.end('Missing OAuth code');
    return;
  }

  try {
    const exactRedirect = `http://${req.headers.host || '127.0.0.1:3456'}${url.pathname === '/' ? '' : url.pathname}`;
    const { tokens } = await oauth2Client.getToken({ code, redirect_uri: exactRedirect });
    fs.writeFileSync(TOKEN_PATH, JSON.stringify(tokens, null, 2), 'utf-8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h2>Katman Tarih YouTube OAuth tamamlandi! Bu sekmeyi kapatabilirsiniz.</h2>');
    console.log(`[YouTube OAuth] ✓ Token kaydedildi: ${TOKEN_PATH}`);
    server.close();
  } catch (err) {
    res.writeHead(500);
    res.end(`OAuth error: ${err.message}`);
    console.error('[YouTube OAuth Error]', err);
  }
});

server.listen(3456, '127.0.0.1', () => {
  console.log('[YouTube OAuth] Callback sunucusu dinleniyor: http://127.0.0.1:3456');
});
