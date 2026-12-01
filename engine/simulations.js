import * as THREE from 'three';
import { getTerrainHeight, getBosphorusCenterX, terrainHasWater } from './world-builder.js';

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

export function buildLivingSimulations(scene, episode, world = null) {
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

  // 5. Realistic Siege Battle: Working Wooden Catapults + Fireball Arcs + Marching Armies & War Banners!
  const siegeGroup = new THREE.Group();
  const sparks = [];
  const catapults = [];
  const battalions = [];
  const siegeSmokePuffs = [];

  const targetX = terrainCfg.citadelHill?.x ?? -24;
  const targetZ = terrainCfg.citadelHill?.z ?? -12;
  const targetY = Math.max(2.0, getTerrainHeight(targetX, targetZ, terrainCfg));

  const sparkMat = new THREE.MeshStandardMaterial({
    color: '#FF9838',
    emissive: '#FF451A',
    emissiveIntensity: 3.0,
  });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#6E4A2E', flatShading: true, roughness: 0.9 });
  const ironMat = new THREE.MeshStandardMaterial({ color: '#3B3F46', flatShading: true, metalness: 0.5, roughness: 0.5 });
  const armorMat = new THREE.MeshStandardMaterial({ color: '#4A525E', flatShading: true, metalness: 0.45 });
  const shieldMat = new THREE.MeshStandardMaterial({ color: '#B5382B', flatShading: true });
  const torchMat = new THREE.MeshStandardMaterial({ color: '#FFD875', emissive: '#FF7722', emissiveIntensity: 2.6 });
  const attackerBannerMat = new THREE.MeshStandardMaterial({ color: '#C82828', side: THREE.DoubleSide, roughness: 0.65 });

  // Place 3 working wooden catapults + 3 marching infantry battalions on dry ground facing the citadel
  const siegeAngles = [0.25, 0.95, -0.45];
  for (let cIdx = 0; cIdx < 3; cIdx++) {
    const ang = siegeAngles[cIdx];
    let dist = 48 + cIdx * 7;
    let cx = targetX + Math.cos(ang) * dist;
    let cz = targetZ + Math.sin(ang) * dist;
    // Ensure catapult sits on dry land (flip angle if it hits water)
    if (getTerrainHeight(cx, cz, terrainCfg) < 1.2) {
      cx = targetX - Math.cos(ang) * dist;
      cz = targetZ - Math.sin(ang) * dist;
    }
    const cy = Math.max(1.5, getTerrainHeight(cx, cz, terrainCfg));
    const faceAng = Math.atan2(targetX - cx, targetZ - cz);

    // Build miniature 3D Wooden Catapult (Mancınık)
    const cat = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.7, 3.6), woodMat);
    frame.position.y = 0.65;
    frame.castShadow = true;
    cat.add(frame);
    for (const wx of [-1.25, 1.25]) {
      for (const wz of [-1.2, 1.2]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.25, 7), ironMat);
        wheel.rotation.z = Math.PI * 0.5;
        wheel.position.set(wx, 0.45, wz);
        cat.add(wheel);
      }
    }
    const crossBar = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.6, 0.45), woodMat);
    crossBar.position.set(0, 1.4, 0.6);
    cat.add(crossBar);

    const armPivot = new THREE.Group();
    armPivot.position.set(0, 1.1, -0.2);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 3.8), woodMat);
    arm.position.set(0, 0.6, -1.5);
    armPivot.add(arm);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.32, 0.4, 7), ironMat);
    cup.position.set(0, 0.85, -3.2);
    armPivot.add(cup);
    cat.add(armPivot);

    cat.position.set(cx, cy, cz);
    cat.rotation.y = faceAng;
    siegeGroup.add(cat);
    catapults.push({ group: cat, armPivot, phase: cIdx * 0.33, x: cx, y: cy, z: cz });

    // 2 Fireballs per catapult arcing cleanly into the besieged walls
    for (let f = 0; f < 2; f++) {
      const spark = new THREE.Mesh(new THREE.SphereGeometry(0.62, 7, 7), sparkMat);
      siegeGroup.add(spark);
      sparks.push({
        mesh: spark,
        phase: (cIdx * 0.33 + f * 0.5) % 1,
        sx: cx,
        sy: cy + 3.2,
        sz: cz,
        ex: targetX + (f - 0.5) * 8,
        ey: targetY + 4.5,
        ez: targetZ + (cIdx - 1) * 5,
      });
    }

    // Marching Besieging Army Battalion (8 armored soldiers + shields + spears + torches + crimson war banner)
    const batGroup = new THREE.Group();
    const soldiers = [];
    for (let s = 0; s < 8; s++) {
      const row = Math.floor(s / 4);
      const col = s % 4;
      const soldier = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 1.05, 6), armorMat);
      body.position.y = 0.55;
      body.castShadow = true;
      soldier.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 6), ironMat);
      head.position.y = 1.25;
      soldier.add(head);
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.65, 0.12), shieldMat);
      shield.position.set(0.22, 0.68, 0.28);
      soldier.add(shield);
      const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 5), woodMat);
      spear.position.set(-0.22, 1.15, 0.15);
      spear.rotation.x = 0.25;
      soldier.add(spear);
      if (s === 0 || s === 3) {
        const torch = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 6), torchMat);
        torch.position.set(-0.22, 2.2, 0.4);
        soldier.add(torch);
      }
      soldier.position.set((col - 1.5) * 1.45, 0, -row * 1.65);
      batGroup.add(soldier);
      soldiers.push({ mesh: soldier, stepPhase: s * 0.8 });
    }
    // Attacking army war banner
    const bPole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.6, 5), woodMat);
    bPole.position.set(0, 1.8, -0.8);
    batGroup.add(bPole);
    const bCloth = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.1, 4, 2), attackerBannerMat);
    bCloth.position.set(0.9, 3.1, -0.8);
    batGroup.add(bCloth);

    batGroup.rotation.y = faceAng;
    siegeGroup.add(batGroup);
    battalions.push({
      group: batGroup,
      soldiers,
      startX: cx + Math.cos(ang) * 10,
      startZ: cz + Math.sin(ang) * 10,
      endX: targetX + (cx - targetX) * 0.42,
      endZ: targetZ + (cz - targetZ) * 0.42,
      phase: cIdx * 0.28,
    });
  }

  // Rising dark battle smoke plumes around besieged citadel
  for (let i = 0; i < 6; i++) {
    const sMat = new THREE.MeshStandardMaterial({
      color: '#3A2C28',
      transparent: true,
      opacity: 0.45,
      flatShading: true,
    });
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(1.5, 0), sMat);
    siegeGroup.add(puff);
    siegeSmokePuffs.push({
      mesh: puff,
      mat: sMat,
      ox: (i - 2.5) * 4.5,
      oz: ((i % 3) - 1) * 4.5,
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
    opacity: 0.34,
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
    const radius = 115 + (c % 3) * 26;
    const alt = 48 + (c % 3) * 6;
    cluster.position.set(Math.cos(baseAng) * radius, alt, Math.sin(baseAng) * radius);
    cloudGroup.add(cluster);
    clouds.push({ mesh: cluster, baseAng, radius, alt, speed: 0.012 + (c % 3) * 0.004 });
  }
  simRoot.add(cloudGroup);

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
    siegeSmokePuffs,
    siegeTargetX: targetX,
    siegeTargetY: targetY,
    siegeTargetZ: targetZ,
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
    roadPaths,
  };
}

