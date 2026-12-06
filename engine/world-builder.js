import * as THREE from 'three';

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Helper: exact center X of the Bosphorus Strait at any Z coordinate (for Istanbul 640x640 world).
 */
export function getBosphorusCenterX(z) {
  // Real Istanbul Bosphorus runs SSW -> NNE with gentle natural bends (Beşiktaş, Bebek, Hisar)
  return 10 - z * 0.14 + Math.sin(z * 0.017 + 0.5) * 18 + Math.cos(z * 0.009) * 8;
}

/**
 * Returns whether this city's real-life geography actually has a sea/strait/river.
 * Inland plateaus (Gaziantep, Konya, Göbeklitepe, Ankara) and mountain escarpments
 * (Mardin, Nemrut) have ZERO water, ZERO piers, and ZERO ships!
 */
export function terrainHasWater(terrainCfg = {}) {
  if (terrainCfg.hasWater === false) return false;
  if (terrainCfg.preset === 'inland-plateau' || terrainCfg.preset === 'mountain-escarpment') {
    return false;
  }
  if (terrainCfg.preset === 'istanbul-bosphorus' || terrainCfg.preset === 'coastal-bay') {
    return true;
  }
  return (terrainCfg.riverWidth ?? 13.5) > 0;
}

function getRawTerrainHeight(x, z, terrainCfg = {}) {
  if (terrainCfg.preset === 'istanbul-bosphorus') {
    const bosphorusX = getBosphorusCenterX(z);
    // Strait width ~28-34 units, flaring smoothly south into the Sea of Marmara
    const marmaraFlare = z > 52 ? Math.pow((z - 52) / 36, 1.5) * 42 : 0;
    const bosphorusHalfW = 15.5 + marmaraFlare;
    const distBosphorus = Math.abs(x - bosphorusX);

    // Sea of Marmara open water south of Historic Peninsula & Kadıköy
    const europeSouthShoreZ = 84 - Math.max(0, (x + 20) * 0.18) + Math.sin(x * 0.03) * 5;
    const asiaSouthShoreZ = 108 + Math.sin(x * 0.025) * 8;
    const isMarmara =
      (x < bosphorusX && z > europeSouthShoreZ) ||
      (x >= bosphorusX && z > asiaSouthShoreZ);

    // Golden Horn (Haliç): iconic curved estuary branching NW from Sarayburnu into Europe
    const halicMouthX = getBosphorusCenterX(6) - 10;
    const dxIntoEurope = Math.max(0, halicMouthX - x);
    const halicCenterZ = 6 - dxIntoEurope * 0.44 - Math.sin(dxIntoEurope * 0.028) * 9;
    const halicHalfW = Math.max(2.5, 9.5 - dxIntoEurope * 0.038);
    const distHalic = Math.abs(z - halicCenterZ);
    const inHalic = x < halicMouthX + 6 && x > -155 && distHalic < halicHalfW;

    // Maiden's Tower tiny rocky islet right off Salacak/Üsküdar
    const maidenX = getBosphorusCenterX(36) + 9.5;
    const maidenZ = 36;
    if (Math.hypot(x - maidenX, z - maidenZ) < 3.6) {
      return 1.4;
    }

    // Distant Princes' Islands (Adalar) silhouettes in far SE Marmara
    if (Math.hypot(x - 125, z - 165) < 16 || Math.hypot(x - 95, z - 155) < 11) {
      const d = Math.min(Math.hypot(x - 125, z - 165) / 16, Math.hypot(x - 95, z - 155) / 11);
      return 1.2 + (1 - d * d) * 11;
    }

    if (distBosphorus < bosphorusHalfW || inHalic || isMarmara) {
      return -4.2;
    }

    // Smooth coastal shoreline transition
    const dCoastBosph = distBosphorus - bosphorusHalfW;
    const dCoastHalic = (x < halicMouthX + 6 && x > -155) ? Math.max(0, distHalic - halicHalfW) : 999;
    const dCoastSouth = x < bosphorusX ? Math.max(0, europeSouthShoreZ - z) : Math.max(0, asiaSouthShoreZ - z);
    const dWater = Math.min(dCoastBosph, dCoastHalic, dCoastSouth);

    let bank = Math.min(1, Math.max(0, dWater / 12.0));
    bank = bank * bank * (3 - 2 * bank);

    // Authentic Istanbul Hills:
    // 1. First Hill (Sarayburnu / Topkapı / Ayasofya)
    const hill1 = Math.max(0, 1 - Math.hypot(x + 24, z - 34) / 42);
    // 2. Third Hill (Süleymaniye / Beyazıt)
    const hill3 = Math.max(0, 1 - Math.hypot(x + 68, z - 24) / 40);
    // 3. Fourth/Fifth Hill (Fatih / Edirnekapı)
    const hill4 = Math.max(0, 1 - Math.hypot(x + 112, z - 18) / 48);
    // 4. Galata / Beyoğlu / Taksim Ridge (north of Golden Horn)
    const galataRidge = Math.max(0, 1 - Math.hypot(x + 28, z + 42) / 52);
    // 5. Levent / Maslak Highland (farther north)
    const leventHigh = Math.max(0, 1 - Math.hypot(x + 36, z + 128) / 68);
    // 6. Büyük Çamlıca Tepesi (iconic tall ridge behind Üsküdar on Asian side)
    const camlica = Math.max(0, 1 - Math.hypot(x - 108, z - 12) / 76);
    // 7. Beykoz / Anatolian Bosphorus Hills (NE)
    const beykoz = Math.max(0, 1 - Math.hypot(x - 95, z + 110) / 80);

    const hills =
      hill1 * hill1 * 12.5 +
      hill3 * hill3 * 14.0 +
      hill4 * hill4 * 13.0 +
      galataRidge * galataRidge * 15.5 +
      leventHigh * leventHigh * 17.5 +
      camlica * camlica * 28.0 +
      beykoz * beykoz * 22.0 +
      Math.sin(x * 0.025) * Math.cos(z * 0.025) * 2.4 +
      Math.sin(x * 0.06 + z * 0.05) * 0.8;

    const base = 2.0 + Math.max(0, hills);
    return -4.2 + (base + 4.2) * bank;
  }

  // Real-life Inland Plateau / Steppe (e.g. Gaziantep, Konya, Göbeklitepe, Ankara, Hattuşa) — ZERO sea/river!
  if (terrainCfg.preset === 'inland-plateau' || terrainCfg.hasWater === false || (terrainCfg.riverWidth !== undefined && terrainCfg.riverWidth <= 0 && terrainCfg.preset !== 'coastal-bay')) {
    const hillX = terrainCfg.citadelHill?.x ?? -48;
    const hillZ = terrainCfg.citadelHill?.z ?? -16;
    const hillDist = Math.hypot(x - hillX, z - hillZ);
    const citadelHill = Math.max(0, 1 - hillDist / 46);
    const hillHeight = citadelHill * citadelHill * 14.5;

    // Secondary rolling Anatolian/Mesopotamian hills
    const hill2 = Math.max(0, 1 - Math.hypot(x - 74, z + 52) / 56);
    const hill3 = Math.max(0, 1 - Math.hypot(x + 88, z - 68) / 62);
    const rimDist = Math.hypot(x, z);
    const outerRim = Math.max(0, (rimDist - 120) / 70);
    const undulations =
      Math.sin(x * 0.022 + 0.4) * Math.cos(z * 0.022 - 0.5) * 3.4 +
      Math.cos(x * 0.055 - z * 0.048) * 1.15 +
      hill2 * hill2 * 9.5 +
      hill3 * hill3 * 8.0 +
      outerRim * outerRim * 16.0;

    return 2.6 + hillHeight + Math.max(-0.4, undulations);
  }

  // Real-life Mountain Escarpment overlooking dry plains (e.g. Mardin, Nemrut, Safranbolu) — ZERO sea/river!
  if (terrainCfg.preset === 'mountain-escarpment') {
    const hillX = terrainCfg.citadelHill?.x ?? -56;
    const hillZ = terrainCfg.citadelHill?.z ?? -16;
    const hillDist = Math.hypot(x - hillX, z - hillZ);
    const citadelPeak = Math.max(0, 1 - hillDist / 52);

    // Steep rocky ridge along the north/northwest (z < 15), descending to vast golden plains to the south (z > 40)
    const ridgeCurveZ = 16 + Math.sin(x * 0.018) * 16 + Math.cos(x * 0.032) * 6;
    const slopeT = Math.max(0, Math.min(1, (ridgeCurveZ - z) / 85));
    const smoothSlope = slopeT * slopeT * (3 - 2 * slopeT);
    const escarpment = smoothSlope * 21.0;

    const plainRipple =
      Math.sin(x * 0.024 + z * 0.02) * 1.6 +
      Math.cos(x * 0.06 - z * 0.05) * 0.7;

    return 2.4 + escarpment + citadelPeak * citadelPeak * 11.5 + Math.max(-0.3, plainRipple);
  }

  // Real-life Coastal Bay / Harbor (e.g. Trabzon, Antalya, İzmir, Efes, Atina, Çanakkale) — Open sea on ONE side!
  if (terrainCfg.preset === 'coastal-bay') {
    const coastOffset = terrainCfg.coastOffset ?? 78;
    const coastZ = coastOffset + Math.sin(x * 0.016) * 20 + Math.cos(x * 0.034 + 0.8) * 7;
    const dToSea = coastZ - z; // positive = inland, negative = open sea
    if (dToSea < 0) {
      return -4.0;
    }
    let bank = Math.min(1, dToSea / 16.0);
    bank = bank * bank * (3 - 2 * bank);

    const hillX = terrainCfg.citadelHill?.x ?? -48;
    const hillZ = terrainCfg.citadelHill?.z ?? -24;
    const hillDist = Math.hypot(x - hillX, z - hillZ);
    const citadelHill = Math.max(0, 1 - hillDist / 44);
    const inlandRise = Math.max(0, (coastZ - z - 25) / 140);
    const ridge =
      Math.sin(x * 0.028 + 0.5) * Math.cos(z * 0.026 - 0.3) * 4.0 +
      Math.cos(x * 0.07 - z * 0.06) * 1.2 +
      inlandRise * inlandRise * 22.0;

    const base = 2.0 + citadelHill * citadelHill * 14.0 + Math.max(-0.6, ridge);
    return -4.0 + (base + 4.0) * bank;
  }

  // True River-Valley Geography (e.g. Edirne/Meriç, Amasya, Nile/Cairo)
  const riverAmp = terrainCfg.riverAmplitude ?? 14;
  const riverFreq = terrainCfg.riverFrequency ?? 0.032;
  const riverWidth = terrainCfg.riverWidth ?? 13.5;
  const riverCenterX = Math.sin(z * riverFreq) * riverAmp;
  const distToRiver = Math.abs(x - riverCenterX);

  if (distToRiver < riverWidth * 0.65) {
    return -3.2;
  }

  let bankFactor = Math.min(1, Math.max(0, (distToRiver - riverWidth * 0.65) / 9));
  bankFactor = bankFactor * bankFactor * (3 - 2 * bankFactor);

  const hillX = terrainCfg.citadelHill?.x ?? -24;
  const hillZ = terrainCfg.citadelHill?.z ?? -12;
  const hillDist = Math.hypot(x - hillX, z - hillZ);
  const citadelHill = Math.max(0, 1 - hillDist / 34);
  const hillHeight = citadelHill * citadelHill * 14.5;

  const rimDist = Math.hypot(x, z);
  const outerRim = Math.max(0, (rimDist - 58) / 42);
  const ridge =
    Math.sin(x * 0.045 + 0.6) * Math.cos(z * 0.045 - 0.4) * 4.2 +
    Math.cos(x * 0.09 - z * 0.07) * 1.4 +
    outerRim * outerRim * 15;

  const base = 1.6 + hillHeight + Math.max(-1.2, ridge);
  return -3.2 + (base + 3.2) * bankFactor;
}

