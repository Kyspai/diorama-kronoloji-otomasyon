import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getTerrainHeight, getBosphorusCenterX, terrainHasWater } from './world-builder.js';

async function loadGlbSafe(loader, url) {
  try {
    const gltf = await loader.loadAsync(url);
    gltf.scene.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    return gltf.scene;
  } catch {
    return null;
  }
}

function createAncientGalley() {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(1.0, 0.45, 2.8),
    new THREE.MeshStandardMaterial({ color: '#6E4C32', flatShading: true })
  );
  hull.position.y = 0.22;
  hull.castShadow = true;
  g.add(hull);

  const sail = new THREE.Mesh(
    new THREE.ConeGeometry(0.82, 1.75, 3),
    new THREE.MeshStandardMaterial({ color: '#F2EFE9', flatShading: true })
  );
  sail.position.set(0, 1.3, 0);
  sail.rotation.y = Math.PI * 0.5;
  g.add(sail);

  const lantern = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 6, 6),
    new THREE.MeshStandardMaterial({ color: '#FFE39E', emissive: '#FFB94E', emissiveIntensity: 1.1 })
  );
  lantern.position.set(0, 0.78, 1.25);
  g.add(lantern);
  return g;
}

function createSteamFerry() {
  // Iconic white Şehir Hatları Bosphorus ferry with twin yellow/black stacks
  const g = new THREE.Group();
  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(1.35, 0.5, 3.8),
    new THREE.MeshStandardMaterial({ color: '#F0ECE1', flatShading: true })
  );
  hull.position.y = 0.26;
  hull.castShadow = true;
  g.add(hull);

  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.12, 0.55, 2.4),
    new THREE.MeshStandardMaterial({ color: '#E2DDD1', flatShading: true })
  );
  cabin.position.y = 0.75;
  g.add(cabin);

  const winStrip = new THREE.Mesh(
    new THREE.BoxGeometry(1.18, 0.22, 2.1),
    new THREE.MeshStandardMaterial({ color: '#273340', emissive: '#FFE08A', emissiveIntensity: 1.2 })
  );
  winStrip.position.y = 0.78;
  g.add(winStrip);

  const stack = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.22, 0.85, 6),
    new THREE.MeshStandardMaterial({ color: '#D4A843', flatShading: true })
  );
  stack.position.set(0, 1.32, -0.2);
  g.add(stack);

  const stackTop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.19, 0.19, 0.22, 6),
    new THREE.MeshStandardMaterial({ color: '#22252A', flatShading: true })
  );
  stackTop.position.set(0, 1.75, -0.2);
  g.add(stackTop);
  return g;
}

function createModernCargoShip() {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.65, 5.2),
    new THREE.MeshStandardMaterial({ color: '#8C332B', flatShading: true })
  );
  hull.position.y = 0.32;
  hull.castShadow = true;
  g.add(hull);

  const bridge = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 1.15, 1.0),
    new THREE.MeshStandardMaterial({ color: '#F0ECE1', flatShading: true })
  );
  bridge.position.set(0, 1.1, -1.75);
  g.add(bridge);

  const containerColors = ['#4A667A', '#B84A39', '#6F8A7A', '#D4A843'];
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(
      new THREE.BoxGeometry(1.35, 0.55, 0.95),
      new THREE.MeshStandardMaterial({ color: containerColors[i], flatShading: true })
    );
    c.position.set(0, 0.88, -0.3 + i * 1.05);
    g.add(c);
  }

  const navLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 6, 6),
    new THREE.MeshStandardMaterial({ color: '#FFE39E', emissive: '#FFCC66', emissiveIntensity: 1.5 })
  );
  navLight.position.set(0, 1.8, -1.75);
  g.add(navLight);
  return g;
}

