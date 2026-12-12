import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const QUEUE_PATH = path.join(PROJECT_ROOT, 'episodes', 'queue.json');
const BANK_2D_PATH = path.join(PROJECT_ROOT, 'episodes', 'topic-bank-2d.json');

function loadApiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  if (process.env.GOOGLE_API_KEY) return process.env.GOOGLE_API_KEY;
  const envPath = path.join(PROJECT_ROOT, '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf-8').split(/\r?\n/)) {
      const m = line.match(/^(GEMINI_API_KEY|GOOGLE_API_KEY)=(.+)$/);
      if (m) return m[2].trim().replace(/^["']|["']$/g, '');
    }
  }
  return null;
}

const SYSTEM_PROMPT = `Sen Katman Tarih (@katmantarih3d) kanalının baş tarih editörü ve 2D vektör infografik yönetmenisin.
Görevin: Verilen tek bir çarpıcı tarihi olay / savaş taktiği / mühendislik harikası için 9 cümlelik (her cümleye YEPYENİ KARE, 35-45 sn) 2D Vektör & İnfografik Belgesel JSON'u üretmek.

ZORUNLU KURALLAR:
1. TAM 9 DÜĞÜM (nodes.length === 9). Her düğümde SADECE 1 VURUCU TÜRKÇE CÜMLE (10-16 kelime, doğal ve akıcı, em-dash "—" ve "gizli sır/efsanevi" AI klişesi YASAK!).
2. Başlıkta mutlaka NET ŞEHİR/OLAY ADI + SOMUT SAYI veya ÇARPICI GERÇEK olsun ("7000 Yıldır Düşmeyen Kalenin Sırrı" gibi belirsiz clickbait YASAK).
3. HER VİDEOYA ÖZEL GÖRSEL ZORUNLULUĞU:
   - theme: "seljuk_parchment" | "ottoman_crimson" | "maritime_blueprint" | "ancient_terracotta" | "modern_archive"
   - characterArchetype (video boyunca tek karakter kilitli): "ottoman_young" | "ottoman_elder" | "roman_general" | "mongol_khan" | "medieval_king" | "knight_commander" | "renaissance_genius" | "modern_officer" | "modern_scientist" | "plague_doctor"
   - 9 sahnenin en az 3'ünde o olaya %100 ÖZEL, sade ama etkileyici inline SVG vektör çizim ("customSvg": "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 800 760'>...</svg>") üret! Böylece hiçbir 2D video bir öncekiyle aynı görsellere sahip olmaz.
   - Kalan sahnelerde şu veri güdümlü sahne tiplerini konuya özel data ile çeşitlendir:
     * "piktogram": { leftLabel, leftValue, leftIcons(10-40), leftIcon("soldier"|"ship"|"cannon"|"mine"), rightLabel, rightValue, rightIcons(4-20), rightIcon, ratioText, calloutTop, calloutBottom }
     * "harita": { mapPreset("eastern_anatolia"|"bosphorus_istanbul"|"gallipoli_strait"|"aegean_mediterranean"), waterName, targetName, targetX(300-700), targetY(650-950), mountains:[{x,y,label}], routes:[{x1,y1,x2,y2,cx,cy,color:"primary"|"secondary",dashed:bool}], legend1, legend2 }
     * "karakter": { characterTitle, quoteLine1, quoteLine2, badge1, badge2 }
     * "karar": { decisionType("chess"|"scale"|"crossroads"|"hourglass"), optionATitle, optionASub, optionBTitle, optionBSub }
     * "taktik": { tacticType("false_retreat"|"pincer_crescent"|"land_ships"|"naval_mines"), bannerText, centerLabel, centerSub, retreatLabel, enemyCenter }
     * "kesit": { leftTitle, leftVisual("heavy_armor"|"composite_bow"|"great_cannon"|"iron_chain"|"wooden_ship"|"stone_wall"), leftMetric, leftSub, leftBarPct, leftBarLabel, rightTitle, rightVisual, rightMetric, rightSub, rightBarPct, rightBarLabel }
     * "metafor": { metaphorType("cracked_shield_key"|"broken_chain"), stampTitle, stampSub }
     * "kapanis": { yearSpan, legacySub, pollQuestion }

SADECE GEÇERLİ JSON DÖNDÜR (markdown code fence olmadan).`;