export function getTerrainHeight(x, z, terrainCfg = {}) {
  let h = getRawTerrainHeight(x, z, terrainCfg);
  const plateaus = terrainCfg?._plateaus;
  if (Array.isArray(plateaus) && plateaus.length > 0) {
    for (const p of plateaus) {
      const dist = Math.hypot(x - p.x, z - p.z);
      if (dist >= p.rOuter) continue;
      if (dist <= p.rInner) {
        h = p.y;
      } else {
        const t = (dist - p.rInner) / (p.rOuter - p.rInner);
        const s = t * t * (3 - 2 * t);
        h = p.y + (h - p.y) * s;
      }
    }
  }
  return h;
}

const LAND_SNAP_TYPES = new Set([
  'ancient-citadel',
  'dome-monument',
  'amphitheater',
  'lighthouse',
  'train-station',
  'minaret-spire',
  'galata-tower',
  'sandstone-cluster',
  'grid-quarter',
  'modern-district',
  'fairy-chimneys',
  'pyramid',
  'megalith-ring',
  'classical-temple',
  'obelisk-monument',
  'clock-tower',
]);

const PLATEAU_SPECS = {
  'ancient-citadel': { rInner: 10.5, rOuter: 20.0 },
  'dome-monument': { rInner: 11.5, rOuter: 21.0 },
  'amphitheater': { rInner: 11.5, rOuter: 21.0 },
  'train-station': { rInner: 10.0, rOuter: 18.5 },
  'lighthouse': { rInner: 5.5, rOuter: 12.0 },
  'galata-tower': { rInner: 6.0, rOuter: 12.5 },
  'pyramid': { rInner: 14.0, rOuter: 24.0 },
  'megalith-ring': { rInner: 11.0, rOuter: 19.5 },
  'classical-temple': { rInner: 11.0, rOuter: 19.5 },
  'obelisk-monument': { rInner: 6.5, rOuter: 13.5 },
  'clock-tower': { rInner: 5.5, rOuter: 12.0 },
};

function isDryLandSpot(x, z, terrainCfg, checkRadius = 5.0) {
  const c = getRawTerrainHeight(x, z, terrainCfg);
  if (c < 1.9) return false;
  for (const [dx, dz] of [[checkRadius, 0], [-checkRadius, 0], [0, checkRadius], [0, -checkRadius]]) {
    if (getRawTerrainHeight(x + dx, z + dz, terrainCfg) < 1.35) return false;
  }
  return true;
}

/**
 * Automatically snaps any land structure that landed in water/steep bank onto
 * nearest safe dry land, and registers flat monument plateaus into terrainCfg._plateaus
 * BEFORE terrain mesh & architecture are built so zero structures float!
 */
export function prepareTerrainAndSnapStructures(episode) {
  const terrainCfg = episode.terrain || (episode.terrain = {});
  const plateaus = [];

  for (const item of episode.structures ?? []) {
    if (!LAND_SNAP_TYPES.has(item.type)) continue;
    const oldX = item.x;
    const oldZ = item.z;
    const checkR = PLATEAU_SPECS[item.type] ? 6.5 : 4.0;

    if (!isDryLandSpot(oldX, oldZ, terrainCfg, checkR)) {
      let best = null;
      outer: for (let r = 4; r <= 56; r += 4) {
        const steps = Math.max(8, Math.round((Math.PI * 2 * r) / 5));
        for (let k = 0; k < steps; k++) {
          const ang = (k / steps) * Math.PI * 2;
          const cx = oldX + Math.cos(ang) * r;
          const cz = oldZ + Math.sin(ang) * r;
          if (isDryLandSpot(cx, cz, terrainCfg, checkR)) {
            best = { x: Math.round(cx), z: Math.round(cz) };
            break outer;
          }
        }
      }
      if (best) {
        item.x = best.x;
        item.z = best.z;
        for (const lbl of episode.labels ?? []) {
          if (Math.hypot(lbl.x - oldX, lbl.z - oldZ) < 6) {
            lbl.x = best.x;
            lbl.z = best.z;
          }
        }
      }
    }

    const pSpec = PLATEAU_SPECS[item.type];
    if (pSpec) {
      const s = item.scale ?? 1;
      const py = Math.max(2.2, getRawTerrainHeight(item.x, item.z, terrainCfg));
      plateaus.push({
        x: item.x,
        z: item.z,
        y: py,
        rInner: pSpec.rInner * s,
        rOuter: pSpec.rOuter * s,
      });
    }
  }

  terrainCfg._plateaus = plateaus;
  return terrainCfg;
}

function createTerrainGrainTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#EAEAEA';
  ctx.fillRect(0, 0, 256, 256);

  let s = 918273;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 4800; i++) {
    const x = rnd() * 256;
    const y = rnd() * 256;
    const r = 0.8 + rnd() * 2.6;
    const v = Math.floor(218 + (rnd() - 0.5) * 44);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, r, r);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  return tex;
}

export function buildTerrainAndWater(scene, terrainCfg = {}) {
  const size = terrainCfg.size ?? 640;
  const segments = Math.max(180, terrainCfg.segments ?? 180);
  const geom = new THREE.PlaneGeometry(size, size, segments, segments);
  geom.rotateX(-Math.PI / 2);

  const pos = geom.attributes.position;
  const colors = [];
  const biome = terrainCfg.biome || 'mediterranean';
  const hasWater = terrainHasWater(terrainCfg);

  const palettes = {
    'steppe-arid': {
      bed: '#7A684C',
      foam: '#C9B896',
      sand: '#D9C59E',
      meadow: '#C2A97A',
      olive: '#9C8D5E',
      hill: '#AE9972',
      rock: '#B8A98E',
      peak: '#CFC4AE',
    },
    'blacksea-lush': {
      bed: '#163847',
      foam: '#C4DAD6',
      sand: '#C6B99B',
      meadow: '#4D703E',
      olive: '#3C5E31',
      hill: '#5C744A',
      rock: '#888E84',
      peak: '#A5ABA2',
    },
    mediterranean: {
      bed: '#1B4354',
      foam: '#C8DFDC',
      sand: '#D5C6A5',
      meadow: '#6E884F',
      olive: '#5A7342',
      hill: '#848462',
      rock: '#9C9584',
      peak: '#B2ACA0',
    },
  };
  const pal = palettes[biome] || palettes.mediterranean;
  const cBed = new THREE.Color(pal.bed);
  const cFoam = new THREE.Color(pal.foam);
  const cSand = new THREE.Color(pal.sand);
  const cMeadow = new THREE.Color(pal.meadow);
  const cOlive = new THREE.Color(pal.olive);
  const cHill = new THREE.Color(pal.hill);
  const cRock = new THREE.Color(pal.rock);
  const cPeak = new THREE.Color(pal.peak);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = getTerrainHeight(x, z, terrainCfg);
    pos.setY(i, h);

    if (h < -0.75) {
      tmp.copy(cBed);
    } else if (h < 0.15) {
      tmp.copy(cBed).lerp(cFoam, (h + 0.75) / 0.9);
    } else if (h < 1.15) {
      tmp.copy(cFoam).lerp(cSand, (h - 0.15) / 1.0);
    } else if (h < 3.6) {
      tmp.copy(cSand).lerp(cMeadow, (h - 1.15) / 2.45);
    } else if (h < 8.5) {
      tmp.copy(cMeadow).lerp(cOlive, (h - 3.6) / 4.9);
    } else if (h < 15.5) {
      tmp.copy(cOlive).lerp(cHill, (h - 8.5) / 7.0);
    } else if (h < 22.0) {
      tmp.copy(cHill).lerp(cRock, (h - 15.5) / 6.5);
    } else {
      tmp.copy(cRock).lerp(cPeak, Math.min(1, (h - 22.0) / 12.0));
    }
    const organic =
      Math.sin(x * 0.09 + z * 0.07) * 0.024 +
      Math.cos(x * 0.21 - z * 0.18) * 0.015;
    tmp.offsetHSL(0, 0, organic);
    colors.push(tmp.r, tmp.g, tmp.b);
  }

  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.computeVertexNormals();

  const grainTex = createTerrainGrainTexture();
  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: grainTex,
    bumpMap: grainTex,
    bumpScale: 0.28,
    flatShading: false,
    roughness: 0.88,
    metalness: 0.03,
  });

  const terrainMesh = new THREE.Mesh(geom, terrainMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // Smooth Specular Mediterranean / Bosphorus Water Plane
  const waterGeom = new THREE.PlaneGeometry(size * 0.995, size * 0.995, 96, 96);
  waterGeom.rotateX(-Math.PI / 2);
  const wPos = waterGeom.attributes.position;
  for (let i = 0; i < wPos.count; i++) {
    const wx = wPos.getX(i);
    const wz = wPos.getZ(i);
    wPos.setY(i, Math.sin(wx * 0.11 + wz * 0.08) * 0.09 + Math.cos(wx * 0.06 - wz * 0.13) * 0.06);
  }
  waterGeom.computeVertexNormals();

  const waterMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1B4E64'),
    roughness: 0.15,
    metalness: 0.34,
    flatShading: false,
    transparent: true,
    opacity: 0.94,
  });
  const waterMesh = new THREE.Mesh(waterGeom, waterMat);
  waterMesh.position.y = -0.35;
  waterMesh.receiveShadow = true;
  waterMesh.visible = hasWater;
  scene.add(waterMesh);

  return { terrainMesh, waterMesh, hasWater };
}

function makeMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    flatShading: opts.flatShading ?? true,
    roughness: opts.roughness ?? 0.84,
    metalness: opts.metalness ?? 0.06,
    emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: opts.emissiveIntensity ?? 0,
  });
}

function addWindowStrip(group, w, h, d, y, nightLightMaterials, warmColor = '#FFD479') {
  const winMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#273340'),
    emissive: new THREE.Color(warmColor),
    emissiveIntensity: 0,
    roughness: 0.22,
    metalness: 0.45,
  });
  nightLightMaterials.push(winMat);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), winMat);
  strip.position.y = y;
  group.add(strip);
}

function addCypressTree(group, x, y, z, scale = 1) {
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11 * scale, 0.16 * scale, 0.9 * scale, 5),
    makeMat('#5A402A')
  );
  trunk.position.set(x, y + 0.45 * scale, z);
  group.add(trunk);

  const crown = new THREE.Mesh(
    new THREE.ConeGeometry(0.55 * scale, 3.2 * scale, 6),
    makeMat('#3D5436')
  );
  crown.position.set(x, y + 2.3 * scale, z);
  crown.castShadow = true;
  group.add(crown);
}