export function updateLivingSimulations(sims, timeSec, activeNode, snowAmount) {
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

  // 5. Realistic Siege Battle: Working Catapults, Fireball Arcs, Marching Armies & Battle Smoke
  const showSiege = activeSet.has('siege-cannon-sparks');
  sims.siegeGroup.visible = showSiege;
  if (showSiege) {
    // Animate catapult swinging throwing arms
    for (const cat of sims.catapults || []) {
      const cycle = (timeSec * 0.58 + cat.phase) % 1;
      // Pull back smoothly 0..0.75, then snap forward 0.75..0.88 to launch!
      const armAngle = cycle < 0.75
        ? -0.2 - (cycle / 0.75) * 0.65
        : cycle < 0.88
          ? -0.85 + ((cycle - 0.75) / 0.13) * 1.45
          : 0.6 - ((cycle - 0.88) / 0.12) * 0.8;
      cat.armPivot.rotation.x = armAngle;
    }

    // Parabolic fireball arcs from catapults to citadel walls
    for (const sp of sims.sparks) {
      const u = (timeSec * 0.58 + sp.phase) % 1;
      const x = sp.sx + (sp.ex - sp.sx) * u;
      const z = sp.sz + (sp.ez - sp.sz) * u;
      const baseH = sp.sy + (sp.ey - sp.sy) * u;
      const y = baseH + Math.sin(u * Math.PI) * 20;
      sp.mesh.position.set(x, y, z);
      sp.mesh.scale.setScalar(0.75 + Math.sin(u * Math.PI) * 0.95);
    }

    // Marching infantry battalions advancing steadily toward the walls
    for (const bat of sims.battalions || []) {
      const adv = (timeSec * 0.09 + bat.phase) % 1;
      const bx = bat.startX + (bat.endX - bat.startX) * adv;
      const bz = bat.startZ + (bat.endZ - bat.startZ) * adv;
      const by = Math.max(1.2, getTerrainHeight(bx, bz, sims.terrainCfg));
      bat.group.position.set(bx, by, bz);
      for (const s of bat.soldiers) {
        s.mesh.position.y = Math.abs(Math.sin(timeSec * 8.5 + s.stepPhase)) * 0.24;
      }
    }

    // Battle smoke plumes rising around besieged citadel
    for (const p of sims.siegeSmokePuffs || []) {
      const life = (timeSec * 0.34 + p.phase) % 1;
      p.mesh.position.set(
        sims.siegeTargetX + p.ox + Math.sin(life * 4 + p.phase * 6) * 2.2,
        sims.siegeTargetY + 3.5 + life * 16.0,
        sims.siegeTargetZ + p.oz + life * 3.0
      );
      p.mesh.scale.setScalar(0.8 + life * 2.4);
      p.mat.opacity = Math.sin(life * Math.PI) * 0.44;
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
}