export async function generateNext2DEpisode() {
  const apiKey = loadApiKey();
  if (!apiKey) throw new Error('GEMINI_API_KEY bulunamadı!');

  const queue = JSON.parse(fs.readFileSync(QUEUE_PATH, 'utf-8'));
  const usedSlugs = new Set(queue.episodes.map((e) => e.slug));
  const usedStems = new Set(queue.episodes.map((e) => e.slug.split('-')[0].toLowerCase()));
  const bank = fs.existsSync(BANK_2D_PATH)
    ? JSON.parse(fs.readFileSync(BANK_2D_PATH, 'utf-8'))
    : { topics: [] };

  let pick = (bank.topics || []).find((t) => {
    if (t.enabled === false) return false;
    const stem = t.slug.split('-')[0].toLowerCase();
    return !usedSlugs.has(t.slug) && !usedStems.has(stem);
  });
  const topicPrompt = pick
    ? `Konu: "${pick.title}" (slug: "${pick.slug}", theme: "${pick.theme}", characterArchetype: "${pick.archetype}", decisionType: "${pick.decisionType}", mapPreset: "${pick.mapPreset}")`
    : `Yeni bir Türkiye / Anadolu / Osmanlı veya Türk tarihinden çok çarpıcı tek bir savaş taktiği veya mühendislik olayı seç (daha önce işlenenler hariç: ${[...usedSlugs].slice(-20).join(', ')}).`;

  const models = ['gemini-2.5-flash', 'gemini-2.5-pro'];
  let episode = null;
  let lastErr = null;

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: `${topicPrompt}\n\nLütfen format="2d-infographic", rewindHookSec=0, splitWipeDurationSec=0, outroDurationSec=1.2 ve tam 9 nodes içeren eksiksiz JSON üret.` }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.7 },
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      const json = await res.json();
      const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, '').trim());
      if (!parsed.slug || !Array.isArray(parsed.nodes) || parsed.nodes.length < 7) {
        throw new Error('Eksik 2D bölüm şeması');
      }
      parsed.format = '2d-infographic';
      parsed.rewindHookSec = 0;
      parsed.splitWipeDurationSec = 0;
      parsed.outroDurationSec = 1.2;
      for (const node of parsed.nodes) {
        if (typeof node.customSvg === 'string') {
          const svg = node.customSvg.trim();
          if (!svg.startsWith('<svg') || !/viewBox\s*=/i.test(svg)) {
            delete node.customSvg;
          } else {
            node.customSvg = svg;
          }
        }
      }
      episode = parsed;
      break;
    } catch (err) {
      lastErr = err;
      console.warn(`[Gen2D] ${model} failed: ${err.message}`);
    }
  }

  if (!episode) throw lastErr || new Error('2D bölüm üretilemedi');

  const epFile = path.join(PROJECT_ROOT, 'episodes', `${episode.slug}.json`);
  fs.writeFileSync(epFile, JSON.stringify(episode, null, 2) + '\n', 'utf-8');

  if (!queue.episodes.some((e) => e.slug === episode.slug)) {
    queue.episodes.push({
      slug: episode.slug,
      lang: 'tr',
      format: '2d-infographic',
      status: 'pending',
      generatedAt: new Date().toISOString(),
      tags: ['tarih', 'katmantarih', 'infografik', 'belgesel', 'shorts', 'reels'],
    });
    fs.writeFileSync(QUEUE_PATH, JSON.stringify(queue, null, 2) + '\n', 'utf-8');
  }

  console.log(`[Gen2D] ✓ Yeni 2D bölüm üretildi: ${episode.slug} (${episode.nodes.length} sahne)`);
  return episode;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  generateNext2DEpisode().catch((err) => {
    console.error('[Gen2D Error]', err);
    process.exit(1);
  });
}