function addDetailedHouse(parent, { w, h, d, facadeColor, roofColor, nightLightMaterials, rand, style = 'historic' }) {
  const house = new THREE.Group();

  // Deep dressed-stone retaining foundation skirt so hillside houses NEVER float
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.18, 4.8, d + 0.18), makeMat('#7E7262'));
  plinth.position.y = -2.3;
  plinth.receiveShadow = true;
  house.add(plinth);

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), makeMat(facadeColor));
  body.position.y = h * 0.5;
  body.castShadow = true;
  body.receiveShadow = true;
  house.add(body);

  if (style === 'historic') {
    const roofH = 0.85 + rand() * 0.55;
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(Math.hypot(w, d) * 0.54, roofH, 4),
      makeMat(roofColor)
    );
    roof.rotation.y = Math.PI / 4;
    roof.position.y = h + roofH * 0.5;
    roof.castShadow = true;
    house.add(roof);

    if (rand() > 0.6) {
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.8, 0.32), makeMat('#A48D72'));
      chimney.position.set(w * 0.22, h + roofH * 0.65, d * 0.18);
      house.add(chimney);
    }
  } else {
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(w + 0.24, 0.28, d + 0.24), makeMat('#DCD5C7'));
    cornice.position.y = h + 0.14;
    house.add(cornice);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.55, d * 0.88), makeMat(roofColor));
    roof.position.y = h + 0.52;
    roof.castShadow = true;
    house.add(roof);
  }

  if (rand() > 0.3) {
    addWindowStrip(house, w + 0.06, 0.32, d + 0.06, h * 0.68, nightLightMaterials, '#FFD282');
    if (h > 2.8) {
      addWindowStrip(house, w + 0.06, 0.32, d + 0.06, h * 0.36, nightLightMaterials, '#FFC86E');
    }
  }

  parent.add(house);
  return house;
}

/**
 * Spatial occupancy check: guarantees NO building overlaps any monument or previously placed house!
 */
function isSpotClear(wx, wz, radius, occupiedZones) {
  for (const z of occupiedZones) {
    const minDist = radius + z.r;
    const dx = wx - z.x;
    const dz = wz - z.z;
    if (dx * dx + dz * dz < minDist * minDist) {
      return false;
    }
  }
  return true;
}

function getMonumentClearance(item) {
  const s = item.scale ?? 1;
  switch (item.type) {
    case 'ancient-citadel': return 13.5 * s;
    case 'dome-monument': return 14.5 * s;
    case 'train-station': return 12.0 * s;
    case 'galata-tower': return 7.0 * s;
    case 'maiden-tower': return 5.5 * s;
    case 'amphitheater': return 13.5 * s;
    case 'aqueduct': return 10.0 * s;
    case 'lighthouse': return 6.5 * s;
    case 'minaret-spire': return 2.8 * s;
    case 'fairy-chimneys': return 14.0 * s;
    case 'pyramid': return 16.5 * s;
    case 'megalith-ring': return 13.0 * s;
    case 'classical-temple': return 13.0 * s;
    case 'obelisk-monument': return 7.5 * s;
    case 'clock-tower': return 6.5 * s;
    default: return 0;
  }
}

