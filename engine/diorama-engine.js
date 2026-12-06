import * as THREE from 'three';
import {
  prepareTerrainAndSnapStructures,
  buildTerrainAndWater,
  buildArchitectureAndEffects,
  updateWorldForNodeProgress,
} from './world-builder.js';
import {
  buildLivingSimulations,
  updateLivingSimulations,
} from './simulations.js';
import { HudController } from './hud-controller.js';

const WIDTH = 1080;
const HEIGHT = 1920;

const WEATHER_PRESETS = {
  'golden-dawn': {
    sky: '#E6B98A',
    fog: '#D8AE83',
    sunColor: '#FFD199',
    sunIntensity: 2.3,
    sunPos: [55, 28, 42],
    hemiSky: '#FFE5C4',
    hemiGround: '#594C38',
    hemiIntensity: 0.95,
    night: 0.08,
    snow: 0,
  },
  'bright-noon': {
    sky: '#B8CDD4',
    fog: '#B5C8CE',
    sunColor: '#FFF7E8',
    sunIntensity: 2.55,
    sunPos: [38, 68, 34],
    hemiSky: '#E6F2F7',
    hemiGround: '#6B6A50',
    hemiIntensity: 1.1,
    night: 0,
    snow: 0,
  },
  'crimson-siege-dusk': {
    sky: '#5C2C2A',
    fog: '#68342F',
    sunColor: '#FF6B42',
    sunIntensity: 2.2,
    sunPos: [-52, 18, 38],
    hemiSky: '#B8533E',
    hemiGround: '#2A1D1B',
    hemiIntensity: 0.78,
    night: 0.45,
    snow: 0,
  },
  'winter-snow': {
    sky: '#9CAAB5',
    fog: '#A6B4BE',
    sunColor: '#E3EEFA',
    sunIntensity: 1.85,
    sunPos: [30, 44, -40],
    hemiSky: '#DCE8F2',
    hemiGround: '#6C7378',
    hemiIntensity: 1.15,
    night: 0.12,
    snow: 1,
  },
  'modern-twilight-city-lights': {
    sky: '#1E2D45',
    fog: '#23344D',
    sunColor: '#8FB4E6',
    sunIntensity: 1.38,
    sunPos: [-40, 26, -45],
    hemiSky: '#4A6894',
    hemiGround: '#1E2632',
    hemiIntensity: 0.92,
    night: 1.0,
    snow: 0,
  },
};

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function scaleToCameraDistance(scaleMeters, isWideWorld = false) {
  if (isWideWorld) {
    if (scaleMeters <= 100) return 118;
    if (scaleMeters <= 200) return 198;
    return 305;
  }
  if (scaleMeters <= 100) return 72;
  if (scaleMeters <= 200) return 112;
  return 158;
}

function fitStageToWindow() {
  const stage = document.getElementById('stage');
  const params = new URLSearchParams(window.location.search);
  if (params.get('render') === '1') {
    if (params.get('cloud') === '1') {
      // Render 1080x1920 stage cleanly at 720x1280 (0.6667x) for 2.25x faster SwiftShader CPU WebGL,
      // then FFmpeg Lanczos-upscales back to crisp 1080x1920.
      // Pin position:fixed + flexShrink:0 so flexbox NEVER shrinks 1080px to 720px before scaling!
      stage.style.position = 'fixed';
      stage.style.top = '0';
      stage.style.left = '0';
      stage.style.flexShrink = '0';
      stage.style.width = `${WIDTH}px`;
      stage.style.height = `${HEIGHT}px`;
      stage.style.transformOrigin = 'top left';
      stage.style.transform = 'scale(0.6666667)';
      document.body.style.alignItems = 'flex-start';
      document.body.style.justifyContent = 'flex-start';
    } else {
      stage.style.transform = 'none';
    }
    return;
  }
  const scale = Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT) * 0.94;
  stage.style.transform = `scale(${scale.toFixed(4)})`;
}