export async function buildLivingSimulations(scene, episode, world = null) {
  const terrainCfg = episode.terrain ?? {};
  const riverAmp = terrainCfg.riverAmplitude ?? 14;
  const riverFreq = terrainCfg.riverFrequency ?? 0.032;
  const isIstanbul = terrainCfg.preset === 'istanbul-bosphorus';
  const isCoastalBay = terrainCfg.preset === 'coastal-bay';
  const hasWater = terrainHasWater(terrainCfg);

  const simRoot = new THREE.Group();
  scene.add(simRoot);

  // 1. Era-Evolving River / Bosphorus Fleet (v3 #2: galley -> steam ferry -> modern ferry/cargo)
  const ships = [];
  for (let i = 0; i < 5; i++) {
    const holder = new THREE.Group();
    const galley = createAncientGalley();
    const ferry = createSteamFerry();
    const modern = i % 2 === 0 ? createModernCargoShip() : createSteamFerry();
    holder.add(galley, ferry, modern);
    simRoot.add(holder);
    ships.push({
      mesh: holder,
      galley,
      ferry,
      modern,
      phase: i * 0.2,
      dir: i % 2 === 0 ? 1 : -1,
    });
  }

  // 2. Steam Train on East / Asian Bank
  const trainGroup = new THREE.Group();
  const railX = isIstanbul ? 72 : 30;
  const railMat = new THREE.MeshStandardMaterial({ color: '#4A4D52', roughness: 0.7 });
  const railTrack = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.28, isIstanbul ? 150 : 130), railMat);
  railTrack.position.set(railX, getTerrainHeight(railX, 30, terrainCfg) + 0.2, isIstanbul ? 20 : 0);
  trainGroup.add(railTrack);

  const locoGroup = new THREE.Group();
  const locoBody = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 1.5, 4.2),
    new THREE.MeshStandardMaterial({ color: '#2B2E33', flatShading: true })
  );
  locoBody.position.y = 0.9;
  locoBody.castShadow = true;
  locoGroup.add(locoBody);

  const stack = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.35, 1.2, 6),
    new THREE.MeshStandardMaterial({ color: '#1E2024', flatShading: true })
  );
  stack.position.set(0, 2.0, 1.3);
  locoGroup.add(stack);

  const wagonColors = ['#B84A39', '#4A667A', '#8E6B4B'];
  for (let w = 0; w < 3; w++) {
    const car = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 1.3, 3.4),
      new THREE.MeshStandardMaterial({ color: wagonColors[w], flatShading: true })
    );
    car.position.set(0, 0.8, -4.4 - w * 3.9);
    car.castShadow = true;
    locoGroup.add(car);
  }

  const steamPuffs = [];
  const steamMat = new THREE.MeshStandardMaterial({
    color: '#F2EFE9',
    transparent: true,
    opacity: 0.75,
    flatShading: true,
  });
  for (let p = 0; p < 7; p++) {
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55, 0), steamMat);
    locoGroup.add(puff);
    steamPuffs.push({ mesh: puff, offset: p / 7 });
  }
  trainGroup.add(locoGroup);
  simRoot.add(trainGroup);

  // 3. Trade Caravan Golden Lights
  const caravanGroup = new THREE.Group();
  const caravanOrbs = [];
  const orbMat = new THREE.MeshStandardMaterial({
    color: '#FFE08A',
    emissive: '#D4A843',
    emissiveIntensity: 1.8,
  });
  for (let i = 0; i < 8; i++) {
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 8), orbMat);
    caravanGroup.add(orb);
    caravanOrbs.push({ mesh: orb, phase: i / 8 });
  }
  simRoot.add(caravanGroup);

  // 4. Modern Bridge & Coastal Night Traffic Streams (v3 #3)
  const trafficGroup = new THREE.Group();
  const trafficCars = [];
  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#FFF6DC',
    emissive: '#FFE8A3',
    emissiveIntensity: 2.4,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: '#FF5C4D',
    emissive: '#E03B2F',
    emissiveIntensity: 2.4,
  });

  // Find modern-bridge in episode structures for bridge traffic
  const modernBridge = (episode.structures ?? []).find((s) => s.type === 'modern-bridge');
  const bridgeX = modernBridge?.x ?? (isIstanbul ? 11 : 2);
  const bridgeZ = modernBridge?.z ?? (isIstanbul ? -24 : -22);
  const bridgeLen = modernBridge?.length ?? 34;

  for (let i = 0; i < 18; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    const car = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 0.32, 0.42),
      dir > 0 ? headlightMat : taillightMat
    );
    trafficGroup.add(car);
    trafficCars.push({
      mesh: car,
      phase: (i / 18),
      dir,
      laneOffset: dir > 0 ? 0.9 : -0.9,
      mode: i < 12 ? 'bridge' : 'coastal',
    });
  }
  simRoot.add(trafficGroup);

  // 5. Realistic Siege Battlefield: Kenney CC0 GLB Trebuchets/Catapults/Siege Tower + Wall-Aimed Fireballs + Attackers vs Defenders + Real Breach Charge!
  const siegeGroup = new THREE.Group();
  const sparks = [];
  const catapults = [];
  const battalions = [];
  const defenderBattalions = [];
  const siegeSmokePuffs = [];

  const wallStruct = (episode.structures ?? []).find((s) => s.type === 'city-walls');
  const wallRadius = wallStruct?.radius ?? 26;
  const breachAtNode = typeof wallStruct?.breachAtNode === 'number' ? wallStruct.breachAtNode : 99;
  const targetX = wallStruct?.x ?? (terrainCfg.citadelHill?.x ?? -24);
  const targetZ = wallStruct?.z ?? (terrainCfg.citadelHill?.z ?? -12);

  // Load real CC0 Kenney 3D Siege Engine GLB models cleanly in parallel
  const gltfLoader = new GLTFLoader();
  const [glbTreb, glbCat, glbTower, glbRam] = await Promise.all([
    loadGlbSafe(gltfLoader, '/engine/assets/kenney/siege-trebuchet.glb'),
    loadGlbSafe(gltfLoader, '/engine/assets/kenney/siege-catapult.glb'),
    loadGlbSafe(gltfLoader, '/engine/assets/kenney/siege-tower.glb'),
    loadGlbSafe(gltfLoader, '/engine/assets/kenney/siege-ram.glb'),
  ]);

  // Choose guaranteed open dry-land siege camp origin (explicit terrainCfg.siegeOrigin or safe dry offset)
  let originX = terrainCfg.siegeOrigin?.x ?? (targetX - 46);
  let originZ = terrainCfg.siegeOrigin?.z ?? (targetZ + 14);
  if (getTerrainHeight(originX, originZ, terrainCfg) < 1.2) {
    originX = targetX + 46;
    originZ = targetZ - 14;
  }
  const battleDirX = targetX - originX;
  const battleDirZ = targetZ - originZ;
  const battleDist = Math.max(20, Math.hypot(battleDirX, battleDirZ));
  const dirX = battleDirX / battleDist;
  const dirZ = battleDirZ / battleDist;
  const perpX = -dirZ;
  const perpZ = dirX;
  const faceAng = Math.atan2(dirX, dirZ);

  // Exact point on the OUTER CITY WALL face (so catapults hit the WALLS, NEVER the inner palace!)
  const wallHitX = targetX - dirX * wallRadius;
  const wallHitZ = targetZ - dirZ * wallRadius;
  const wallHitY = Math.max(2.0, getTerrainHeight(wallHitX, wallHitZ, terrainCfg));

  const sparkMat = new THREE.MeshStandardMaterial({
    color: '#FFAA33',
    emissive: '#FF4500',
    emissiveIntensity: 3.8,
  });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#7D5332', flatShading: true, roughness: 0.88 });
  const darkWoodMat = new THREE.MeshStandardMaterial({ color: '#4E331D', flatShading: true, roughness: 0.9 });
  const ironMat = new THREE.MeshStandardMaterial({ color: '#383D45', flatShading: true, metalness: 0.55, roughness: 0.45 });
  const tunicMat = new THREE.MeshStandardMaterial({ color: '#B82929', flatShading: true, roughness: 0.72 });
  const defTunicMat = new THREE.MeshStandardMaterial({ color: '#4B3A8C', flatShading: true, roughness: 0.72 });
  const defShieldMat = new THREE.MeshStandardMaterial({ color: '#C8D4E2', flatShading: true, metalness: 0.55 });
  const defBannerMat = new THREE.MeshStandardMaterial({ color: '#6B4E9B', side: THREE.DoubleSide, roughness: 0.6 });
  const goldTrimMat = new THREE.MeshStandardMaterial({ color: '#E8BC4E', flatShading: true, metalness: 0.55, roughness: 0.35 });
  const helmMat = new THREE.MeshStandardMaterial({ color: '#F0ECE1', flatShading: true, roughness: 0.65 });
  const shieldMat = new THREE.MeshStandardMaterial({ color: '#D4A843', flatShading: true, metalness: 0.45 });
  const torchMat = new THREE.MeshStandardMaterial({ color: '#FFE082', emissive: '#FF7711', emissiveIntensity: 3.2 });
  const attackerBannerMat = new THREE.MeshStandardMaterial({ color: '#D62828', side: THREE.DoubleSide, roughness: 0.6 });
  const tentCrimsonMat = new THREE.MeshStandardMaterial({ color: '#9E2626', flatShading: true, roughness: 0.78 });
  const tentIvoryMat = new THREE.MeshStandardMaterial({ color: '#EFE6D5', flatShading: true, roughness: 0.82 });

  // 5a. Imperial Siege Camp Tents (Otağ çadırları) behind the artillery line
  for (let t = 0; t < 4; t++) {
    const lat = (t - 1.5) * 11.5;
    const tx = originX - dirX * 14 + perpX * lat;
    const tz = originZ - dirZ * 14 + perpZ * lat;
    const ty = getTerrainHeight(tx, tz, terrainCfg);
    if (ty < 1.2) continue;
    const tent = new THREE.Group();
    const isImperial = t === 1 || t === 2;
    const r = isImperial ? 3.4 : 2.5;
    const h = isImperial ? 4.4 : 3.2;
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.92, r, h * 0.48, 8), tentIvoryMat);
    wall.position.y = h * 0.24;
    wall.castShadow = true;
    tent.add(wall);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(r * 1.04, h * 0.68, 8), isImperial ? tentCrimsonMat : tentIvoryMat);
    roof.position.y = h * 0.48 + h * 0.34;
    roof.castShadow = true;
    tent.add(roof);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.42, 6, 6), goldTrimMat);
    finial.position.y = h * 1.18;
    tent.add(finial);
    tent.position.set(tx, ty - 0.15, tz);
    siegeGroup.add(tent);
  }

  // 5b. 3 Real Kenney CC0 3D Siege Engines (Trebuchets & Catapults) + Siege Tower + Battering Ram!
  for (let cIdx = 0; cIdx < 3; cIdx++) {
    const lat = (cIdx - 1) * 12.5;
    const cx = originX + perpX * lat;
    const cz = originZ + perpZ * lat;
    const cy = Math.max(1.5, getTerrainHeight(cx, cz, terrainCfg));

    const cat = new THREE.Group();
    const srcGlb = cIdx === 1 ? (glbTreb || glbCat) : (glbCat || glbTreb);
    let armPivot = null;

    if (srcGlb) {
      const model = srcGlb.clone(true);
      model.scale.setScalar(cIdx === 1 ? 4.2 : 4.6);
      cat.add(model);
    } else {
      const baseFrame = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.1, 7.2), darkWoodMat);
      baseFrame.position.y = 0.75;
      cat.add(baseFrame);
      armPivot = new THREE.Group();
      armPivot.position.set(0, 4.5, 0);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 9.0), woodMat);
      armPivot.add(arm);
      cat.add(armPivot);
    }

    cat.position.set(cx, cy, cz);
    cat.rotation.y = faceAng;
    siegeGroup.add(cat);
    catapults.push({ group: cat, armPivot, phase: cIdx * 0.33, x: cx, y: cy, z: cz });

    // 2 Bright Glowing Fireballs per siege engine aimed STRICTLY AT THE OUTER WALL BREACH!
    for (let f = 0; f < 2; f++) {
      const spark = new THREE.Mesh(new THREE.SphereGeometry(1.05, 8, 8), sparkMat);
      siegeGroup.add(spark);
      sparks.push({
        mesh: spark,
        phase: (cIdx * 0.33 + f * 0.5) % 1,
        sx: cx,
        sy: cy + 6.5,
        sz: cz,
        ex: wallHitX + perpX * ((cIdx - 1) * 4.5 + (f - 0.5) * 2.5),
        ey: wallHitY + 3.2,
        ez: wallHitZ + perpZ * ((cIdx - 1) * 4.5 + (f - 0.5) * 2.5),
      });
    }
  }

  // Place a real Kenney 3D Siege Tower & Battering Ram right outside the breach!
  if (glbTower) {
    const st = glbTower.clone(true);
    st.scale.setScalar(4.0);
    const tx = wallHitX - dirX * 9.5 + perpX * 11;
    const tz = wallHitZ - dirZ * 9.5 + perpZ * 11;
    st.position.set(tx, Math.max(1.4, getTerrainHeight(tx, tz, terrainCfg)), tz);
    st.rotation.y = faceAng;
    siegeGroup.add(st);
  }
  if (glbRam) {
    const sr = glbRam.clone(true);
    sr.scale.setScalar(4.2);
    const rx = wallHitX - dirX * 7.5 - perpX * 9.5;
    const rz = wallHitZ - dirZ * 7.5 - perpZ * 9.5;
    sr.position.set(rx, Math.max(1.4, getTerrainHeight(rx, rz, terrainCfg)), rz);
    sr.rotation.y = faceAng;
    siegeGroup.add(sr);
  }

  // Helper to build a crisp heroic-scale soldier (Attacker = Crimson/Gold/White, Defender = Royal Purple/Silver)
  function buildHeroicSoldier(isDefender) {
    const soldier = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 1.85, 7), isDefender ? defTunicMat : tunicMat);
    body.position.y = 0.95;
    body.castShadow = true;
    soldier.add(body);
    const sash = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.5, 0.32, 7), isDefender ? defShieldMat : goldTrimMat);
    sash.position.y = 1.05;
    soldier.add(sash);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.36, 7, 7), isDefender ? ironMat : helmMat);
    head.position.y = 2.15;
    head.castShadow = true;
    soldier.add(head);
    if (!isDefender) {
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.72, 6), helmMat);
      cap.position.set(0, 2.55, -0.08);
      cap.rotation.x = -0.3;
      soldier.add(cap);
    }
    const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.16, 8), isDefender ? defShieldMat : shieldMat);
    shield.rotation.x = Math.PI * 0.5;
    shield.position.set(0.42, 1.2, 0.45);
    soldier.add(shield);
    const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.8, 5), woodMat);
    spear.position.set(-0.42, 1.9, 0.25);
    spear.rotation.x = 0.28;
    soldier.add(spear);
    return soldier;
  }

  // 5c. 4 Attacking Battalions — STOP OUTSIDE INTACT WALLS, CHARGE THROUGH THE BREACH ONCE IT OPENS!
  for (let bIdx = 0; bIdx < 4; bIdx++) {
    const lat = (bIdx - 1.5) * 8.2;
    const batGroup = new THREE.Group();
    const soldiers = [];
    for (let s = 0; s < 8; s++) {
      const row = Math.floor(s / 4);
      const col = s % 4;
      const soldier = buildHeroicSoldier(false);
      if (s === 0 || s === 3) {
        const torch = new THREE.Mesh(new THREE.SphereGeometry(0.28, 6, 6), torchMat);
        torch.position.set(-0.42, 3.6, 0.72);
        soldier.add(torch);
      }
      soldier.position.set((col - 1.5) * 1.85, 0, -row * 2.1);
      batGroup.add(soldier);
      soldiers.push({ mesh: soldier, stepPhase: s * 0.85 + bIdx });
    }
    const bPole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 6.2, 6), goldTrimMat);
    bPole.position.set(0, 3.1, -1.0);
    batGroup.add(bPole);
    const bCloth = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.0, 5, 2), attackerBannerMat);
    bCloth.position.set(1.7, 5.1, -1.0);
    batGroup.add(bCloth);

    batGroup.rotation.y = faceAng;
    siegeGroup.add(batGroup);
    battalions.push({
      group: batGroup,
      soldiers,
      startX: originX + dirX * 7 + perpX * lat,
      startZ: originZ + dirZ * 7 + perpZ * lat,
      // Stop safely OUTSIDE intact wall face (zero wall clipping!)
      wallStopX: wallHitX - dirX * 5.8 + perpX * (lat * 0.65),
      wallStopZ: wallHitZ - dirZ * 5.8 + perpZ * (lat * 0.65),
      // Charge STRAIGHT THROUGH the breached gap once wall collapses!
      breachInX: wallHitX + dirX * 6.5 + perpX * (lat * 0.32),
      breachInZ: wallHitZ + dirZ * 6.5 + perpZ * (lat * 0.32),
      phase: bIdx * 0.22,
    });
  }

  // 5d. 3 Defending Enemy Battalions (Royal Purple/Blue Byzantine Defenders holding the breach!)
  for (let dIdx = 0; dIdx < 3; dIdx++) {
    const lat = (dIdx - 1) * 7.2;
    const defGroup = new THREE.Group();
    const dSoldiers = [];
    for (let s = 0; s < 6; s++) {
      const row = Math.floor(s / 3);
      const col = s % 3;
      const soldier = buildHeroicSoldier(true);
      soldier.position.set((col - 1) * 1.85, 0, -row * 2.0);
      defGroup.add(soldier);
      dSoldiers.push({ mesh: soldier, stepPhase: s * 0.9 + dIdx });
    }
    const dPole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 5.8, 6), defShieldMat);
    dPole.position.set(0, 2.9, -0.8);
    defGroup.add(dPole);
    const dCloth = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.8, 4, 2), defBannerMat);
    dCloth.position.set(1.5, 4.8, -0.8);
    defGroup.add(dCloth);

    const dx = wallHitX + dirX * 4.5 + perpX * lat;
    const dz = wallHitZ + dirZ * 4.5 + perpZ * lat;
    const dy = Math.max(1.5, getTerrainHeight(dx, dz, terrainCfg));
    defGroup.position.set(dx, dy, dz);
    defGroup.rotation.y = faceAng + Math.PI; // Facing OUTWARD against the attackers!
    siegeGroup.add(defGroup);
    defenderBattalions.push({ group: defGroup, soldiers: dSoldiers, baseX: dx, baseY: dy, baseZ: dz });
  }

  // Rising dark battle smoke plumes right at the breached outer wall!
  for (let i = 0; i < 6; i++) {
    const sMat = new THREE.MeshStandardMaterial({
      color: '#3A2C28',
      transparent: true,
      opacity: 0.48,
      flatShading: true,
    });
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(1.9, 0), sMat);
    siegeGroup.add(puff);
    siegeSmokePuffs.push({
      mesh: puff,
      mat: sMat,
      ox: perpX * ((i - 2.5) * 4.2),
      oz: perpZ * ((i - 2.5) * 4.2),
      phase: i / 6,
    });
  }
  simRoot.add(siegeGroup);

  // 6. Waving 3D Era Flag on Citadel
  const flagGroup = new THREE.Group();
  const citadelX = terrainCfg.citadelHill?.x ?? -24;
  const citadelZ = terrainCfg.citadelHill?.z ?? -12;
  const citadelY = getTerrainHeight(citadelX, citadelZ, terrainCfg);
  flagGroup.position.set(citadelX, citadelY + 11.2, citadelZ);

  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.12, 5.2, 6),
    new THREE.MeshStandardMaterial({ color: '#D4A843', metalness: 0.6, roughness: 0.3 })
  );
  pole.position.y = 2.6;
  flagGroup.add(pole);

  const flagGeom = new THREE.PlaneGeometry(3.4, 2.0, 8, 3);
  const flagMat = new THREE.MeshStandardMaterial({
    color: '#B84A39',
    side: THREE.DoubleSide,
    roughness: 0.7,
  });
  const flagMesh = new THREE.Mesh(flagGeom, flagMat);
  flagMesh.position.set(1.75, 4.1, 0);
  flagGroup.add(flagMesh);
  simRoot.add(flagGroup);

  // 7. Winter Snowfall Particles
  const snowCount = 550;
  const snowPositions = new Float32Array(snowCount * 3);
  const snowSeeds = [];
  for (let i = 0; i < snowCount; i++) {
    const sx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const sz = (Math.sin(i * 78.233) * 43758.5453) % 1;
    const sy = (Math.sin(i * 39.425) * 43758.5453) % 1;
    snowSeeds.push({
      x: (sx - 0.5) * 155,
      z: (sz - 0.5) * 155,
      y0: Math.abs(sy) * 70,
      speed: 7 + (i % 5) * 1.4,
    });
  }
  const snowGeom = new THREE.BufferGeometry();
  snowGeom.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
  const snowMat = new THREE.PointsMaterial({
    color: '#F2EFE9',
    size: 0.9,
    transparent: true,
    opacity: 0,
  });
  const snowPoints = new THREE.Points(snowGeom, snowMat);
  simRoot.add(snowPoints);

  // 8. Soaring Daytime Birds / Seagulls
  const birdGroup = new THREE.Group();
  const birds = [];
  const birdMat = new THREE.MeshStandardMaterial({ color: '#F5F2EB', flatShading: true });
  for (let b = 0; b < 10; b++) {
    const bird = new THREE.Group();
    const leftWing = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.35), birdMat);
    leftWing.position.x = -0.45;
    const rightWing = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.35), birdMat);
    rightWing.position.x = 0.45;
    bird.add(leftWing, rightWing);
    birdGroup.add(bird);
    birds.push({
      mesh: bird,
      leftWing,
      rightWing,
      radius: 26 + (b % 4) * 14,
      altitude: 24 + (b % 3) * 6,
      phase: (b / 10) * Math.PI * 2,
      speed: 0.24 + (b % 3) * 0.06,
      cx: ((b % 3) - 1) * 28,
      cz: (((b + 1) % 3) - 1) * 24,
    });
  }
  simRoot.add(birdGroup);

  // 9. Historic Chimney Smoke Wisps (winter & medieval quarters)
  const smokeGroup = new THREE.Group();
  const smokePuffs = [];
  const smokeOrigins = (episode.structures ?? [])
    .filter((s) => ['sandstone-cluster', 'ancient-citadel', 'grid-quarter'].includes(s.type))
    .slice(0, 4);
  for (let i = 0; i < smokeOrigins.length * 2; i++) {
    const src = smokeOrigins[i % smokeOrigins.length];
    const puffMat = new THREE.MeshStandardMaterial({
      color: '#DCD7CE',
      transparent: true,
      opacity: 0.42,
      flatShading: true,
    });
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65, 0), puffMat);
    smokeGroup.add(puff);
    smokePuffs.push({
      mesh: puff,
      mat: puffMat,
      x: src.x + (i % 2 === 0 ? 4 : -5),
      z: src.z + (i % 2 === 0 ? -3 : 4),
      baseY: getTerrainHeight(src.x, src.z, terrainCfg) + 4.8,
      phase: (i * 0.37) % 1,
    });
  }
  simRoot.add(smokeGroup);

  // 10. Subtle High-Altitude Outer-Perimeter Miniature Clouds (NEVER blocks center monument!)
  const cloudGroup = new THREE.Group();
  const clouds = [];
  const cloudMat = new THREE.MeshStandardMaterial({
    color: '#F5F1E8',
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    flatShading: true,
    roughness: 1.0,
  });
  for (let c = 0; c < 10; c++) {
    const cluster = new THREE.Group();
    const puffs = 3 + (c % 2);
    for (let p = 0; p < puffs; p++) {
      const r = 4.2 + ((c + p) % 3) * 1.8;
      const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), cloudMat);
      puff.position.set((p - (puffs - 1) * 0.5) * 5.2, (p % 2) * 1.1, ((p % 3) - 1) * 2.2);
      puff.scale.set(1.45, 0.55, 1.1);
      cluster.add(puff);
    }
    const baseAng = (c / 10) * Math.PI * 2;
    const radius = 140 + (c % 3) * 28;
    const alt = 68 + (c % 3) * 7;
    cluster.position.set(Math.cos(baseAng) * radius, alt, Math.sin(baseAng) * radius);
    cloudGroup.add(cluster);
    clouds.push({ mesh: cluster, baseAng, radius, alt, speed: 0.012 + (c % 3) * 0.004 });
  }
  simRoot.add(cloudGroup);

  // 11. Volcanic Eruption Simulation (Vesuvius / Pompeii: glowing lava crater + towering ash column + falling lava bombs)
  const volcanoGroup = new THREE.Group();
  const volcanoPuffs = [];
  const lavaBombs = [];
  const vHillX = terrainCfg.volcanoPos?.x ?? (terrainCfg.citadelHill?.x ?? -68);
  const vHillZ = terrainCfg.volcanoPos?.z ?? (terrainCfg.citadelHill?.z ?? -58);
  const vHillY = Math.max(8.0, getTerrainHeight(vHillX, vHillZ, terrainCfg));

  const lavaGlowMat = new THREE.MeshStandardMaterial({
    color: '#FF5A1F',
    emissive: '#FF3300',
    emissiveIntensity: 3.4,
    flatShading: true,
  });
  const craterGlow = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 8.2, 2.4, 10), lavaGlowMat);
  craterGlow.position.set(vHillX, vHillY + 0.6, vHillZ);
  volcanoGroup.add(craterGlow);

  for (let i = 0; i < 14; i++) {
    const ashMat = new THREE.MeshStandardMaterial({
      color: i < 4 ? '#52342A' : '#2E2B2A',
      emissive: i < 4 ? '#AA2E10' : '#000000',
      emissiveIntensity: i < 4 ? 0.55 : 0,
      transparent: true,
      opacity: 0.72,
      flatShading: true,
    });
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(3.0, 1), ashMat);
    volcanoGroup.add(puff);
    volcanoPuffs.push({
      mesh: puff,
      mat: ashMat,
      phase: i / 14,
      spreadAng: (i / 14) * Math.PI * 2,
    });
  }

  for (let i = 0; i < 12; i++) {
    const bomb = new THREE.Mesh(new THREE.SphereGeometry(0.68, 6, 6), lavaGlowMat);
    volcanoGroup.add(bomb);
    const a = (i / 12) * Math.PI * 2 + 0.3;
    const dist = 28 + (i % 4) * 18;
    lavaBombs.push({
      mesh: bomb,
      phase: (i * 0.23) % 1,
      ex: vHillX + Math.cos(a) * dist,
      ez: vHillZ + Math.sin(a) * dist,
    });
  }
  volcanoGroup.visible = false;
  simRoot.add(volcanoGroup);

  const roadPaths = world?.roadPaths || [];

  return {
    simRoot,
    riverAmp,
    riverFreq,
    terrainCfg,
    isIstanbul,
    isCoastalBay,
    hasWater,
    bridgeX,
    bridgeZ,
    bridgeLen,
    ships,
    trainGroup,
    locoGroup,
    steamPuffs,
    caravanGroup,
    caravanOrbs,
    trafficGroup,
    trafficCars,
    siegeGroup,
    sparks,
    catapults,
    battalions,
    defenderBattalions,
    breachAtNode,
    siegeSmokePuffs,
    siegeTargetX: wallHitX,
    siegeTargetY: wallHitY,
    siegeTargetZ: wallHitZ,
    flagGroup,
    flagMesh,
    flagMat,
    snowPoints,
    snowGeom,
    snowMat,
    snowSeeds,
    birdGroup,
    birds,
    smokeGroup,
    smokePuffs,
    cloudGroup,
    clouds,
    volcanoGroup,
    volcanoPuffs,
    lavaBombs,
    vHillX,
    vHillY,
    vHillZ,
    roadPaths,
  };
}