function createArchetypeMesh(item, terrainCfg, nightLightMaterials, rand, occupiedZones) {
  const group = new THREE.Group();
  const baseY = item.yOffset !== undefined
    ? item.yOffset
    : getTerrainHeight(item.x, item.z, terrainCfg);

  const scale = item.scale ?? 1;
  const type = item.type;

  if (type === 'ancient-citadel') {
    const wallMat = makeMat(item.color ?? '#D2BC9B');
    const darkStone = makeMat('#9B8568');
    const roofMat = makeMat('#9A5B44');
    const domeMat = makeMat('#506572', { roughness: 0.45, metalness: 0.2 });

    const terrace = new THREE.Mesh(new THREE.BoxGeometry(15.5, 4.2, 13.5), darkStone);
    terrace.position.y = 0.2;
    terrace.receiveShadow = true;
    terrace.castShadow = true;
    group.add(terrace);

    const keep = new THREE.Mesh(new THREE.BoxGeometry(11.5, 5.2, 9.5), wallMat);
    keep.position.y = 4.6;
    keep.castShadow = true;
    keep.receiveShadow = true;
    group.add(keep);

    const pavilion = new THREE.Mesh(new THREE.BoxGeometry(6.2, 3.4, 5.8), makeMat('#E5D8C3'));
    pavilion.position.set(-0.5, 8.2, 0);
    pavilion.castShadow = true;
    group.add(pavilion);

    const pavDome = new THREE.Mesh(
      new THREE.SphereGeometry(2.3, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
      domeMat
    );
    pavDome.position.set(-0.5, 9.8, 0);
    group.add(pavDome);

    const towerCoords = [[-5.8, -4.8], [5.8, -4.8], [-5.8, 4.8], [5.8, 4.8]];
    for (let i = 0; i < towerCoords.length; i++) {
      const [tx, tz] = towerCoords[i];
      const th = i === 0 ? 12.2 : 8.4;
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.55, th, 8), wallMat);
      tower.position.set(tx, th * 0.5 + 1.5, tz);
      tower.castShadow = true;
      group.add(tower);

      const cap = new THREE.Mesh(new THREE.ConeGeometry(1.65, i === 0 ? 3.4 : 2.1, 8), i === 0 ? domeMat : roofMat);
      cap.position.set(tx, th + 2.5, tz);
      cap.castShadow = true;
      group.add(cap);
    }

    addCypressTree(group, -4.2, 2.2, 5.8, 1.1);
    addCypressTree(group, 4.4, 2.2, 5.6, 1.0);
    addCypressTree(group, 6.6, 2.2, -1.2, 1.15);
    addWindowStrip(group, 11.65, 0.65, 9.65, 5.4, nightLightMaterials, '#FFC978');
  } else if (type === 'dome-monument') {
    const stoneMat = makeMat(item.color ?? '#E4D8C4');
    const accentStone = makeMat('#CBBBA2');
    const domeMat = makeMat(item.domeColor ?? '#4A667A', { roughness: 0.44, metalness: 0.25 });
    const goldMat = makeMat('#D4A843', { roughness: 0.3, metalness: 0.72 });

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(15.5, 3.2, 18.5), accentStone);
    plinth.position.y = -0.2;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    group.add(plinth);

    const hall = new THREE.Mesh(new THREE.BoxGeometry(12.2, 6.2, 12.2), stoneMat);
    hall.position.set(0, 4.3, -1.5);
    hall.castShadow = true;
    hall.receiveShadow = true;
    group.add(hall);

    for (const bx of [-6.4, 6.4]) {
      for (const bz of [-5.2, 2.2]) {
        const buttress = new THREE.Mesh(new THREE.BoxGeometry(1.6, 5.4, 2.0), accentStone);
        buttress.position.set(bx, 3.8, bz);
        buttress.castShadow = true;
        group.add(buttress);
      }
    }

    const semiOffsets = [[0, -6.2], [0, 3.2], [-4.8, -1.5], [4.8, -1.5]];
    for (const [sx, sz] of semiOffsets) {
      const semi = new THREE.Mesh(
        new THREE.SphereGeometry(2.8, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
        domeMat
      );
      semi.position.set(sx, 7.2, sz);
      semi.castShadow = true;
      group.add(semi);
    }

    const drum = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.9, 2.3, 16), stoneMat);
    drum.position.set(0, 8.3, -1.5);
    drum.castShadow = true;
    group.add(drum);

    const drumWin = new THREE.Mesh(
      new THREE.CylinderGeometry(4.75, 4.75, 0.75, 16),
      makeMat('#273340', { emissive: '#FFE09E', emissiveIntensity: 0 })
    );
    nightLightMaterials.push(drumWin.material);
    drumWin.position.set(0, 8.35, -1.5);
    group.add(drumWin);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(4.65, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.54),
      domeMat
    );
    dome.position.set(0, 9.2, -1.5);
    dome.castShadow = true;
    group.add(dome);

    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.32, 2.2, 6), goldMat);
    finial.position.set(0, 14.7, -1.5);
    group.add(finial);

    const courtL = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.4, 6.2), stoneMat);
    courtL.position.set(-5.6, 2.4, 6.8);
    group.add(courtL);
    const courtR = courtL.clone();
    courtR.position.x = 5.6;
    group.add(courtR);
    const courtF = new THREE.Mesh(new THREE.BoxGeometry(12.4, 2.4, 1.2), stoneMat);
    courtF.position.set(0, 2.4, 9.4);
    group.add(courtF);

    const sadirvan = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.2, 1.4, 8), domeMat);
    sadirvan.position.set(0, 1.9, 6.8);
    group.add(sadirvan);

    const minarets = item.minarets ?? 4;
    const mOffsets = [[-6.8, -7.8], [6.8, -7.8], [-6.8, 4.8], [6.8, 4.8]];
    for (let i = 0; i < Math.min(minarets, 4); i++) {
      const [mx, mz] = mOffsets[i];
      const mH = i < 2 ? 16.5 : 14.5;
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.45, 3.6, 1.45), accentStone);
      base.position.set(mx, 2.8, mz);
      group.add(base);

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, mH, 10), stoneMat);
      shaft.position.set(mx, mH * 0.5 + 3.2, mz);
      shaft.castShadow = true;
      group.add(shaft);

      for (const bFrac of [0.58, 0.84]) {
        const balc = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.58, 0.55, 10), accentStone);
        balc.position.set(mx, 3.2 + mH * bFrac, mz);
        group.add(balc);
      }

      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.5, 3.6, 10), domeMat);
      spire.position.set(mx, mH + 5.0, mz);
      group.add(spire);
    }

    addWindowStrip(group, 12.35, 0.75, 12.35, 4.4, nightLightMaterials, '#FFE0A3');
  } else if (type === 'sandstone-cluster') {
    const count = item.count ?? 42;
    const radius = item.radius ?? 28;
    const wallColors = ['#DFCBB0', '#CDB595', '#E8DAC4', '#C4A986', '#D5C3AA'];
    const roofColors = ['#B84A39', '#9E543E', '#8E6B4B', '#7C5840', '#A96145'];
    const localPlaced = [];

    for (let i = 0; i < count; i++) {
      const ring = Math.sqrt((i + 0.5) / count);
      const angle = i * 2.39996 + rand() * 0.25;
      const dist = ring * radius;
      const hx = Math.cos(angle) * dist;
      const hz = Math.sin(angle) * dist;
      const wx = item.x + hx;
      const wz = item.z + hz;
      const worldH = getTerrainHeight(wx, wz, terrainCfg);
      if (worldH < 1.1) continue;

      const w = 2.4 + rand() * 1.8;
      const h = 2.0 + rand() * 2.6;
      const d = 2.4 + rand() * 1.8;
      const footR = Math.hypot(w, d) * 0.58;

      if (!isSpotClear(wx, wz, footR, occupiedZones) || !isSpotClear(wx, wz, footR, localPlaced)) {
        continue;
      }
      localPlaced.push({ x: wx, z: wz, r: footR });

      const localY = worldH - baseY;
      const house = addDetailedHouse(group, {
        w,
        h,
        d,
        facadeColor: wallColors[Math.floor(rand() * wallColors.length)],
        roofColor: roofColors[Math.floor(rand() * roofColors.length)],
        nightLightMaterials,
        rand,
        style: 'historic',
      });
      house.position.set(hx, localY, hz);
      house.rotation.y = (Math.floor(rand() * 4) * Math.PI) / 2 + (rand() - 0.5) * 0.22;

      if (rand() > 0.82) {
        addCypressTree(group, hx + w * 0.65, localY, hz + d * 0.45, 0.9);
      }
    }
  } else if (type === 'city-walls') {
    const r = item.radius ?? 44;
    const segs = item.segments ?? 24;
    const wallMat = makeMat(item.color ?? '#C2AB8B');
    const towerMat = makeMat('#AD9575');
    const capMat = makeMat('#8E5A42');
    const rubbleMat = makeMat('#8F7D66');

    // Compute real 3D wall breach direction facing siegeOrigin when breachAtNode is set
    const hasBreach = typeof item.breachAtNode === 'number';
    const siegeOrg = terrainCfg.siegeOrigin;
    const breachAng = hasBreach
      ? Math.atan2((siegeOrg?.z ?? (item.z + 12)) - item.z, (siegeOrg?.x ?? (item.x - 44)) - item.x)
      : null;
    const breachParts = [];
    const rubbleMeshes = [];

    for (let i = 0; i < segs; i++) {
      const a1 = (i / segs) * Math.PI * 2;
      const a2 = ((i + 1) / segs) * Math.PI * 2;
      const aMid = (a1 + a2) * 0.5;
      const x1 = Math.cos(a1) * r;
      const z1 = Math.sin(a1) * r;
      const x2 = Math.cos(a2) * r;
      const z2 = Math.sin(a2) * r;
      const mx = (x1 + x2) * 0.5;
      const mz = (z1 + z2) * 0.5;
      const segLen = Math.hypot(x2 - x1, z2 - z1);
      const h1 = getTerrainHeight(item.x + x1, item.z + z1, terrainCfg);
      const h2 = getTerrainHeight(item.x + x2, item.z + z2, terrainCfg);
      const hm = getTerrainHeight(item.x + mx, item.z + mz, terrainCfg);
      if (h1 < 0.9 || h2 < 0.9 || hm < 0.9) continue;
      if (!isSpotClear(item.x + mx, item.z + mz, 3.0, occupiedZones)) continue;

      let isBreachSeg = false;
      if (hasBreach && breachAng !== null) {
        let diff = Math.abs(Math.atan2(Math.sin(aMid - breachAng), Math.cos(aMid - breachAng)));
        if (diff < 0.44) isBreachSeg = true;
      }

      const localY = hm - baseY;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(segLen + 0.6, 6.4, 1.65), wallMat);
      wall.position.set(mx, localY + 0.4, mz);
      wall.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
      wall.castShadow = true;
      wall.receiveShadow = true;
      group.add(wall);

      const ty = h1 - baseY;
      const bastion = new THREE.Mesh(new THREE.BoxGeometry(2.7, 9.0, 2.7), towerMat);
      bastion.position.set(x1, ty + 1.3, z1);
      bastion.rotation.y = a1;
      bastion.castShadow = true;
      group.add(bastion);

      const roof = new THREE.Mesh(new THREE.ConeGeometry(1.95, 1.45, 4), capMat);
      roof.position.set(x1, ty + 6.4, z1);
      roof.rotation.y = a1 + Math.PI / 4;
      group.add(roof);

      if (isBreachSeg) {
        breachParts.push({ mesh: wall, baseY: localY + 0.4 });
        breachParts.push({ mesh: bastion, baseY: ty + 1.3 });
        breachParts.push({ mesh: roof, baseY: ty + 6.4 });
        // Stone rubble pile revealed when the wall collapses!
        const rubble = new THREE.Group();
        for (let k = 0; k < 5; k++) {
          const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95 + (k % 3) * 0.45, 0), rubbleMat);
          rock.position.set((k - 2) * 1.3, 0.35 + (k % 2) * 0.35, ((k % 3) - 1) * 0.9);
          rock.scale.set(1.2, 0.55, 1.0);
          rock.castShadow = true;
          rubble.add(rock);
        }
        rubble.position.set(mx, localY - 0.1, mz);
        rubble.visible = false;
        group.add(rubble);
        rubbleMeshes.push(rubble);
      }
    }

    if (hasBreach && breachParts.length > 0) {
      group.userData.wallBreach = {
        breachAtNode: item.breachAtNode,
        parts: breachParts,
        rubbleMeshes,
      };
    }
  } else if (type === 'stone-bridge') {
    const length = item.length ?? 28;
    const stoneMat = makeMat(item.color ?? '#C8B89E');
    const roadMat = makeMat('#6E6A63');
    const deck = new THREE.Mesh(new THREE.BoxGeometry(length, 1.1, 4.4), stoneMat);
    deck.position.y = 4.2;
    deck.castShadow = true;
    deck.receiveShadow = true;
    group.add(deck);

    const road = new THREE.Mesh(new THREE.BoxGeometry(length - 0.4, 0.16, 3.4), roadMat);
    road.position.y = 4.8;
    group.add(road);

    for (const side of [-2.05, 2.05]) {
      const parapet = new THREE.Mesh(new THREE.BoxGeometry(length, 0.55, 0.28), stoneMat);
      parapet.position.set(0, 5.0, side);
      group.add(parapet);
    }

    for (const px of [-length * 0.42, -length * 0.24, length * 0.24, length * 0.42]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(1.7, 5.8, 4.8), stoneMat);
      pier.position.set(px, 1.5, 0);
      pier.castShadow = true;
      group.add(pier);
    }

    for (let i = -2; i <= 2; i++) {
      for (const side of [-1.95, 1.95]) {
        const lamp = new THREE.Mesh(
          new THREE.SphereGeometry(0.26, 6, 6),
          makeMat('#D4A843', { emissive: '#FFD27D', emissiveIntensity: 0 })
        );
        nightLightMaterials.push(lamp.material);
        lamp.position.set(i * (length / 5), 5.5, side);
        group.add(lamp);
      }
    }
  } else if (type === 'grid-quarter') {
    const rows = item.rows ?? 5;
    const cols = item.cols ?? 6;
    const spacing = item.spacing ?? 7.4;
    const facades = ['#F0ECE1', '#E6DFCE', '#DDD5C4', '#D9CFC0', '#ECE5D7'];
    const roofs = ['#B84A39', '#4A667A', '#6F8A7A', '#52555A', '#9E4C3C'];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const bx = (c - (cols - 1) * 0.5) * spacing;
        const bz = (r - (rows - 1) * 0.5) * spacing;
        const wx = item.x + bx;
        const wz = item.z + bz;
        const worldH = getTerrainHeight(wx, wz, terrainCfg);
        if (worldH < 1.1) continue;
        if (!isSpotClear(wx, wz, spacing * 0.48, occupiedZones)) continue;

        const localY = worldH - baseY;
        const pad = new THREE.Mesh(new THREE.BoxGeometry(spacing * 0.88, 3.8, spacing * 0.88), makeMat('#76726A'));
        pad.position.set(bx, localY - 1.75, bz);
        pad.receiveShadow = true;
        group.add(pad);

        const w = 3.8 + rand() * 1.1;
        const d = 3.6 + rand() * 1.1;
        const h = 3.6 + rand() * 3.8;
        const bldg = addDetailedHouse(group, {
          w,
          h,
          d,
          facadeColor: facades[Math.floor(rand() * facades.length)],
          roofColor: roofs[Math.floor(rand() * roofs.length)],
          nightLightMaterials,
          rand,
          style: 'european',
        });
        bldg.position.set(bx, localY + 0.18, bz);
      }
    }
  } else if (type === 'train-station') {
    const facadeMat = makeMat('#EFE6D5');
    const trimMat = makeMat('#C8B89C');
    const roofMat = makeMat('#4A667A', { roughness: 0.48, metalness: 0.22 });

    const quay = new THREE.Mesh(new THREE.BoxGeometry(16.5, 2.8, 10.2), trimMat);
    quay.position.y = 0.0;
    quay.receiveShadow = true;
    group.add(quay);

    const hall = new THREE.Mesh(new THREE.BoxGeometry(13.8, 5.6, 6.4), facadeMat);
    hall.position.y = 3.9;
    hall.castShadow = true;
    hall.receiveShadow = true;
    group.add(hall);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(14.2, 1.1, 6.8), roofMat);
    roof.position.y = 7.2;
    roof.castShadow = true;
    group.add(roof);

    for (const tx of [-6.2, 6.2]) {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.45, 9.2, 10), facadeMat);
      tower.position.set(tx, 5.6, 2.2);
      tower.castShadow = true;
      group.add(tower);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(1.55, 3.4, 10), roofMat);
      spire.position.set(tx, 11.8, 2.2);
      group.add(spire);
    }

    const pediment = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.8, 1.4), facadeMat);
    pediment.position.set(0, 7.9, 2.9);
    group.add(pediment);

    addWindowStrip(group, 13.95, 0.85, 6.55, 3.4, nightLightMaterials, '#FFE4A8');
    addWindowStrip(group, 13.95, 0.75, 6.55, 5.3, nightLightMaterials, '#FFD88A');
  } else if (type === 'modern-district') {
    const count = item.count ?? 26;
    const radius = item.radius ?? 34;
    const colors = ['#E6E2D8', '#4A667A', '#5E7A8A', '#52555A', '#738C96', '#CFD6DB'];
    const localPlaced = [];

    for (let i = 0; i < count; i++) {
      const ring = Math.sqrt((i + 0.5) / count);
      const a = i * 2.39996 + rand() * 0.22;
      const dist = ring * radius;
      const bx = Math.cos(a) * dist;
      const bz = Math.sin(a) * dist;
      const wx = item.x + bx;
      const wz = item.z + bz;
      const worldH = getTerrainHeight(wx, wz, terrainCfg);
      if (worldH < 1.1) continue;

      const centerBoost = (1 - ring * 0.65);
      const w = 3.6 + rand() * 2.6;
      const d = 3.6 + rand() * 2.6;
      const h = (10.0 + rand() * 18.0) * (0.65 + centerBoost * 0.7);
      const footR = Math.hypot(w, d) * 0.65;

      if (!isSpotClear(wx, wz, footR, occupiedZones) || !isSpotClear(wx, wz, footR, localPlaced)) {
        continue;
      }
      localPlaced.push({ x: wx, z: wz, r: footR });

      const localY = worldH - baseY;
      const tower = new THREE.Group();
      const mat = makeMat(colors[Math.floor(rand() * colors.length)], {
        roughness: 0.38,
        metalness: 0.35,
      });

      const podium = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, 2.8, d + 0.8), makeMat('#424852'));
      podium.position.y = 0.5;
      tower.add(podium);

      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      body.position.y = h * 0.5;
      body.castShadow = true;
      body.receiveShadow = true;
      tower.add(body);

      if (h > 17.5) {
        const crown = new THREE.Mesh(new THREE.BoxGeometry(w * 0.66, 3.8, d * 0.66), mat);
        crown.position.y = h + 1.9;
        crown.castShadow = true;
        tower.add(crown);

        const antenna = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.12, 4.5, 5),
          makeMat('#D4D8DE', { metalness: 0.8 })
        );
        antenna.position.y = h + 6.0;
        tower.add(antenna);

        const beacon = new THREE.Mesh(
          new THREE.SphereGeometry(0.28, 6, 6),
          makeMat('#E05246', { emissive: '#FF3B30', emissiveIntensity: 0 })
        );
        nightLightMaterials.push(beacon.material);
        beacon.position.y = h + 8.3;
        tower.add(beacon);
      }

      const floors = Math.max(3, Math.floor(h / 2.6));
      for (let f = 1; f < floors; f++) {
        addWindowStrip(
          tower,
          w + 0.08,
          0.48,
          d + 0.08,
          (f / floors) * h,
          nightLightMaterials,
          f % 3 === 0 ? '#AEE4FF' : '#FFE4A0'
        );
      }
      tower.position.set(bx, localY, bz);
      group.add(tower);
    }
  } else if (type === 'modern-bridge') {
    const length = item.length ?? 56;
    const deckY = 7.2;
    const towerX = length * 0.27;
    const towerH = 24.0;

    const steelMat = makeMat('#485059', { roughness: 0.4, metalness: 0.55 });
    const pylonMat = makeMat('#EAE7DF', { roughness: 0.45, metalness: 0.25 });
    const cableMat = makeMat('#CFD6DE', { roughness: 0.35, metalness: 0.6 });

    const deck = new THREE.Mesh(new THREE.BoxGeometry(length, 1.1, 5.8), steelMat);
    deck.position.y = deckY;
    deck.castShadow = true;
    group.add(deck);

    for (const px of [-towerX, towerX]) {
      for (const pz of [-2.8, 2.8]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(1.15, towerH, 1.15), pylonMat);
        leg.position.set(px, towerH * 0.5, pz);
        leg.castShadow = true;
        group.add(leg);
      }
      for (const cy of [deckY + 4.2, deckY + 10.2, towerH - 1.0]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.9, 6.2), pylonMat);
        beam.position.set(px, cy, 0);
        group.add(beam);
      }
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.36, 6, 6),
        makeMat('#E05246', { emissive: '#FF3B30', emissiveIntensity: 0 })
      );
      nightLightMaterials.push(beacon.material);
      beacon.position.set(px, towerH + 0.5, 0);
      group.add(beacon);
    }

    const cableGlowMat = makeMat('#D4A843', { emissive: '#FFCC66', emissiveIntensity: 0 });
    nightLightMaterials.push(cableGlowMat);
    const cableSegs = 26;
    for (const side of [-2.8, 2.8]) {
      for (let s = 0; s < cableSegs; s++) {
        const u1 = s / cableSegs;
        const u2 = (s + 1) / cableSegs;
        const x1 = -length * 0.5 + u1 * length;
        const x2 = -length * 0.5 + u2 * length;

        const cableY = (x) => {
          if (Math.abs(x) <= towerX) {
            const norm = x / towerX;
            return deckY + 2.2 + norm * norm * (towerH - deckY - 2.8);
          }
          const span = length * 0.5 - towerX;
          const tOut = (Math.abs(x) - towerX) / span;
          return towerH - 0.6 - tOut * (towerH - deckY - 1.0);
        };

        const y1 = cableY(x1);
        const y2 = cableY(x2);
        const segLen = Math.hypot(x2 - x1, y2 - y1);
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, segLen, 5), cableMat);
        seg.position.set((x1 + x2) * 0.5, (y1 + y2) * 0.5, side);
        seg.rotation.z = Math.atan2(y2 - y1, x2 - x1) - Math.PI / 2;
        group.add(seg);

        if (s > 0 && s % 2 === 0) {
          const hangH = Math.max(0.4, y1 - deckY);
          const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, hangH, 4), cableMat);
          hanger.position.set(x1, deckY + hangH * 0.5, side);
          group.add(hanger);

          const led = new THREE.Mesh(new THREE.SphereGeometry(0.24, 5, 5), cableGlowMat);
          led.position.set(x1, y1, side);
          group.add(led);
        }
      }
    }

    addWindowStrip(group, length * 0.96, 0.34, 6.0, deckY + 0.65, nightLightMaterials, '#FFCC66');
  } else if (type === 'galata-tower') {
    const stoneMat = makeMat(item.color ?? '#CEBEA6');
    const bandMat = makeMat('#A9967B');
    const roofMat = makeMat('#4A667A', { roughness: 0.44, metalness: 0.25 });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.75, 3.1, 2.6, 14), bandMat);
    base.position.y = 0.5;
    group.add(base);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.55, 14.5, 14), stoneMat);
    shaft.position.y = 7.4;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    group.add(shaft);

    const balcony = new THREE.Mesh(new THREE.CylinderGeometry(2.85, 2.4, 1.25, 14), bandMat);
    balcony.position.y = 13.8;
    group.add(balcony);

    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.65, 5.8, 14), roofMat);
    cone.position.y = 17.3;
    cone.castShadow = true;
    group.add(cone);

    const finial = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.16, 2.0, 6),
      makeMat('#D4A843', { metalness: 0.75 })
    );
    finial.position.y = 21.0;
    group.add(finial);

    addWindowStrip(group, 4.6, 0.8, 4.6, 12.4, nightLightMaterials, '#FFE099');
  } else if (type === 'maiden-tower') {
    const baseMat = makeMat('#8B8375');
    const wallMat = makeMat('#F0ECE1');
    const roofMat = makeMat('#B84A39');
    const islet = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.0, 1.4, 10), baseMat);
    islet.position.y = 0.6;
    group.add(islet);

    const keep = new THREE.Mesh(new THREE.BoxGeometry(3.1, 3.0, 3.1), wallMat);
    keep.position.y = 2.5;
    keep.castShadow = true;
    group.add(keep);

    const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.1, 5.0, 10), wallMat);
    turret.position.y = 5.8;
    turret.castShadow = true;
    group.add(turret);

    const spire = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.3, 10), roofMat);
    spire.position.y = 9.2;
    group.add(spire);

    addWindowStrip(group, 3.25, 0.5, 3.25, 2.9, nightLightMaterials, '#FFD882');
  } else if (type === 'minaret-spire') {
    const stoneMat = makeMat(item.color ?? '#ECE4D4');
    const roofMat = makeMat('#2F363D');
    const goldMat = makeMat('#D4A843');
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.7, 3.2, 1.7), stoneMat);
    plinth.position.y = 1.6;
    plinth.castShadow = true;
    group.add(plinth);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.72, 13.5, 10), stoneMat);
    shaft.position.y = 9.5;
    shaft.castShadow = true;
    group.add(shaft);
    for (const by of [11.2, 14.6]) {
      const balc = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.72, 0.55, 10), stoneMat);
      balc.position.y = by;
      group.add(balc);
    }
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.62, 3.8, 10), roofMat);
    cone.position.y = 18.0;
    cone.castShadow = true;
    group.add(cone);
    const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.1, 6), goldMat);
    finial.position.y = 20.2;
    group.add(finial);
  } else if (type === 'amphitheater') {
    const marbleMat = makeMat(item.color ?? '#E6DEC8');
    const stepMat = makeMat('#D2C7B0');
    const darkMat = makeMat('#8B806F');
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.4, 0.5, 16, 1, false, 0, Math.PI), darkMat);
    floor.position.y = 0.25;
    group.add(floor);
    for (let tier = 0; tier < 5; tier++) {
      const rOuter = 5.2 + tier * 1.45;
      const h = 1.05 + tier * 1.05;
      const ring = new THREE.Mesh(
        new THREE.CylinderGeometry(rOuter, rOuter + 0.35, h, 18, 1, false, 0, Math.PI),
        tier % 2 === 0 ? marbleMat : stepMat
      );
      ring.position.y = h * 0.5;
      ring.castShadow = true;
      ring.receiveShadow = true;
      group.add(ring);
    }
    // Scaenae frons (columned theater stage facade)
    const stageWall = new THREE.Mesh(new THREE.BoxGeometry(14.5, 4.2, 1.6), marbleMat);
    stageWall.position.set(0, 2.1, -0.8);
    stageWall.castShadow = true;
    group.add(stageWall);
    for (let cx = -5.6; cx <= 5.6; cx += 2.8) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 4.6, 8), stepMat);
      col.position.set(cx, 2.3, 0.2);
      group.add(col);
    }
    addWindowStrip(group, 11.2, 0.45, 1.75, 2.7, nightLightMaterials, '#FFB85C');
  } else if (type === 'aqueduct') {
    const len = item.length ?? 46;
    const stoneMat = makeMat(item.color ?? '#D9CEB8');
    const trimMat = makeMat('#BFA98B');
    const piers = Math.max(4, Math.floor(len / 7.5));
    const spacing = len / piers;
    const topChannel = new THREE.Mesh(new THREE.BoxGeometry(len, 1.8, 2.2), stoneMat);
    topChannel.position.y = 10.6;
    topChannel.castShadow = true;
    group.add(topChannel);
    const midBeam = new THREE.Mesh(new THREE.BoxGeometry(len, 1.1, 2.4), trimMat);
    midBeam.position.y = 5.6;
    group.add(midBeam);
    for (let i = 0; i <= piers; i++) {
      const px = -len * 0.5 + i * spacing;
      const rot = item.rotationY ?? 0;
      const wx = item.x + Math.cos(rot) * px * scale;
      const wz = item.z - Math.sin(rot) * px * scale;
      const pierGroundLocal = (getTerrainHeight(wx, wz, terrainCfg) - baseY) / scale;
      const topY = 10.2;
      const botY = Math.min(-4.5, pierGroundLocal - 5.5);
      const pierH = Math.max(6.0, topY - botY);
      const pier = new THREE.Mesh(new THREE.BoxGeometry(1.8, pierH, 2.5), stoneMat);
      pier.position.set(px, botY + pierH * 0.5, 0);
      pier.castShadow = true;
      pier.receiveShadow = true;
      group.add(pier);
    }
  } else if (type === 'lighthouse') {
    const baseMat = makeMat('#B8AD99');
    const towerMat = makeMat(item.color ?? '#F2EFE9');
    const capMat = makeMat('#B84A39');
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.4, 5.2), baseMat);
    plinth.position.y = 1.2;
    plinth.castShadow = true;
    group.add(plinth);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 2.15, 11.5, 10), towerMat);
    shaft.position.y = 8.0;
    shaft.castShadow = true;
    group.add(shaft);
    const beaconMat = new THREE.MeshStandardMaterial({
      color: '#FFF3B0',
      emissive: '#FFB940',
      emissiveIntensity: 1.8,
      flatShading: true,
    });
    nightLightMaterials.push(beaconMat);
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 2.0, 10), beaconMat);
    lantern.position.y = 14.6;
    group.add(lantern);
    const dome = new THREE.Mesh(new THREE.ConeGeometry(1.5, 2.4, 10), capMat);
    dome.position.y = 16.7;
    group.add(dome);
  } else if (type === 'fairy-chimneys') {
    const count = item.count ?? 16;
    const radius = item.radius ?? 26;
    const tuffColors = ['#E3C9A8', '#D7B996', '#CBB08E', '#E8D3B9'];
    const capMat = makeMat('#6E5A4B');
    const glowMat = new THREE.MeshStandardMaterial({
      color: '#3A2E25',
      emissive: '#FFB94E',
      emissiveIntensity: 0.9,
      flatShading: true,
    });
    nightLightMaterials.push(glowMat);
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const dist = Math.sqrt(rand()) * radius;
      const tx = Math.cos(a) * dist;
      const tz = Math.sin(a) * dist;
      const wx = item.x + tx;
      const wz = item.z + tz;
      const worldH = getTerrainHeight(wx, wz, terrainCfg);
      if (worldH < 1.2) continue;
      const localY = worldH - baseY;
      const h = 4.5 + rand() * 7.5;
      const rBot = 1.2 + rand() * 1.1;
      const spire = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(rBot * 0.42, rBot, h, 7),
        makeMat(tuffColors[Math.floor(rand() * tuffColors.length)])
      );
      body.position.y = h * 0.5;
      body.castShadow = true;
      spire.add(body);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(rBot * 0.65, 1.5 + rand() * 0.9, 7), capMat);
      cap.position.y = h + 0.55;
      cap.castShadow = true;
      spire.add(cap);
      if (rand() > 0.35) {
        const caveWin = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.75, 0.4), glowMat);
        caveWin.position.set(0, h * 0.38, rBot * 0.68);
        spire.add(caveWin);
      }
      spire.position.set(tx, localY, tz);
      group.add(spire);
    }
  } else if (type === 'pyramid') {
    // True 4-sided Giza/Ancient Pyramid with polished limestone body & gleaming golden pyramidion cap
    const stoneMat = makeMat(item.color ?? '#EFE6D2', { roughness: 0.72 });
    const baseMat = makeMat('#C8B898', { roughness: 0.88 });
    const goldMat = makeMat('#F2C955', { roughness: 0.22, metalness: 0.72, emissive: '#8A6614', emissiveIntensity: 0.18 });
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(22.5, 4.0, 22.5), baseMat);
    plinth.position.y = -1.5;
    plinth.receiveShadow = true;
    group.add(plinth);
    const body = new THREE.Mesh(new THREE.ConeGeometry(15.2, 20.0, 4), stoneMat);
    body.rotation.y = Math.PI / 4;
    body.position.y = 10.2;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.65, 3.5, 4), goldMat);
    cap.rotation.y = Math.PI / 4;
    cap.position.y = 18.6;
    cap.castShadow = true;
    group.add(cap);
    const portal = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.4, 1.4), makeMat('#4A3C2C'));
    portal.position.set(0, 1.5, 9.9);
    group.add(portal);
  } else if (type === 'megalith-ring') {
    // Authentic Göbeklitepe / Stonehenge T-pillar stone sanctuary circle
    const stoneMat = makeMat(item.color ?? '#DFD3BC');
    const darkStone = makeMat('#A99A7E');
    const ringWall = new THREE.Mesh(new THREE.CylinderGeometry(9.6, 10.4, 2.0, 16, 1, true), darkStone);
    ringWall.position.y = 0.8;
    ringWall.castShadow = true;
    ringWall.receiveShadow = true;
    group.add(ringWall);
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 9.8, 0.7, 16), makeMat('#C5B698'));
    floor.position.y = 0.1;
    floor.receiveShadow = true;
    group.add(floor);
    const addTPillar = (px, pz, h, rotY) => {
      const p = new THREE.Group();
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.95, h, 0.55), stoneMat);
      shaft.position.y = h * 0.5;
      shaft.castShadow = true;
      p.add(shaft);
      const head = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.95, 0.75), stoneMat);
      head.position.y = h + 0.35;
      head.castShadow = true;
      p.add(head);
      p.position.set(px, 0.4, pz);
      p.rotation.y = rotY;
      group.add(p);
    };
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      addTPillar(Math.cos(a) * 7.6, Math.sin(a) * 7.6, 4.0, -a);
    }
    // Two towering central T-pillars
    addTPillar(-1.9, 0, 6.8, Math.PI * 0.5);
    addTPillar(1.9, 0, 6.8, Math.PI * 0.5);
  } else if (type === 'classical-temple') {
    // Authentic Parthenon / Temple of Artemis / Roman Temple with colonnade & pediment
    const marbleMat = makeMat(item.color ?? '#F0E9DA', { roughness: 0.65 });
    const trimMat = makeMat('#D7CCB4');
    const roofMat = makeMat('#B97C5E');
    const step1 = new THREE.Mesh(new THREE.BoxGeometry(16.0, 2.2, 11.4), trimMat);
    step1.position.y = -0.3;
    step1.receiveShadow = true;
    group.add(step1);
    const step2 = new THREE.Mesh(new THREE.BoxGeometry(14.6, 0.8, 10.0), marbleMat);
    step2.position.y = 1.2;
    step2.receiveShadow = true;
    group.add(step2);
    const cella = new THREE.Mesh(new THREE.BoxGeometry(9.2, 4.8, 5.4), trimMat);
    cella.position.y = 4.0;
    cella.castShadow = true;
    group.add(cella);
    for (let ix = -6.2; ix <= 6.2; ix += 2.48) {
      for (const iz of [-4.1, 4.1]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 5.2, 8), marbleMat);
        col.position.set(ix, 4.2, iz);
        col.castShadow = true;
        group.add(col);
      }
    }
    const entab = new THREE.Mesh(new THREE.BoxGeometry(14.4, 1.0, 9.6), marbleMat);
    entab.position.y = 7.3;
    entab.castShadow = true;
    group.add(entab);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(7.6, 3.0, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.32, 1, 0.88);
    roof.position.y = 9.3;
    roof.castShadow = true;
    group.add(roof);
  } else if (type === 'obelisk-monument') {
    // Iconic carved stone Obelisk / Nemrut / Hippodrome sanctuary
    const stoneMat = makeMat(item.color ?? '#DFD1B5');
    const goldMat = makeMat('#F2C955', { roughness: 0.25, metalness: 0.7 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.8, 7.2), makeMat('#9E8F76'));
    base.position.y = 0.6;
    base.castShadow = true;
    group.add(base);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.65, 15.5, 4), stoneMat);
    shaft.rotation.y = Math.PI / 4;
    shaft.position.y = 9.6;
    shaft.castShadow = true;
    group.add(shaft);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.86, 2.0, 4), goldMat);
    tip.rotation.y = Math.PI / 4;
    tip.position.y = 18.3;
    group.add(tip);
  } else if (type === 'clock-tower') {
    // Historic Ottoman / Mediterranean Clock Tower with glowing night dials
    const stoneMat = makeMat(item.color ?? '#EBE3D2');
    const domeMat = makeMat('#4A606D', { roughness: 0.45, metalness: 0.2 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 4.2, 3.2, 8), makeMat('#C7BBA4'));
    base.position.y = 1.2;
    base.castShadow = true;
    group.add(base);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 2.2, 11.5, 8), stoneMat);
    shaft.position.y = 8.4;
    shaft.castShadow = true;
    group.add(shaft);
    addWindowStrip(group, 3.7, 1.4, 3.7, 12.2, nightLightMaterials, '#FFF0B8');
    const dome = new THREE.Mesh(new THREE.ConeGeometry(2.1, 3.6, 8), domeMat);
    dome.position.y = 15.9;
    dome.castShadow = true;
    group.add(dome);
  } else if (type === 'forest-grove') {
    const count = item.count ?? 28;
    const radius = item.radius ?? 32;
    const trunkMat = makeMat('#6B4F35');
    const leafColors = ['#536640', '#63764A', '#455936', '#5A6D44'];
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const dist = Math.sqrt(rand()) * radius;
      const tx = Math.cos(a) * dist;
      const tz = Math.sin(a) * dist;
      const wx = item.x + tx;
      const wz = item.z + tz;
      const worldH = getTerrainHeight(wx, wz, terrainCfg);
      if (worldH < 1.2) continue;
      if (!isSpotClear(wx, wz, 2.4, occupiedZones)) continue;
      const localY = worldH - baseY;

      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 1.7, 5), trunkMat);
      trunk.position.y = 0.85;
      tree.add(trunk);

      const foliage = new THREE.Mesh(
        new THREE.ConeGeometry(1.3 + rand() * 0.85, 3.8 + rand() * 2.0, 6),
        makeMat(leafColors[Math.floor(rand() * leafColors.length)])
      );
      foliage.position.y = 3.1;
      foliage.castShadow = true;
      tree.add(foliage);
      tree.position.set(tx, localY, tz);
      group.add(tree);
    }
  }

  // Automatic deep stone retaining foundation & travertine monument plaza (zero floating guaranteed!)
  const fSpec = PLATEAU_SPECS[type] || (type === 'minaret-spire' ? { rInner: 2.2 } : null);
  if (fSpec) {
    const rad = fSpec.rInner * 0.9;
    let minCornerY = baseY;
    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * Math.PI * 2;
      const cy = getTerrainHeight(item.x + Math.cos(ang) * rad * scale, item.z + Math.sin(ang) * rad * scale, terrainCfg);
      if (cy < minCornerY) minCornerY = cy;
    }
    const drop = Math.max(4.0, (baseY - minCornerY) / scale + 3.0);
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(rad * 0.96, rad * 1.06, drop, 16),
      makeMat('#7D7364')
    );
    skirt.position.y = -drop * 0.5 + 0.08;
    skirt.receiveShadow = true;
    skirt.castShadow = true;
    group.add(skirt);

    if (['ancient-citadel', 'dome-monument', 'amphitheater', 'train-station'].includes(type)) {
      const plazaMat = makeMat('#D7CEBD', { roughness: 0.9 });
      const plaza = new THREE.Mesh(new THREE.CylinderGeometry(rad * 1.02, rad * 1.05, 0.24, 20), plazaMat);
      plaza.position.y = 0.06;
      plaza.receiveShadow = true;
      group.add(plaza);

      // Perimeter warm courtyard lanterns & cypress trees
      for (let l = 0; l < 4; l++) {
        const la = (l / 4) * Math.PI * 2 + 0.4;
        const lx = Math.cos(la) * rad * 0.9;
        const lz = Math.sin(la) * rad * 0.9;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.5, 5), makeMat('#383C42'));
        post.position.set(lx, 0.85, lz);
        group.add(post);
        const bulbMat = makeMat('#FFE29A', { emissive: '#FFB94E', emissiveIntensity: 0 });
        nightLightMaterials.push(bulbMat);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 6), bulbMat);
        bulb.position.set(lx, 1.68, lz);
        group.add(bulb);
      }
      for (let t = 0; t < 3; t++) {
        const ta = (t / 3) * Math.PI * 2 + 1.1;
        addCypressTree(group, Math.cos(ta) * rad * 0.94, 0.15, Math.sin(ta) * rad * 0.94, 0.95);
      }
    }
  }

  group.position.set(item.x, baseY, item.z);
  group.rotation.y = item.rotationY ?? 0;
  group.scale.setScalar(scale);

  return {
    id: item.id,
    group,
    baseY,
    baseScale: scale,
    bornAtNode: item.bornAtNode ?? 0,
    destroyedAtNode: item.destroyedAtNode ?? null,
    destructionType: item.destructionType ?? 'dust',
  };
}

