import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const QUEUE_PATH = path.join(PROJECT_ROOT, 'episodes', 'queue.json');
const BANK_PATH = path.join(PROJECT_ROOT, 'episodes', 'topic-bank.json');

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

function pickNextTopic(queue, bank) {
  const existingSlugs = new Set(queue.episodes.map((e) => e.slug));
  const existingStems = new Set(queue.episodes.map((e) => e.slug.split('-')[0].toLowerCase()));
  for (const t of bank.topics) {
    const stem = t.slug.split('-')[0].toLowerCase();
    if (!existingSlugs.has(t.slug) && !existingStems.has(stem)) {
      return t;
    }
    const existing = queue.episodes.find((e) => e.slug === t.slug);
    const jsonExists = fs.existsSync(path.join(PROJECT_ROOT, 'episodes', `${t.slug}.json`));
    if (existing && existing.status === 'planned' && !jsonExists) {
      return t;
    }
  }
  return null; // All curated topics used -> ask Gemini to invent a new historical city/monument!
}

function validateAndSanitizeEpisode(ep, topic) {
  if (!ep || !Array.isArray(ep.nodes) || ep.nodes.length < 7 || ep.nodes.length > 11) {
    throw new Error(`Generated episode must have 7-11 nodes (got ${ep?.nodes?.length ?? 0})`);
  }
  if (!Array.isArray(ep.structures) || ep.structures.length < 10) {
    throw new Error(`Generated episode must have at least 10 structures (got ${ep?.structures?.length ?? 0})`);
  }

  const allowedTypes = new Set([
    'forest-grove',
    'ancient-citadel',
    'sandstone-cluster',
    'city-walls',
    'dome-monument',
    'stone-bridge',
    'grid-quarter',
    'train-station',
    'modern-bridge',
    'modern-district',
    'galata-tower',
    'maiden-tower',
    'minaret-spire',
    'amphitheater',
    'aqueduct',
    'lighthouse',
    'fairy-chimneys',
    'pyramid',
    'megalith-ring',
    'classical-temple',
    'obelisk-monument',
    'clock-tower',
  ]);
  const allowedWeathers = new Set([
    'golden-dawn',
    'bright-noon',
    'crimson-siege-dusk',
    'winter-snow',
    'modern-twilight-city-lights',
  ]);
  const allowedSfx = new Set(['ancient', 'medieval', 'siege', 'industrial', 'modern']);

  ep.slug = topic?.slug || ep.slug;
  ep.seed = Number(ep.seed) || Math.floor(10000 + Math.random() * 900000);
  ep.rewindHookSec = 1.8;
  ep.splitWipeDurationSec = 3.6;
  ep.outroDurationSec = 3.4;
  if (!ep.openingHook) {
    const cTr = ep.cityName?.tr || ep.slug;
    const cEn = ep.cityName?.en || ep.slug;
    ep.openingHook = {
      tr: `${cTr} nasıl bu hale geldi? Yüzyılları geri sarıyoruz!`,
      en: `How did ${cEn} transform across centuries? Rewinding time!`,
    };
  }
  if (!ep.commentPoll) {
    ep.commentPoll = {
      tr: 'Sıradaki bölümde hangi şehrin veya tarihi olayın sırrını çözelim? Yorumda yaz 👇',
      en: 'Which city or historical mystery should we cover next? Comment below 👇',
    };
  }
  const allowedPresets = new Set(['inland-plateau', 'mountain-escarpment', 'coastal-bay', 'river-valley', 'istanbul-bosphorus']);
  const allowedBiomes = new Set(['steppe-arid', 'mediterranean', 'blacksea-lush']);
  const preset = allowedPresets.has(ep.terrain?.preset) ? ep.terrain.preset : 'inland-plateau';
  const biome = allowedBiomes.has(ep.terrain?.biome) ? ep.terrain.biome : 'mediterranean';
  const isDry = preset === 'inland-plateau' || preset === 'mountain-escarpment' || ep.terrain?.hasWater === false;

  ep.terrain = {
    preset,
    biome,
    hasWater: !isDry,
    size: 640,
    segments: 160,
    riverAmplitude: isDry ? 0 : (Number(ep.terrain?.riverAmplitude) || 20),
    riverFrequency: isDry ? 0 : (Number(ep.terrain?.riverFrequency) || 0.016),
    riverWidth: isDry ? 0 : (preset === 'coastal-bay' ? 0 : (Number(ep.terrain?.riverWidth) || 18)),
    ...(preset === 'coastal-bay' ? { coastOffset: Number(ep.terrain?.coastOffset) || 78 } : {}),
    citadelHill: ep.terrain?.citadelHill || { x: -58, z: -20 },
  };

  ep.structures = ep.structures
    .filter((s) => allowedTypes.has(s.type))
    .map((s, idx) => ({
      ...s,
      id: s.id || `struct-${idx + 1}`,
      x: Math.max(-180, Math.min(180, Number(s.x) || 0)),
      z: Math.max(-180, Math.min(180, Number(s.z) || 0)),
      bornAtNode: Math.max(0, Math.min(10, Number(s.bornAtNode) || 0)),
    }));

  ep.nodes = ep.nodes.map((n, idx) => ({
    durationSec: idx === 10 ? 5.2 : 4.4,
    era: n.era || { tr: `Dönem ${idx + 1}`, en: `Era ${idx + 1}` },
    flagColor: n.flagColor || '#B84A39',
    year: n.year || { tr: String(1000 + idx * 100), en: String(1000 + idx * 100) },
    title: n.title || { tr: `KRONOLOJİ ${idx + 1}`, en: `MILESTONE ${idx + 1}` },
    subtitle: n.subtitle || { tr: 'Tarihsel dönüşüm · şehir büyüyor', en: 'Historical shift · the city grows' },
    narration: n.narration || { tr: 'Şehir yeni bir çağa giriyor.', en: 'The city enters a new era.' },
    population: Math.max(500, Number(n.population) || 10000),
    scaleMeters: [100, 200, 500].includes(Number(n.scaleMeters)) ? Number(n.scaleMeters) : 200,
    ...(n.secretFact ? { secretFact: n.secretFact } : {}),
    weather: allowedWeathers.has(n.weather) ? n.weather : 'bright-noon',
    sfx: allowedSfx.has(n.sfx) ? n.sfx : 'medieval',
    simulations: Array.isArray(n.simulations) ? n.simulations : ['river-ships', 'waving-era-flags'],
    camera: {
      yawDeg: Number(n.camera?.yawDeg ?? idx * 33),
      pitchDeg: Math.max(28, Math.min(44, Number(n.camera?.pitchDeg) || 36)),
      lookAt: Array.isArray(n.camera?.lookAt) && n.camera.lookAt.length === 3 ? n.camera.lookAt : [0, 6, 0],
    },
  }));

  return ep;
}