async function init() {
  fitStageToWindow();
  window.addEventListener('resize', fitStageToWindow);

  const params = new URLSearchParams(window.location.search);
  const episodeSlug = params.get('episode') || 'demo-diorama';
  const lang = params.get('lang') === 'en' ? 'en' : 'tr';
  const isRenderMode = params.get('render') === '1';
  const timingUrl = params.get('timing') || `/output/${encodeURIComponent(episodeSlug)}/timing-${lang}.json`;

  const [episodeRes, brandRes, timingRes] = await Promise.all([
    fetch(`/episodes/${episodeSlug}.json`),
    fetch('/config/brand.json'),
    fetch(timingUrl).catch(() => null),
  ]);
  if (!episodeRes.ok) {
    throw new Error(`Episode JSON not found: /episodes/${episodeSlug}.json`);
  }
  const episode = await episodeRes.json();
  const brand = brandRes.ok ? await brandRes.json() : {};
  const timing = timingRes && timingRes.ok ? await timingRes.json().catch(() => null) : null;

  // Apply voice-locked dynamic timings if present so HUD subtitles, 3D animations & TTS match 1:1
  if (timing && Array.isArray(timing.nodeDurations) && timing.nodeDurations.length === episode.nodes.length) {
    if (typeof timing.rewindHookSec === 'number') episode.rewindHookSec = timing.rewindHookSec;
    for (let i = 0; i < episode.nodes.length; i++) {
      episode.nodes[i].durationSec = timing.nodeDurations[i];
    }
    if (typeof timing.splitWipeDurationSec === 'number') episode.splitWipeDurationSec = timing.splitWipeDurationSec;
    if (typeof timing.outroDurationSec === 'number') episode.outroDurationSec = timing.outroDurationSec;
  }

  // Compute cumulative timeline schedule (with optional opening time-rewind hook v3 #1)
  const nodes = episode.nodes;
  const rewindHookSec = episode.rewindHookSec ?? 0;
  let cursor = rewindHookSec;
  const schedule = nodes.map((n, idx) => {
    const dur = n.durationSec ?? 7.5;
    const entry = { index: idx, start: cursor, end: cursor + dur, duration: dur, node: n };
    cursor += dur;
    return entry;
  });

  const timelineEndSec = cursor;
  const splitWipeDur = episode.splitWipeDurationSec ?? 4.5;
  const outroDur = episode.outroDurationSec ?? 4.5;
  const splitStartSec = timelineEndSec;
  const splitEndSec = splitStartSec + splitWipeDur;
  const totalDurationSec = splitEndSec + outroDur;

  const isCloudCpu = params.get('cloud') === '1';

  // Three.js Renderer
  const canvas = document.getElementById('diorama-canvas');
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !isCloudCpu,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setSize(WIDTH, HEIGHT, false);
  renderer.setPixelRatio(1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = isCloudCpu ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const isWideWorld = (episode.terrain?.size ?? 240) >= 400;

  const scene = new THREE.Scene();
  const skyColor = new THREE.Color('#E6B98A');
  scene.background = skyColor;
  scene.fog = new THREE.FogExp2('#D8AE83', isWideWorld ? 0.00105 : 0.0024);

  // Camera (isometric-feel narrow FOV virtual drone)
  const camera = new THREE.PerspectiveCamera(34, WIDTH / HEIGHT, 1, isWideWorld ? 1600 : 650);

  // Lighting
  const hemiLight = new THREE.HemisphereLight('#FFE5C4', '#594C38', 0.95);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight('#FFD199', 2.3);
  sunLight.position.set(55, 28, 42);
  sunLight.castShadow = true;
  const shadowSize = isCloudCpu ? 1024 : 2048;
  sunLight.shadow.mapSize.width = shadowSize;
  sunLight.shadow.mapSize.height = shadowSize;
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = isWideWorld ? 680 : 220;
  const d = isWideWorld ? 240 : 88;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  // Subtle non-shadow-casting Rim/Back Light to sculpt miniature edges cleanly without double shadows
  const rimLight = new THREE.DirectionalLight('#D8E6FF', 0.58);
  rimLight.position.set(-55, 34, -48);
  rimLight.castShadow = false;
  scene.add(rimLight);

  // Snap any coastal structures onto safe dry land & register flat monument plateaus FIRST
  prepareTerrainAndSnapStructures(episode);

  // Build World, Architecture & Living Simulations (await Kenney CC0 GLB siege models!)
  const { waterMesh } = buildTerrainAndWater(scene, episode.terrain);
  const world = buildArchitectureAndEffects(scene, episode);
  const sims = await buildLivingSimulations(scene, episode, world);
  const hud = new HudController(episode, brand, lang, timing);

  // Reusable colors for smooth lighting interpolation
  const tmpSkyA = new THREE.Color();
  const tmpSkyB = new THREE.Color();
  const tmpFogA = new THREE.Color();
  const tmpFogB = new THREE.Color();
  const tmpSunA = new THREE.Color();
  const tmpSunB = new THREE.Color();
  const tmpHemiSkyA = new THREE.Color();
  const tmpHemiSkyB = new THREE.Color();
  const tmpHemiGndA = new THREE.Color();
  const tmpHemiGndB = new THREE.Color();

  function applyAtmosphere(presetAName, presetBName, blend) {
    const a = WEATHER_PRESETS[presetAName] ?? WEATHER_PRESETS['bright-noon'];
    const b = WEATHER_PRESETS[presetBName] ?? a;

    tmpSkyA.set(a.sky);
    tmpSkyB.set(b.sky);
    scene.background.copy(tmpSkyA).lerp(tmpSkyB, blend);

    tmpFogA.set(a.fog);
    tmpFogB.set(b.fog);
    scene.fog.color.copy(tmpFogA).lerp(tmpFogB, blend);

    tmpSunA.set(a.sunColor);
    tmpSunB.set(b.sunColor);
    sunLight.color.copy(tmpSunA).lerp(tmpSunB, blend);
    sunLight.intensity = lerp(a.sunIntensity, b.sunIntensity, blend);
    sunLight.position.set(
      lerp(a.sunPos[0], b.sunPos[0], blend),
      lerp(a.sunPos[1], b.sunPos[1], blend),
      lerp(a.sunPos[2], b.sunPos[2], blend)
    );

    // Keep rimLight strictly opposite sunLight for crisp physical miniature edge separation
    rimLight.position.set(-sunLight.position.x * 0.9, 32, -sunLight.position.z * 0.9);
    rimLight.color.copy(tmpHemiSkyA).lerp(tmpHemiSkyB, blend);
    rimLight.intensity = lerp(0.56, 0.72, lerp(a.night, b.night, blend));

    tmpHemiSkyA.set(a.hemiSky);
    tmpHemiSkyB.set(b.hemiSky);
    hemiLight.color.copy(tmpHemiSkyA).lerp(tmpHemiSkyB, blend);

    tmpHemiGndA.set(a.hemiGround);
    tmpHemiGndB.set(b.hemiGround);
    hemiLight.groundColor.copy(tmpHemiGndA).lerp(tmpHemiGndB, blend);
    hemiLight.intensity = lerp(a.hemiIntensity, b.hemiIntensity, blend);

    return {
      night: lerp(a.night, b.night, blend),
      snow: lerp(a.snow, b.snow, blend),
    };
  }

  let lastState = {};

  function seekTo(rawTimeSec) {
    const timeSec = Math.max(0, Math.min(totalDurationSec, rawTimeSec));

    // Opening Time-Rewind Hook (v3 #1): sweeps rapidly from 2026 Modern Night -> First Era
    const inRewind = rewindHookSec > 0 && timeSec < rewindHookSec;
    if (inRewind) {
      const rT = timeSec / rewindHookSec; // 0 -> 1
      const revEase = 1 - Math.pow(1 - rT, 2.4); // fast rewind settling smoothly into era 0
      const revProgress = (nodes.length - 1) * (1 - revEase);
      const revIndex = Math.min(nodes.length - 1, Math.max(0, Math.floor(revProgress)));
      const firstNode = nodes[0];
      const lastNode = nodes[nodes.length - 1];

      const yaw = lerp(
        (lastNode.camera?.yawDeg ?? 360) * (Math.PI / 180),
        (firstNode.camera?.yawDeg ?? 32) * (Math.PI / 180),
        smoothstep(rT)
      );
      const pitch = lerp(
        (lastNode.camera?.pitchDeg ?? 38) * (Math.PI / 180),
        (firstNode.camera?.pitchDeg ?? 36) * (Math.PI / 180),
        smoothstep(rT)
      );
      const dist = lerp(
        scaleToCameraDistance(lastNode.scaleMeters ?? 500, isWideWorld),
        scaleToCameraDistance(firstNode.scaleMeters ?? 200, isWideWorld),
        smoothstep(rT)
      );
      const lookA = lastNode.camera?.lookAt ?? [0, 4, 0];
      const lookB = firstNode.camera?.lookAt ?? [0, 4, 0];
      const lookX = lerp(lookA[0], lookB[0], smoothstep(rT));
      const lookY = lerp(lookA[1], lookB[1], smoothstep(rT));
      const lookZ = lerp(lookA[2], lookB[2], smoothstep(rT));

      camera.position.set(
        lookX + Math.sin(yaw) * Math.cos(pitch) * dist,
        lookY + Math.sin(pitch) * dist,
        lookZ + Math.cos(yaw) * Math.cos(pitch) * dist
      );
      camera.lookAt(lookX, lookY, lookZ);
      camera.updateMatrixWorld();

      const atm = applyAtmosphere(
        lastNode.weather ?? 'modern-twilight-city-lights',
        firstNode.weather ?? 'golden-dawn',
        smoothstep(rT)
      );
      updateWorldForNodeProgress(world, revProgress, atm.night);
      updateLivingSimulations(sims, timeSec * 3.0, nodes[revIndex], atm.snow);
      renderer.render(scene, camera);

      hud.update({
        timeSec,
        nodeIndex: revIndex,
        nodeLocalT: 0.5,
        nodeProgress: revProgress,
        inRewind: true,
        rewindT: rT,
        camera,
        cameraYawRad: yaw,
        scaleMeters: lerp(lastNode.scaleMeters ?? 500, firstNode.scaleMeters ?? 200, smoothstep(rT)),
        splitWipe: { active: false, ratio: 0.5 },
        outroProgress: 0,
      });

      lastState = { timeSec, nodeIndex: revIndex, inRewind: true, inSplitWipe: false, outroProgress: 0, lang: hud.lang };
      return;
    }

    // Locate active timeline node
    let slot = schedule[schedule.length - 1];
    for (const s of schedule) {
      if (timeSec < s.end) {
        slot = s;
        break;
      }
    }

    const nodeIndex = slot.index;
    const nodeLocalT = Math.max(0, Math.min(1, (timeSec - slot.start) / slot.duration));
    const nodeProgress = Math.min(nodes.length - 1 + 0.99, nodeIndex + nodeLocalT);

    // Smooth single-take camera interpolation across adjacent nodes (zero hard cuts)
    const curNode = slot.node;
    const nextNode = schedule[Math.min(schedule.length - 1, nodeIndex + 1)].node;
    const camEase = smoothstep(nodeLocalT);

    const yawA = (curNode.camera?.yawDeg ?? -35) * (Math.PI / 180);
    const yawB = (nextNode.camera?.yawDeg ?? curNode.camera?.yawDeg ?? -35) * (Math.PI / 180);
    const pitchA = (curNode.camera?.pitchDeg ?? 38) * (Math.PI / 180);
    const pitchB = (nextNode.camera?.pitchDeg ?? curNode.camera?.pitchDeg ?? 38) * (Math.PI / 180);
    const distA = scaleToCameraDistance(curNode.scaleMeters ?? 200, isWideWorld);
    const distB = scaleToCameraDistance(nextNode.scaleMeters ?? curNode.scaleMeters ?? 200, isWideWorld);
    const lookA = curNode.camera?.lookAt ?? [0, 2, 0];
    const lookB = nextNode.camera?.lookAt ?? lookA;

    // Gentle continuous drone drift during finale/outro
    const extraOrbit = timeSec > timelineEndSec ? (timeSec - timelineEndSec) * 0.045 : 0;
    const yaw = lerp(yawA, yawB, camEase) + extraOrbit;
    const pitch = lerp(pitchA, pitchB, camEase);
    const dist = timeSec > timelineEndSec
      ? lerp(distB, isWideWorld ? 335 : 168, smoothstep((timeSec - timelineEndSec) / 1.8))
      : lerp(distA, distB, camEase);

    const lookX = lerp(lookA[0], lookB[0], camEase);
    const lookY = lerp(lookA[1], lookB[1], camEase);
    const lookZ = lerp(lookA[2], lookB[2], camEase);

    // Subtle deterministic camera micro-shake during siege impacts (v3 #4)
    const isSiege = curNode.sfx === 'siege' && timeSec < splitStartSec;
    const impactPulse = isSiege ? Math.exp(-5.0 * (timeSec % 2.2)) : 0;
    const shakeX = impactPulse * Math.sin(timeSec * 48) * 0.85;
    const shakeY = impactPulse * Math.cos(timeSec * 53) * 0.65;

    camera.position.set(
      lookX + Math.sin(yaw) * Math.cos(pitch) * dist + shakeX,
      lookY + Math.sin(pitch) * dist + shakeY,
      lookZ + Math.cos(yaw) * Math.cos(pitch) * dist
    );
    camera.lookAt(lookX, lookY, lookZ);
    camera.updateMatrixWorld();

    // Dynamic water level (supports rising dam/flood disasters like Hasankeyf / Atlantis) + subtle shimmer
    const wLevelA = curNode.waterLevel ?? -0.35;
    const wLevelB = nextNode.waterLevel ?? wLevelA;
    const baseWaterY = lerp(wLevelA, wLevelB, camEase);
    waterMesh.position.y = baseWaterY + Math.sin(timeSec * 1.6) * 0.07;

    // Split-wipe finale (v2 #4) and Outro CTA (v2 #9)
    const inSplitWipe = timeSec >= splitStartSec && timeSec < splitEndSec;
    const splitT = inSplitWipe ? (timeSec - splitStartSec) / splitWipeDur : 0;
    // Sweep smoothly from 0.14 -> 0.86 -> 0.50 so viewer clearly compares both halves
    const splitRatio = inSplitWipe
      ? 0.5 + Math.sin(splitT * Math.PI * 2 - Math.PI * 0.5) * 0.36
      : 0.5;

    const outroProgress = timeSec >= splitEndSec
      ? smoothstep((timeSec - splitEndSec) / 0.85)
      : 0;

    if (inSplitWipe) {
      // Dual-pass WebGL scissor render: Left = First Era (Origin), Right = Final Era (Modern)
      renderer.setScissorTest(true);
      const splitPx = Math.round(WIDTH * splitRatio);

      // Left pass: First Era (Origin at golden dawn)
      renderer.setScissor(0, 0, splitPx, HEIGHT);
      const atmOrigin = applyAtmosphere(nodes[0].weather ?? 'golden-dawn', nodes[0].weather ?? 'golden-dawn', 0);
      updateWorldForNodeProgress(world, 0.65, atmOrigin.night);
      updateLivingSimulations(sims, timeSec, nodes[0], atmOrigin.snow);
      renderer.render(scene, camera);

      // Right pass: Final Era (Modern twilight city lights)
      const lastNode = nodes[nodes.length - 1];
      renderer.setScissor(splitPx, 0, WIDTH - splitPx, HEIGHT);
      const atmModern = applyAtmosphere(lastNode.weather ?? 'modern-twilight-city-lights', lastNode.weather ?? 'modern-twilight-city-lights', 0);
      updateWorldForNodeProgress(world, nodes.length - 0.1, atmModern.night);
      updateLivingSimulations(sims, timeSec, lastNode, atmModern.snow);
      renderer.render(scene, camera);

      renderer.setScissorTest(false);
    } else {
      const atmBlend = nodeLocalT > 0.72 ? smoothstep((nodeLocalT - 0.72) / 0.28) : 0;
      const atm = applyAtmosphere(
        curNode.weather ?? 'bright-noon',
        nextNode.weather ?? curNode.weather ?? 'bright-noon',
        atmBlend
      );
      updateWorldForNodeProgress(world, nodeProgress, atm.night);
      updateLivingSimulations(sims, timeSec, curNode, atm.snow, nodeProgress);
      renderer.render(scene, camera);
    }

    const scaleMeters = lerp(curNode.scaleMeters ?? 200, nextNode.scaleMeters ?? curNode.scaleMeters ?? 200, camEase);

    hud.update({
      timeSec,
      nodeIndex,
      nodeLocalT,
      nodeProgress,
      camera,
      cameraYawRad: yaw,
      scaleMeters,
      splitWipe: { active: inSplitWipe, ratio: splitRatio },
      outroProgress,
    });

    lastState = { timeSec, nodeIndex, inSplitWipe, outroProgress, lang: hud.lang };
  }

  // Expose deterministic API for Puppeteer frame capture
  window.dioramaEngine = {
    ready: true,
    episodeSlug,
    durationSec: totalDurationSec,
    seekTo,
    setLanguage: (l) => {
      hud.setLanguage(l);
      seekTo(lastState.timeSec ?? 0);
    },
    getState: () => lastState,
  };

  // Initial render at t = 0
  seekTo(0);

  // Interactive preview playback when opened in a normal browser
  if (!isRenderMode) {
    const controls = document.getElementById('preview-controls');
    const btnPlay = document.getElementById('btn-play-pause');
    const scrubber = document.getElementById('scrubber');
    const readout = document.getElementById('time-readout');
    const btnLang = document.getElementById('btn-lang');
    controls.classList.remove('hidden');
    scrubber.max = totalDurationSec.toFixed(2);

    let playing = true;
    let currentT = 0;
    let lastTs = performance.now();

    btnPlay.addEventListener('click', () => {
      playing = !playing;
      btnPlay.textContent = playing ? '⏸' : '▶';
      lastTs = performance.now();
    });

    scrubber.addEventListener('input', (e) => {
      currentT = parseFloat(e.target.value);
      seekTo(currentT);
      readout.textContent = `${currentT.toFixed(1)}s / ${totalDurationSec.toFixed(1)}s`;
    });

    btnLang.addEventListener('click', () => {
      const next = hud.lang === 'tr' ? 'en' : 'tr';
      hud.setLanguage(next);
      seekTo(currentT);
    });

    function tick(now) {
      if (playing) {
        const dt = (now - lastTs) / 1000;
        currentT = (currentT + dt) % totalDurationSec;
        seekTo(currentT);
        scrubber.value = currentT.toFixed(2);
        readout.textContent = `${currentT.toFixed(1)}s / ${totalDurationSec.toFixed(1)}s`;
      }
      lastTs = now;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }
}

init().catch((err) => {
  console.error('[DioramaEngine] Initialization failed:', err);
  window.__DIORAMA_ERROR__ = err.message || String(err);
});