export function buildArchitectureAndEffects(scene, episode) {
  const rand = seededRandom(episode.seed ?? 1453);
  const structures = [];
  const nightLightMaterials = [];
  const dustBursts = [];

  // Pass 1: Register all landmark monument exclusion footprints FIRST so ZERO houses ever overlap them
  const occupiedZones = [];
  for (const item of episode.structures ?? []) {
    const clearance = getMonumentClearance(item);
    if (clearance > 0) {
      occupiedZones.push({ x: item.x, z: item.z, r: clearance });
    }
  }

  // Pass 2: Build all structures cleanly respecting occupiedZones
  for (const item of episode.structures ?? []) {
    const built = createArchetypeMesh(item, episode.terrain, nightLightMaterials, rand, occupiedZones);
    scene.add(built.group);
    structures.push(built);

    if (built.destroyedAtNode !== null) {
      const puffGroup = new THREE.Group();
      puffGroup.position.set(item.x, built.baseY + 2.5, item.z);
      const isFire = built.destructionType === 'fire';
      const puffColor = isFire ? '#E05246' : '#C9B79C';
      const puffs = [];
      for (let p = 0; p < 14; p++) {
        const mesh = new THREE.Mesh(
          new THREE.DodecahedronGeometry(1.5 + rand() * 1.8, 0),
          new THREE.MeshStandardMaterial({
            color: new THREE.Color(puffColor),
            emissive: new THREE.Color(isFire ? '#FF6B35' : '#000000'),
            emissiveIntensity: isFire ? 0.9 : 0,
            transparent: true,
            opacity: 0,
            flatShading: true,
          })
        );
        const angle = (p / 14) * Math.PI * 2 + rand() * 0.4;
        const speed = 6 + rand() * 9;
        const lift = 4 + rand() * 8;
        puffGroup.add(mesh);
        puffs.push({ mesh, angle, speed, lift });
      }
      puffGroup.visible = false;
      scene.add(puffGroup);
      dustBursts.push({
        group: puffGroup,
        puffs,
        triggerNode: built.destroyedAtNode,
      });
    }
  }

  // Pass 3: Era-Evolving City Road Network (MST connecting dry-land monuments & districts)
  const roadHubTypes = new Set([
    'ancient-citadel',
    'dome-monument',
    'amphitheater',
    'train-station',
    'lighthouse',
    'sandstone-cluster',
    'grid-quarter',
    'modern-district',
  ]);
  const hubs = (episode.structures ?? [])
    .filter((s) => roadHubTypes.has(s.type) && getTerrainHeight(s.x, s.z, episode.terrain) >= 1.5)
    .slice(0, 14);

  const roadMaterials = [];
  const roadPaths = [];

  if (hubs.length >= 2) {
    const roadMat = makeMat('#BFA988', { roughness: 0.92, flatShading: false });
    roadMaterials.push(roadMat);

    // Prim's MST for organic connected city arteries without tangled spiderwebs
    const visited = new Set([0]);
    const edges = [];
    while (visited.size < hubs.length) {
      let bestU = -1;
      let bestV = -1;
      let bestD = Infinity;
      for (const u of visited) {
        for (let v = 0; v < hubs.length; v++) {
          if (visited.has(v)) continue;
          const d = Math.hypot(hubs[u].x - hubs[v].x, hubs[u].z - hubs[v].z);
          if (d < bestD) {
            bestD = d;
            bestU = u;
            bestV = v;
          }
        }
      }
      if (bestV < 0) break;
      visited.add(bestV);
      if (bestD <= 210) edges.push([hubs[bestU], hubs[bestV]]);
    }

    const postMat = makeMat('#32373E');
    for (let eIdx = 0; eIdx < edges.length; eIdx++) {
      const [a, b] = edges[eIdx];
      const totalDist = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(4, Math.ceil(totalDist / 3.4));
      const roadGroup = new THREE.Group();
      const bornAt = Math.max(a.bornAtNode ?? 0, b.bornAtNode ?? 0);
      const poly = [];

      for (let s = 0; s < steps; s++) {
        const t1 = s / steps;
        const t2 = (s + 1) / steps;
        const x1 = a.x + (b.x - a.x) * t1;
        const z1 = a.z + (b.z - a.z) * t1;
        const x2 = a.x + (b.x - a.x) * t2;
        const z2 = a.z + (b.z - a.z) * t2;
        const h1 = getTerrainHeight(x1, z1, episode.terrain);
        const h2 = getTerrainHeight(x2, z2, episode.terrain);
        if (h1 < 0.7 || h2 < 0.7) continue; // Skip submerged water

        const mx = (x1 + x2) * 0.5;
        const mz = (z1 + z2) * 0.5;
        const my = (h1 + h2) * 0.5;
        poly.push({ x: mx, y: my + 0.16, z: mz });

        const segLen = Math.hypot(x2 - x1, z2 - z1);
        const dy = h2 - h1;
        const slopeLen = Math.hypot(segLen, dy);
        const seg = new THREE.Mesh(new THREE.BoxGeometry(slopeLen + 0.55, 0.28, 3.1), roadMat);
        seg.position.set(mx, my + 0.06, mz);
        seg.rotation.order = 'YXZ';
        seg.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
        seg.rotation.z = Math.atan2(dy, segLen);
        seg.receiveShadow = true;
        roadGroup.add(seg);

        // Streetlamps along avenues every ~6 segments
        if (s > 1 && s < steps - 1 && s % 6 === 0) {
          const nx = -(z2 - z1) / Math.max(0.1, segLen);
          const nz = (x2 - x1) / Math.max(0.1, segLen);
          const lx = mx + nx * 2.0;
          const lz = mz + nz * 2.0;
          const ly = getTerrainHeight(lx, lz, episode.terrain);
          if (ly >= 1.0) {
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.8, 5), postMat);
            post.position.set(lx, ly + 0.9, lz);
            roadGroup.add(post);
            const lMat = makeMat('#FFE29A', { emissive: '#FFB94E', emissiveIntensity: 0 });
            nightLightMaterials.push(lMat);
            const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 6), lMat);
            bulb.position.set(lx, ly + 1.88, lz);
            roadGroup.add(bulb);
          }
        }
      }

      if (poly.length >= 2) {
        scene.add(roadGroup);
        structures.push({
          id: `city-road-${eIdx}`,
          group: roadGroup,
          baseY: 0,
          baseScale: 1,
          bornAtNode: bornAt,
          destroyedAtNode: null,
          destructionType: 'dust',
        });
        roadPaths.push({ points: poly, bornAtNode: bornAt });
      }
    }
  }

  // Pass 4: Living Landscape Dressing (farmland parcels, scattered groves, boulders, outskirt hamlets & wooden piers)
  const landscapeGroup = new THREE.Group();
  const terrainCfg = episode.terrain ?? {};
  const worldHalf = Math.min(185, (terrainCfg.size ?? 640) * 0.30);

  // Collect road points so trees/houses/fields never block streets
  const roadAvoid = [];
  for (const rp of roadPaths) {
    for (let k = 0; k < rp.points.length; k += 2) {
      roadAvoid.push({ x: rp.points[k].x, z: rp.points[k].z, r: 5.5 });
    }
  }
  const allAvoid = [...occupiedZones, ...roadAvoid];
  const isClearAll = (wx, wz, pad) => {
    for (const z of allAvoid) {
      if (Math.hypot(wx - z.x, wz - z.z) < z.r + pad) return false;
    }
    return true;
  };

  // 4a. Multi-Parcel Furrowed Farmland & Vineyard Clusters (with 3D crop rows, fences & hay bales)
  const soilColors = ['#8F7856', '#7F6C4E', '#6B7D48', '#A5925B'];
  const cropColors = ['#D2B963', '#667E44', '#C4A856', '#7A914E'];
  const fenceMat = makeMat('#6E5238');
  const baleMat = makeMat('#D9BE6B');
  let farmsPlaced = 0;
  for (let tries = 0; tries < 220 && farmsPlaced < 18; tries++) {
    const fx = (rand() * 2 - 1) * 145;
    const fz = (rand() * 2 - 1) * 145;
    const fh = getTerrainHeight(fx, fz, terrainCfg);
    if (fh < 1.8 || fh > 10.5) continue;
    if (!isClearAll(fx, fz, 10.0)) continue;
    const hx = getTerrainHeight(fx + 6, fz, terrainCfg);
    const hz = getTerrainHeight(fx, fz + 6, terrainCfg);
    if (Math.abs(hx - fh) > 1.35 || Math.abs(hz - fh) > 1.35) continue;

    const fw = 12 + rand() * 8;
    const fd = 9 + rand() * 7;
    const fieldGroup = new THREE.Group();
    const soilBed = new THREE.Mesh(
      new THREE.BoxGeometry(fw, 1.5, fd),
      makeMat(soilColors[farmsPlaced % soilColors.length], { roughness: 0.95 })
    );
    soilBed.position.y = -0.62;
    soilBed.receiveShadow = true;
    fieldGroup.add(soilBed);

    // 3D raised crop rows / vineyard furrows
    const rows = 5;
    const cMat = makeMat(cropColors[farmsPlaced % cropColors.length], { roughness: 0.9 });
    for (let r = 0; r < rows; r++) {
      const rz = -fd * 0.36 + (r / (rows - 1)) * fd * 0.72;
      const ridge = new THREE.Mesh(new THREE.BoxGeometry(fw * 0.88, 0.36, fd * 0.085), cMat);
      ridge.position.set(0, 0.24, rz);
      ridge.castShadow = true;
      ridge.receiveShadow = true;
      fieldGroup.add(ridge);
    }

    // Low wooden/stone border fence along two edges + tiny golden hay bales
    const borderN = new THREE.Mesh(new THREE.BoxGeometry(fw + 0.2, 0.42, 0.22), fenceMat);
    borderN.position.set(0, 0.28, -fd * 0.5);
    fieldGroup.add(borderN);
    const borderE = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.42, fd + 0.2), fenceMat);
    borderE.position.set(fw * 0.5, 0.28, 0);
    fieldGroup.add(borderE);

    if (rand() > 0.35) {
      for (let b = 0; b < 2; b++) {
        const bale = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.75, 7), baleMat);
        bale.rotation.z = Math.PI * 0.5;
        bale.position.set(-fw * 0.3 + b * 1.1, 0.48, fd * 0.34);
        bale.castShadow = true;
        fieldGroup.add(bale);
      }
    }

    fieldGroup.position.set(fx, fh, fz);
    fieldGroup.rotation.order = 'YXZ';
    fieldGroup.rotation.y = (rand() - 0.5) * 0.7;
    fieldGroup.rotation.z = Math.atan2(hx - fh, 6) * 0.7;
    fieldGroup.rotation.x = -Math.atan2(hz - fh, 6) * 0.7;
    landscapeGroup.add(fieldGroup);
    allAvoid.push({ x: fx, z: fz, r: Math.max(fw, fd) * 0.52 });
    farmsPlaced++;
  }

  // 4b. Biome-Authentic Forests, Olive/Pistachio Groves, Shrubs & Limestone Boulders
  const isArid = terrainCfg.biome === 'steppe-arid';
  const treeTrunkMat = makeMat('#5A4028');
  const pineMats = isArid
    ? [makeMat('#6F7848'), makeMat('#7E8454'), makeMat('#626B41'), makeMat('#888B5D')]
    : [makeMat('#3D5632'), makeMat('#4C663A'), makeMat('#324829'), makeMat('#5A7342')];
  const oliveMats = isArid
    ? [makeMat('#7D8452'), makeMat('#8B8E5B'), makeMat('#6E7548')]
    : [makeMat('#5F7546'), makeMat('#6E8451'), makeMat('#52693D')];
  const shrubMat = makeMat(isArid ? '#858656' : '#546B3C');
  const rockMat = makeMat(isArid ? '#C4B59A' : '#9A9282');

  const maxGroves = isArid ? 14 : 38;
  let grovesPlaced = 0;
  for (let tries = 0; tries < 360 && grovesPlaced < maxGroves; tries++) {
    // Bias first groves inside the inner scenic camera ring (+/- 105m)
    const spread = grovesPlaced < Math.floor(maxGroves * 0.5) ? 105 : 165;
    const gx = (rand() * 2 - 1) * spread;
    const gz = (rand() * 2 - 1) * spread;
    const gh = getTerrainHeight(gx, gz, terrainCfg);
    if (gh < 1.8) continue;
    if (!isClearAll(gx, gz, 5.5)) continue;

    const treeCount = isArid ? (6 + Math.floor(rand() * 5)) : (13 + Math.floor(rand() * 9));
    const groveRadius = 11 + rand() * 10;
    const isOliveGrove = isArid ? rand() > 0.15 : rand() > 0.55;

    for (let t = 0; t < treeCount; t++) {
      const a = rand() * Math.PI * 2;
      const dist = Math.sqrt(rand()) * groveRadius;
      const tx = gx + Math.cos(a) * dist;
      const tz = gz + Math.sin(a) * dist;
      const th = getTerrainHeight(tx, tz, terrainCfg);
      if (th < 1.5) continue;
      if (!isClearAll(tx, tz, 2.2)) continue;

      const tree = new THREE.Group();
      const s = 0.8 + rand() * 0.75;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * s, 0.28 * s, 1.8 * s, 5), treeTrunkMat);
      trunk.position.y = 0.8 * s;
      tree.add(trunk);

      if (isOliveGrove) {
        const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.55 * s, 0), oliveMats[(grovesPlaced + t) % oliveMats.length]);
        c1.position.y = 2.35 * s;
        c1.castShadow = true;
        tree.add(c1);
      } else {
        const pMat = pineMats[(grovesPlaced + t) % pineMats.length];
        const lower = new THREE.Mesh(new THREE.ConeGeometry(1.45 * s, 2.6 * s, 6), pMat);
        lower.position.y = 2.4 * s;
        lower.castShadow = true;
        tree.add(lower);
        const upper = new THREE.Mesh(new THREE.ConeGeometry(1.0 * s, 2.3 * s, 6), pMat);
        upper.position.y = 3.7 * s;
        upper.castShadow = true;
        tree.add(upper);
      }
      tree.position.set(tx, th - 0.25, tz);
      landscapeGroup.add(tree);
    }
    allAvoid.push({ x: gx, z: gz, r: groveRadius * 0.55 });
    grovesPlaced++;
  }

  // Low Mediterranean shrubs & meadow bushes across open hills
  for (let sIdx = 0; sIdx < 95; sIdx++) {
    const sx = (rand() * 2 - 1) * 155;
    const sz = (rand() * 2 - 1) * 155;
    const sh = getTerrainHeight(sx, sz, terrainCfg);
    if (sh < 1.6 || !isClearAll(sx, sz, 2.0)) continue;
    const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65 + rand() * 0.65, 0), shrubMat);
    bush.position.set(sx, sh + 0.15, sz);
    bush.scale.set(1.3, 0.7, 1.2);
    landscapeGroup.add(bush);
  }

  let rocksPlaced = 0;
  for (let tries = 0; tries < 120 && rocksPlaced < 34; tries++) {
    const rx = (rand() * 2 - 1) * (worldHalf + 15);
    const rz = (rand() * 2 - 1) * (worldHalf + 15);
    const rh = getTerrainHeight(rx, rz, terrainCfg);
    if (rh < 6.5) continue;
    if (!isClearAll(rx, rz, 4.0)) continue;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.4 + rand() * 1.9, 0), rockMat);
    rock.position.set(rx, rh - 0.2, rz);
    rock.scale.set(1.2, 0.65, 1.0);
    rock.rotation.set(rand(), rand(), rand());
    rock.castShadow = true;
    rock.receiveShadow = true;
    landscapeGroup.add(rock);
    rocksPlaced++;
  }

  // 4c. Small Wooden Coastal Piers & Moored Boats along open shoreline (ONLY if geography has water!)
  const pierMat = makeMat('#7A5C3E');
  const boatMat = makeMat('#9B6B43');
  let piersPlaced = 0;
  for (let tries = 0; terrainHasWater(terrainCfg) && tries < 180 && piersPlaced < 5; tries++) {
    const px = (rand() * 2 - 1) * (worldHalf * 0.85);
    const pz = (rand() * 2 - 1) * (worldHalf * 0.85);
    const ph = getTerrainHeight(px, pz, terrainCfg);
    if (ph < 0.8 || ph > 2.4) continue;
    if (!isClearAll(px, pz, 8.0)) continue;
    // Find direction toward water
    let waterAng = null;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      if (getTerrainHeight(px + Math.cos(a) * 9, pz + Math.sin(a) * 9, terrainCfg) < -1.0) {
        waterAng = a;
        break;
      }
    }
    if (waterAng === null) continue;
    const pierGroup = new THREE.Group();
    const deck = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.32, 2.0), pierMat);
    deck.position.set(4.0, 0.45, 0);
    deck.castShadow = true;
    pierGroup.add(deck);
    for (const bx of [1.2, 4.2, 7.2]) {
      for (const bz of [-0.75, 0.75]) {
        const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 3.2, 5), pierMat);
        pile.position.set(bx, -1.1, bz);
        pierGroup.add(pile);
      }
    }
    const mooredBoat = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.45, 0.9), boatMat);
    mooredBoat.position.set(5.4, -0.1, 1.85);
    pierGroup.add(mooredBoat);
    pierGroup.position.set(px, 0.0, pz);
    pierGroup.rotation.y = -waterAng;
    landscapeGroup.add(pierGroup);
    allAvoid.push({ x: px, z: pz, r: 16 });
    piersPlaced++;
  }

  scene.add(landscapeGroup);

  // 4d. Progressive Rural Outskirt Villages (born gently across eras on empty hills)
  const hamletFacades = ['#E8DFCE', '#DDD2BE', '#E2D8C7'];
  const hamletRoofs = ['#A85842', '#8E533E', '#7E6B55'];
  let hamletsPlaced = 0;
  for (let tries = 0; tries < 140 && hamletsPlaced < 6; tries++) {
    const hx = (rand() * 2 - 1) * (worldHalf * 0.92);
    const hz = (rand() * 2 - 1) * (worldHalf * 0.92);
    const hh = getTerrainHeight(hx, hz, terrainCfg);
    if (hh < 2.4 || hh > 14.0) continue;
    if (!isClearAll(hx, hz, 14.0)) continue;

    const hGroup = new THREE.Group();
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + rand() * 0.5;
      const dist = 3.2 + rand() * 4.5;
      const ox = Math.cos(a) * dist;
      const oz = Math.sin(a) * dist;
      const wh = getTerrainHeight(hx + ox, hz + oz, terrainCfg);
      if (wh < 1.8) continue;
      const house = addDetailedHouse(hGroup, {
        w: 2.8 + rand() * 0.8,
        h: 2.2 + rand() * 1.1,
        d: 2.6 + rand() * 0.8,
        facadeColor: hamletFacades[k % hamletFacades.length],
        roofColor: hamletRoofs[k % hamletRoofs.length],
        nightLightMaterials,
        rand,
      });
      house.position.set(ox, wh - hh, oz);
      house.rotation.y = rand() * Math.PI * 2;
    }
    hGroup.position.set(hx, hh, hz);
    scene.add(hGroup);
    structures.push({
      id: `outskirt-hamlet-${hamletsPlaced}`,
      group: hGroup,
      baseY: hh,
      baseScale: 1,
      bornAtNode: Math.min(7, 1 + hamletsPlaced),
      destroyedAtNode: null,
      destructionType: 'dust',
    });
    allAvoid.push({ x: hx, z: hz, r: 16 });
    hamletsPlaced++;
  }

  return { structures, nightLightMaterials, dustBursts, roadMaterials, roadPaths };
}