export async function generateNextEpisode() {
  const apiKey = loadApiKey();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY bulunamadı — otomatik senaryo üretilemiyor.');
  }

  const queue = JSON.parse(fs.readFileSync(QUEUE_PATH, 'utf-8'));
  const bank = JSON.parse(fs.readFileSync(BANK_PATH, 'utf-8'));
  const topic = pickNextTopic(queue, bank);
  const existingSlugs = queue.episodes.map((e) => e.slug);

  const topicPrompt = topic
    ? `Konu: ${topic.titleTr} (${topic.titleEn}), slug="${topic.slug}", şehir/yapı="${topic.cityTr}" / "${topic.cityEn}", zaman aralığı="${topic.spanTr}" / "${topic.spanEn}". Öne çıkan unsurlar: ${topic.highlight}.`
    : `Şu listede OLMAYAN, Türk izleyicinin çok merak edeceği yeni bir konu seç (slug benzersiz olsun). %80 ÖNCELİKLE Türkiye'nin tarihi şehirleri, Anadolu antik kentleri veya Osmanlı/Türk dünyası mirası seç (örn: Amasya, Sinop, Sivas, Erzurum, Van, Bodrum, Hatay, Kayseri, Malazgirt, Buhara, İshak Paşa Sarayı vb.); %20 sadece dünyaca ünlü dev harikalar (Aztek Tenochtitlan, Machu Picchu, Çin Seddi vb.) seç — bilinmeyen küçük Avrupa kasabaları SEÇME! Kullanılmış liste: ${existingSlugs.join(', ')}.`;

  const prompt = `Sen ödüllü bir 3D izometrik tarihsel belgesel yönetmenisin.
Aşağıdaki konu için "Katman Tarih" (@katmantarih3d) kanalının 3D diorama motoruna %100 uyumlu, eksiksiz bir JSON bölüm dosyası üret.

${topicPrompt}

ZORUNLU KURALLAR:
1. Çıktı YALNIZCA geçerli ham JSON nesnesi olmalı (markdown backtick veya açıklama yazma).
2. GERÇEK COĞRAFYA KURALI (ZORUNLU): Harita boyutu 640x640'tır. Şehrin GERÇEK coğrafyasına göre "terrain.preset" ve "terrain.biome" seç — ASLA denizi veya büyük nehri olmayan bir kara şehrinin ortasından su/deniz geçirme!
   - Kara / plato / step şehirleri (Ankara, Konya, Gaziantep, Göbeklitepe, Hattuşa, Roma/Kolezyum vb.): "preset": "inland-plateau", "biome": "steppe-arid", "hasWater": false, "riverWidth": 0 (köprü ve "river-ships" KULLANMA!).
   - Sarp yamaç / dağ şehirleri (Mardin, Nemrut, Sümela, Safranbolu): "preset": "mountain-escarpment", "biome": "steppe-arid" veya "blacksea-lush", "hasWater": false, "riverWidth": 0.
   - Deniz kıyısı şehirleri (İzmir, Antalya, Trabzon, Çanakkale, Atina, Venedik): "preset": "coastal-bay", "biome": "mediterranean" veya "blacksea-lush", "hasWater": true, "coastOffset": 78 (deniz güneyde z>78 tarafında; tüm yapılar z<62 kuru kara üzerinde olsun!).
   - Sadece gerçekten içinden büyük nehir geçen şehirler (Edirne/Meriç, Kahire/Nil, Amasya): "preset": "river-valley", "hasWater": true, "riverWidth": 18.
   Yapı koordinatlarını (x, z) -135 ile +135 arasında GENİŞ ve FERAH dağıt ki hiçbir yapı üst üste binmesin!
3. Tam 8 vurucu kronolojik düğüm ("nodes") üret (MÖ/kuruluştan 2026'ya) — böylece toplam video ~42-48 saniye (< 60 sn!) yüksek tamamlama bandında kalır, cümleler asla kesilmez!
4. Her düğümde hem "tr" hem "en" alanları olsun: era, year, title (BÜYÜK HARF), subtitle (ortasında · olan 1 satır), narration (3.5-4.2 saniyede okunacak doğal, tam anlamlı, sinematik, vurucu tek cümle).
5. En az 2 düğümde scaleMeters: 100 ve şaşırtıcı tek satırlık "secretFact": { "tr": "...", "en": "..." } olsun.
6. En az 1 düğümde savaş/kuşatma/deprem/yangın nedeniyle "weather": "crimson-siege-dusk", "sfx": "siege", "simulations": ["siege-cannon-sparks", "waving-era-flags"] ve nüfusta gerçekçi bir düşüş olsun.
7. En az 1 düğümde "weather": "winter-snow", 1 düğümde "sfx": "industrial" + "simulations": ["steam-train", "waving-era-flags"], son düğümde (2026) "weather": "modern-twilight-city-lights" ve "scaleMeters": 500 olsun.
8. "structures" dizisinde en az 14 yapı olsun; SENARYODAKİ GERÇEK ANITLARA BİREBİR UYGUN tipleri seç: pyramid (piramitler), megalith-ring (Göbeklitepe/dikilitaş çemberi), classical-temple (Parthenon/Artemis/Roma tapınağı), obelisk-monument (Nemrut/dikilitaş anıt), clock-tower (saat kulesi), amphitheater (Kolezyum/antik tiyatro), aqueduct (su kemeri), dome-monument (cami/bazilika), minaret-spire, lighthouse, fairy-chimneys, ancient-citadel, city-walls, sandstone-cluster, grid-quarter, stone-bridge, train-station, modern-bridge, modern-district, forest-grove.
9. "labels" dizisinde 4-6 önemli yer etiketi olsun.
10. VİRAL BAŞLIK, HOOK KÜTÜPHANESİ & KUSURSUZ DÖNGÜ KURALLARI (ZORUNLU):
   - "title": Düz "X'in Y Yılı" YASAK! YouTube Başlık 7 Ailesi'nden ("Gizli Gerçek" veya "Büyük Kırılma") somut, merak uyandıran başlık yaz (örn: "[Olayın] Asıl Nedeni", "[Konu] Hakkında Kimsenin Söylemediği", "24 Saatte Haritadan Silinen Şehir").
   - "openingHook": İlk 2 saniyede kaydırmayı durduran tokat gibi tek kısa cümle (maks 8-10 kelime). Şu 4 kalıptan birini seç: (1) Sayı ile başla ("72 gemi, tek gece, sıfır deniz."), (2) Ters hüküm ("Piramitler aslında çöl rengi değildi."), (3) Sahne girişi ("Öğle vakti güneş üç dakikada kapandı."), (4) Kıyas ("12.000 yıl ayakta kaldı, tek kararla sulara gömüldü.").
   - "AI YAZMIŞ" İŞARETLERİ YASAK: Uzun tire (—), boş "efsanevi/büyüleyici/tarihe tanıklık" dolgu kelimeleri, yapay karşıtlıklar ve vaaz tonu KULLANMA! Somut sayı, net vaat ve doğal Türkçe kullan.
   - "commentPoll": Tartışma veya memleket gururu tetikleyen soru (örn: "Bu şehri tek kelimeyle anlat — memleketliler yorumda 👇" veya "Sence asıl dönüm noktası hangisiydi: A mı, B mi? 👇").
   - "finaleNarration": Son cümlesi izleyiciyi tekrar başa/kancaya bağlayan vurucu kapanış (seamless loop hissi).
   - "outroHeadline": { "tr": "{Şehir}lı arkadaşına gönder", "en": "Send this to a friend from {City}" }, "nextEpisodeTeaser": { "tr": "Sıradaki Bölüm Çok Yakında →", "en": "Next Episode Coming Soon →" }.

JSON ŞEMASI:
{
  "slug": "...",
  "seed": 12345,
  "cityName": { "tr": "...", "en": "..." },
  "spanLabel": { "tr": "...", "en": "..." },
  "title": { "tr": "...", "en": "..." },
  "openingHook": { "tr": "...", "en": "..." },
  "commentPoll": { "tr": "...", "en": "..." },
  "outroHeadline": { "tr": "...", "en": "..." },
  "nextEpisodeTeaser": { "tr": "...", "en": "..." },
  "finaleNarration": { "tr": "...", "en": "..." },
  "terrain": { "riverAmplitude": 24, "riverFrequency": 0.016, "riverWidth": 24, "citadelHill": { "x": -56, "z": -18 } },
  "structures": [ { "id": "...", "type": "...", "x": -56, "z": -18, "bornAtNode": 0 } ],
  "labels": [ { "name": { "tr": "...", "en": "..." }, "x": -56, "z": -18, "yOffset": 14, "bornAtNode": 0 } ],
  "nodes": [ { "era": {"tr":"","en":""}, "flagColor": "#8E6B4B", "year": {"tr":"","en":""}, "title": {"tr":"","en":""}, "subtitle": {"tr":"","en":""}, "narration": {"tr":"","en":""}, "population": 2000, "scaleMeters": 200, "weather": "golden-dawn", "sfx": "ancient", "simulations": ["river-ships", "waving-era-flags"], "camera": { "yawDeg": 30, "pitchDeg": 36, "lookAt": [-40, 6, -10] } } ]
}`;

  const models = [
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.1-pro-preview',
    'gemini-4-hydrogen',
  ];
  let rawText = null;
  let lastErr = '';

  for (const model of models) {
    for (let attempt = 1; attempt <= 4; attempt++) {
      console.log(`[ScenarioGen] Generating next episode via ${model} (${topic?.slug || 'AI-selected'}, attempt ${attempt}/4)...`);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.7,
            },
          }),
        }
      );
      const data = await res.json();
      const candidate = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (candidate) {
        rawText = candidate.trim();
        break;
      }
      lastErr = `${model} (${res.status}): ${JSON.stringify(data).slice(0, 180)}`;
      console.warn(`[ScenarioGen] ${lastErr}`);
      if (res.status === 503 || res.status === 429) {
        const waitMs = attempt * 10000;
        console.log(`[ScenarioGen] Temporary ${res.status} on ${model}, retrying in ${waitMs / 1000}s...`);
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      break;
    }
    if (rawText) break;
  }

  if (!rawText) {
    throw new Error(`Gemini senaryo üretimi başarısız: ${lastErr}`);
  }

  // Strip accidental markdown fences if any
  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = validateAndSanitizeEpisode(JSON.parse(cleaned), topic);

  const outPath = path.join(PROJECT_ROOT, 'episodes', `${parsed.slug}.json`);
  fs.writeFileSync(outPath, JSON.stringify(parsed, null, 2) + '\n', 'utf-8');

  // Update queue.json (promote existing planned entry or append new pending entry)
  const existing = queue.episodes.find((e) => e.slug === parsed.slug);
  if (existing) {
    existing.status = 'pending';
    existing.generatedAt = new Date().toISOString();
  } else {
    queue.episodes.push({
      slug: parsed.slug,
      lang: 'tr',
      status: 'pending',
      generatedAt: new Date().toISOString(),
      tags: [parsed.slug.split('-')[0], 'tarih', 'katmantarih', '3ddiorama', 'shorts', 'reels'],
    });
  }
  fs.writeFileSync(QUEUE_PATH, JSON.stringify(queue, null, 2) + '\n', 'utf-8');

  console.log(`[ScenarioGen] ✓ Created new episode: ${outPath} (added to queue as 'pending')`);
  return { slug: parsed.slug, outPath };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  generateNextEpisode().catch((err) => {
    console.error('[ScenarioGen ERROR]', err);
    process.exit(1);
  });
}
