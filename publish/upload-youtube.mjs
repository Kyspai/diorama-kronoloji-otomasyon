import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { google } from 'googleapis';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CREDS_PATH = path.join(__dirname, 'youtube-client-secret.json');
const TOKEN_PATH = path.join(__dirname, 'youtube-token.json');

export async function uploadToYouTube({
  videoPath,
  title,
  description,
  tags = ['tarih', '3ddiorama', 'shorts', 'belgesel'],
  defaultLanguage = 'tr',
  privacyStatus = 'public',
  firstComment = null,
}) {
  const credsRaw =
    process.env.YOUTUBE_CLIENT_SECRET_JSON ||
    (fs.existsSync(CREDS_PATH) ? fs.readFileSync(CREDS_PATH, 'utf8') : null);
  const tokenRaw =
    process.env.YOUTUBE_TOKEN_JSON ||
    (fs.existsSync(TOKEN_PATH) ? fs.readFileSync(TOKEN_PATH, 'utf8') : null);

  if (!credsRaw || !tokenRaw) {
    return {
      ok: false,
      skipped: true,
      reason: 'YouTube OAuth secrets eksik (YOUTUBE_CLIENT_SECRET_JSON / YOUTUBE_TOKEN_JSON)',
    };
  }

  const creds = JSON.parse(credsRaw);
  const { client_id, client_secret } = creds.installed || creds.web;
  const oauth2Client = new google.auth.OAuth2(
    client_id,
    client_secret,
    'http://127.0.0.1:3456'
  );
  oauth2Client.setCredentials(JSON.parse(tokenRaw));

  const youtube = google.youtube({ version: 'v3', auth: oauth2Client });
  const res = await youtube.videos.insert({
    part: ['snippet', 'status'],
    requestBody: {
      snippet: {
        title: title.slice(0, 98),
        description,
        tags,
        categoryId: '27', // Education
        defaultLanguage,
      },
      status: {
        privacyStatus,
        selfDeclaredMadeForKids: false,
      },
    },
    media: {
      body: fs.createReadStream(videoPath),
    },
  });

  const id = res.data.id;
  let commentId = null;
  if (firstComment && id) {
    try {
      await new Promise((r) => setTimeout(r, 3000));
      const cRes = await youtube.commentThreads.insert({
        part: ['snippet'],
        requestBody: {
          snippet: {
            videoId: id,
            topLevelComment: {
              snippet: {
                textOriginal: firstComment,
              },
            },
          },
        },
      });
      commentId = cRes.data?.id || null;
      if (commentId) {
        console.log(`[YouTube] ✓ Otomatik ilk yorum eklendi (ID: ${commentId}): "${firstComment}"`);
      }
    } catch (err) {
      console.warn(`[YouTube] İlk yorum atlandı (video yayını etkilenmedi): ${err.message}`);
    }
  }
  return { ok: true, id, url: `https://youtube.com/shorts/${id}`, commentId };
}