function easeOutBack(x) {
  const c1 = 1.4;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export function updateWorldForNodeProgress(world, nodeProgress, nightIntensity) {
  for (const s of world.structures) {
    const birthDelta = nodeProgress - s.bornAtNode;
    const destroyDelta = s.destroyedAtNode !== null ? nodeProgress - s.destroyedAtNode : -99;

    if (birthDelta < 0) {
      s.group.visible = false;
      continue;
    }

    if (s.destroyedAtNode !== null && destroyDelta >= 0.45) {
      s.group.visible = false;
      continue;
    }

    s.group.visible = true;
    let yScale = 1;
    let yOffset = 0;

    if (birthDelta < 0.35) {
      const t = Math.max(0, Math.min(1, birthDelta / 0.35));
      yScale = Math.max(0.01, easeOutBack(t));
      yOffset = -(1 - t) * 2.4;
    }

    if (s.destroyedAtNode !== null && destroyDelta >= 0 && destroyDelta < 0.45) {
      const t = destroyDelta / 0.45;
      yScale = Math.max(0.02, 1 - t * t);
      yOffset = -t * 3.5;
    }

    s.group.scale.set(s.baseScale, s.baseScale * yScale, s.baseScale);
    s.group.position.y = s.baseY + yOffset;

    // Real 3D Wall Breach collapse animation (opens physical gap + reveals stone rubble!)
    const wb = s.group.userData?.wallBreach;
    if (wb) {
      const bd = nodeProgress - wb.breachAtNode;
      if (bd < 0) {
        for (const p of wb.parts) {
          p.mesh.visible = true;
          p.mesh.position.y = p.baseY;
          p.mesh.scale.y = 1;
        }
        for (const rm of wb.rubbleMeshes) rm.visible = false;
      } else {
        const ct = Math.min(1, bd / 0.35);
        for (const p of wb.parts) {
          p.mesh.visible = ct < 0.96;
          p.mesh.scale.y = Math.max(0.05, 1 - ct);
          p.mesh.position.y = p.baseY - ct * 4.2;
        }
        for (const rm of wb.rubbleMeshes) {
          rm.visible = ct > 0.25;
          rm.scale.setScalar(0.5 + ct * 0.65);
        }
      }
    }
  }

  for (const b of world.dustBursts) {
    const d = nodeProgress - b.triggerNode;
    if (d >= 0 && d <= 0.65) {
      const t = d / 0.65;
      b.group.visible = true;
      for (const p of b.puffs) {
        p.mesh.position.set(
          Math.cos(p.angle) * p.speed * t,
          p.lift * Math.sin(t * Math.PI * 0.8),
          Math.sin(p.angle) * p.speed * t
        );
        const s = 0.6 + t * 1.5;
        p.mesh.scale.setScalar(s);
        p.mesh.material.opacity = Math.sin(t * Math.PI) * 0.82;
      }
    } else {
      b.group.visible = false;
    }
  }

  for (const mat of world.nightLightMaterials) {
    mat.emissiveIntensity = nightIntensity * 1.75;
  }

  // Era-evolving road surface: Ancient sandy stone -> Medieval cobblestone -> Modern asphalt
  if (Array.isArray(world.roadMaterials) && world.roadMaterials.length > 0) {
    const cAnc = new THREE.Color('#C4B392');
    const cMed = new THREE.Color('#8E867B');
    const cMod = new THREE.Color('#353A42');
    const col =
      nodeProgress < 4
        ? cAnc.clone().lerp(cMed, Math.max(0, (nodeProgress - 2) / 2))
        : cMed.clone().lerp(cMod, Math.max(0, Math.min(1, (nodeProgress - 6.5) / 2.2)));
    for (const rMat of world.roadMaterials) {
      rMat.color.copy(col);
    }
  }
}