export function updateLivingSimulations(sims, timeSec, activeNode, snowAmount, nodeProgress = 0) {
  const activeSet = new Set(activeNode?.simulations ?? []);
  const eraSfx = activeNode?.sfx ?? 'ancient';

  // 1. Era-Evolving River / Bosphorus / Coastal Fleet (ONLY when geography actually has water!)
  const showShips = sims.hasWater && activeSet.has('river-ships');
  const isModern = eraSfx === 'modern';
  const isIndustrial = eraSfx === 'industrial';

  for (const s of sims.ships) {
    s.mesh.visible = showShips;
    if (!showShips) continue;
    s.galley.visible = !isIndustrial && !isModern;
    s.ferry.visible = isIndustrial;
    s.modern.visible = isModern;

    const t = ((timeSec * 0.04 + s.phase) % 1);
    if (sims.isCoastalBay) {
      const coastOffset = sims.terrainCfg.coastOffset ?? 78;
      const xSpan = 220;
      const x = s.dir > 0 ? -110 + t * xSpan : 110 - t * xSpan;
      const z = coastOffset + 26 + s.phase * 45 + Math.sin(x * 0.02) * 8;
      s.mesh.position.set(x, -0.22 + Math.sin(timeSec * 3 + s.phase * 10) * 0.08, z);
      s.mesh.rotation.y = s.dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    } else {
      const zSpan = sims.isIstanbul ? 300 : 136;
      const zStart = sims.isIstanbul ? -170 : -68;
      const z = s.dir > 0 ? zStart + t * zSpan : zStart + zSpan - t * zSpan;
      const x = sims.isIstanbul
        ? getBosphorusCenterX(z) + s.dir * 4.5
        : Math.sin(z * sims.riverFreq) * sims.riverAmp + s.dir * 1.25;
      const dx = sims.isIstanbul
        ? (getBosphorusCenterX(z + 1) - getBosphorusCenterX(z - 1)) * 0.5
        : Math.cos(z * sims.riverFreq) * sims.riverFreq * sims.riverAmp;
      s.mesh.position.set(x, -0.22 + Math.sin(timeSec * 3 + s.phase * 10) * 0.08, z);
      s.mesh.rotation.y = Math.atan2(dx * s.dir, s.dir);
    }
  }

  // 2. Steam Train
  const showTrain = activeSet.has('steam-train');
  sims.trainGroup.visible = showTrain;
  if (showTrain) {
    const t = (timeSec * 0.07) % 1;
    const railX = sims.isIstanbul ? 72 : 30;
    const z = sims.isIstanbul ? -50 + t * 135 : -60 + t * 120;
    const y = getTerrainHeight(railX, z, sims.terrainCfg);
    sims.locoGroup.position.set(railX, Math.max(0.6, y + 0.25), z);
    for (const p of sims.steamPuffs) {
      const life = (timeSec * 0.9 + p.offset) % 1;
      p.mesh.position.set(
        Math.sin(life * 5) * 0.4,
        2.7 + life * 4.5,
        1.3 - life * 3.8
      );
      p.mesh.scale.setScalar(0.5 + life * 1.4);
    }
  }

  // Helper to sample exact 3D point along a city road polyline
  function sampleRoadPath(poly, u) {
    const idxF = u * (poly.length - 1);
    const i0 = Math.min(poly.length - 2, Math.max(0, Math.floor(idxF)));
    const frac = idxF - i0;
    const p0 = poly[i0];
    const p1 = poly[i0 + 1];
    return {
      x: p0.x + (p1.x - p0.x) * frac,
      y: p0.y + (p1.y - p0.y) * frac,
      z: p0.z + (p1.z - p0.z) * frac,
      ang: Math.atan2(p1.x - p0.x, p1.z - p0.z),
    };
  }

  // 3. Trade Caravan Golden Lights (follows actual city roads!)
  const showCaravan = activeSet.has('trade-caravan-lights');
  sims.caravanGroup.visible = showCaravan;
  if (showCaravan) {
    const roads = sims.roadPaths || [];
    for (let i = 0; i < sims.caravanOrbs.length; i++) {
      const c = sims.caravanOrbs[i];
      const u = (timeSec * 0.08 + c.phase) % 1;
      if (roads.length > 0) {
        const pt = sampleRoadPath(roads[i % roads.length].points, u);
        c.mesh.position.set(pt.x, pt.y + 0.65, pt.z);
      } else {
        const x = -58 + u * 116;
        const z = 18 + Math.sin(x * 0.06) * 8;
        const y = getTerrainHeight(x, z, sims.terrainCfg);
        c.mesh.position.set(x, Math.max(0.8, y + 1.0), z);
      }
    }
  }

  // 4. Modern Bridge & City Street Night Traffic Lights (follows real road network!)
  sims.trafficGroup.visible = isModern;
  if (isModern) {
    const bridgeBaseY = getTerrainHeight(sims.bridgeX, sims.bridgeZ, sims.terrainCfg);
    const deckWorldY = bridgeBaseY + 6.05;
    const roads = sims.roadPaths || [];
    for (let i = 0; i < sims.trafficCars.length; i++) {
      const car = sims.trafficCars[i];
      const u = (timeSec * 0.22 + car.phase) % 1;
      if (car.mode === 'bridge') {
        const span = sims.bridgeLen * 0.96;
        const x = sims.bridgeX + (car.dir > 0 ? -span * 0.5 + u * span : span * 0.5 - u * span);
        car.mesh.position.set(x, deckWorldY, sims.bridgeZ + car.laneOffset);
        car.mesh.rotation.y = 0;
      } else if (roads.length > 0) {
        const poly = roads[i % roads.length].points;
        const pt = sampleRoadPath(poly, car.dir > 0 ? u : 1 - u);
        car.mesh.position.set(pt.x, pt.y + 0.35, pt.z);
        car.mesh.rotation.y = pt.ang + Math.PI * 0.5;
      } else {
        const z = car.dir > 0 ? -48 + u * 84 : 36 - u * 84;
        const x = car.dir > 0 ? -24 : 36;
        const y = getTerrainHeight(x, z, sims.terrainCfg);
        car.mesh.position.set(x, Math.max(1.2, y + 0.6), z);
        car.mesh.rotation.y = Math.PI * 0.5;
      }
    }
  }

  // 5. Realistic Siege Battle: Kenney GLB Catapults/Trebuchets -> Outer Wall, Attackers vs Defenders & Real Breach Charge!
  const showSiege = activeSet.has('siege-cannon-sparks');
  sims.siegeGroup.visible = showSiege;
  if (showSiege) {
    const isBreached = nodeProgress >= (sims.breachAtNode ?? 99);

    // Subtle firing recoil on GLB siege engines (or swinging arm on fallback)
    for (const cat of sims.catapults || []) {
      const cycle = (timeSec * 0.58 + cat.phase) % 1;
      if (cat.armPivot) {
        const armAngle = cycle < 0.75
          ? -0.2 - (cycle / 0.75) * 0.65
          : cycle < 0.88
            ? -0.85 + ((cycle - 0.75) / 0.13) * 1.45
            : 0.6 - ((cycle - 0.88) / 0.12) * 0.8;
        cat.armPivot.rotation.x = armAngle;
      } else {
        const recoil = cycle > 0.78 && cycle < 0.92 ? Math.sin(((cycle - 0.78) / 0.14) * Math.PI) * 0.12 : 0;
        cat.group.rotation.x = -recoil;
      }
    }

    // Parabolic fireball arcs aimed STRICTLY AT THE OUTER WALL!
    for (const sp of sims.sparks) {
      const u = (timeSec * 0.58 + sp.phase) % 1;
      const x = sp.sx + (sp.ex - sp.sx) * u;
      const z = sp.sz + (sp.ez - sp.sz) * u;
      const baseH = sp.sy + (sp.ey - sp.sy) * u;
      const y = baseH + Math.sin(u * Math.PI) * 18;
      sp.mesh.position.set(x, y, z);
      sp.mesh.scale.setScalar(0.75 + Math.sin(u * Math.PI) * 0.95);
    }

    // Attacking battalions: STOP OUTSIDE intact walls (zero clipping!), CHARGE THROUGH THE BREACH once opened!
    for (const bat of sims.battalions || []) {
      let bx, bz;
      if (!isBreached) {
        const adv = Math.min(1, ((timeSec * 0.11 + bat.phase) % 1) * 1.15);
        bx = bat.startX + (bat.wallStopX - bat.startX) * adv;
        bz = bat.startZ + (bat.wallStopZ - bat.startZ) * adv;
      } else {
        const chargeT = Math.min(1, (nodeProgress - (sims.breachAtNode ?? 4)) / 0.75);
        bx = bat.wallStopX + (bat.breachInX - bat.wallStopX) * chargeT;
        bz = bat.wallStopZ + (bat.breachInZ - bat.wallStopZ) * chargeT;
      }
      const by = Math.max(1.2, getTerrainHeight(bx, bz, sims.terrainCfg));
      bat.group.position.set(bx, by, bz);
      for (const s of bat.soldiers) {
        s.mesh.position.y = Math.abs(Math.sin(timeSec * 9.0 + s.stepPhase)) * 0.28;
      }
    }

    // Defending Byzantine battalions clashing inside/behind the breach
    for (const def of sims.defenderBattalions || []) {
      for (const s of def.soldiers) {
        s.mesh.position.y = Math.abs(Math.sin(timeSec * 7.8 + s.stepPhase)) * 0.22;
      }
    }

    // Battle smoke plumes rising directly from the breached outer wall!
    for (const p of sims.siegeSmokePuffs || []) {
      const life = (timeSec * 0.34 + p.phase) % 1;
      p.mesh.position.set(
        sims.siegeTargetX + p.ox + Math.sin(life * 4 + p.phase * 6) * 2.0,
        sims.siegeTargetY + 3.2 + life * 16.0,
        sims.siegeTargetZ + p.oz + life * 2.5
      );
      p.mesh.scale.setScalar(0.85 + life * 2.5);
      p.mat.opacity = Math.sin(life * Math.PI) * 0.48;
    }
  }

  // 6. Waving 3D Flag
  const flagColor = activeNode?.flagColor ?? '#B84A39';
  sims.flagMat.color.set(flagColor);
  const posAttr = sims.flagMesh.geometry.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const wave = Math.sin(x * 2.1 - timeSec * 5.2) * 0.22 * ((x + 1.7) / 3.4);
    posAttr.setZ(i, wave);
  }
  posAttr.needsUpdate = true;

  // 7. Winter Snowfall
  sims.snowPoints.visible = snowAmount > 0.02;
  if (sims.snowPoints.visible) {
    sims.snowMat.opacity = snowAmount * 0.85;
    const arr = sims.snowGeom.attributes.position.array;
    for (let i = 0; i < sims.snowSeeds.length; i++) {
      const s = sims.snowSeeds[i];
      const y = ((s.y0 - timeSec * s.speed) % 70 + 70) % 70;
      arr[i * 3] = s.x + Math.sin(timeSec * 1.4 + i) * 1.8;
      arr[i * 3 + 1] = y;
      arr[i * 3 + 2] = s.z + Math.cos(timeSec * 1.1 + i) * 1.4;
    }
    sims.snowGeom.attributes.position.needsUpdate = true;
  }

  // 8. Soaring Daytime Birds
  const isDayOrDawn = !isModern && snowAmount < 0.3;
  if (sims.birdGroup) {
    sims.birdGroup.visible = isDayOrDawn;
    if (isDayOrDawn) {
      for (const b of sims.birds) {
        const a = timeSec * b.speed + b.phase;
        const bx = b.cx + Math.cos(a) * b.radius;
        const bz = b.cz + Math.sin(a) * b.radius;
        b.mesh.position.set(bx, b.altitude + Math.sin(timeSec * 1.6 + b.phase) * 1.4, bz);
        b.mesh.rotation.y = -a;
        const flap = Math.sin(timeSec * 7.5 + b.phase * 4) * 0.48;
        b.leftWing.rotation.z = flap;
        b.rightWing.rotation.z = -flap;
      }
    }
  }

  // 9. Subtle Historic Chimney Smoke
  if (sims.smokeGroup) {
    const showSmoke = eraSfx === 'medieval' || snowAmount > 0.2;
    sims.smokeGroup.visible = showSmoke;
    if (showSmoke) {
      for (const p of sims.smokePuffs) {
        const life = (timeSec * 0.25 + p.phase) % 1;
        p.mesh.position.set(p.x + Math.sin(life * 4 + p.phase * 6) * 1.4, p.baseY + life * 9.5, p.z + life * 2.2);
        p.mesh.scale.setScalar(0.55 + life * 1.5);
        p.mat.opacity = Math.sin(life * Math.PI) * 0.38;
      }
    }
  }

  // 10. Subtle Outer-Perimeter Miniature Clouds (gentle drift, never obscures center)
  if (sims.cloudGroup) {
    sims.cloudGroup.visible = !isModern;
    if (!isModern) {
      for (const c of sims.clouds || []) {
        const a = c.baseAng + timeSec * c.speed;
        c.mesh.position.set(Math.cos(a) * c.radius, c.alt + Math.sin(timeSec * 0.4 + c.baseAng) * 0.8, Math.sin(a) * c.radius);
      }
    }
  }

  // 11. Volcanic Eruption (Vesuvius / Pompeii: rising Plinian ash column + glowing lava bombs)
  const showVolcano = activeSet.has('volcano-eruption');
  if (sims.volcanoGroup) {
    sims.volcanoGroup.visible = showVolcano;
    if (showVolcano) {
      for (const p of sims.volcanoPuffs || []) {
        const life = (timeSec * 0.28 + p.phase) % 1;
        const spread = life * life * 26;
        p.mesh.position.set(
          sims.vHillX + Math.cos(p.spreadAng + timeSec * 0.2) * spread + life * 10,
          sims.vHillY + 2 + life * 48,
          sims.vHillZ + Math.sin(p.spreadAng + timeSec * 0.2) * spread + life * 8
        );
        p.mesh.scale.setScalar(0.9 + life * 3.8);
        p.mat.opacity = Math.sin(life * Math.PI) * 0.78;
      }
      for (const b of sims.lavaBombs || []) {
        const u = (timeSec * 0.65 + b.phase) % 1;
        const x = sims.vHillX + (b.ex - sims.vHillX) * u;
        const z = sims.vHillZ + (b.ez - sims.vHillZ) * u;
        const y = sims.vHillY + 3 + Math.sin(u * Math.PI) * 28 - u * 16;
        b.mesh.position.set(x, Math.max(1.5, y), z);
        b.mesh.scale.setScalar(0.65 + Math.sin(u * Math.PI) * 0.9);
      }
    }
  }
}
