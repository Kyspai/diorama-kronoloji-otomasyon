import * as THREE from 'three';
import { getTerrainHeight } from './world-builder.js';

const UI_STRINGS = {
  tr: {
    eraMicro: 'DÖNEM',
    disclaimer: 'Konumlar ve ölçek temsilidir; tarihler yaklaşıktır.',
    populationLabel: 'NÜFUS',
    secretLabel: 'GİZLİ DETAY · 100 m',
    beforeLabel: 'İLK HAL',
    afterLabel: 'BUGÜN',
    outroButton: '➤ GÖNDER',
    outroSecondary: 'Sıradaki şehir hangisi olsun? Yorumlara yaz 👇',
    outroFooter: (handle) => `Kaydet · Takip et @${handle}`,
  },
  en: {
    eraMicro: 'ERA',
    disclaimer: 'Locations and scale are representational; dates are approximate.',
    populationLabel: 'POPULATION',
    secretLabel: 'HIDDEN DETAIL · 100 m',
    beforeLabel: 'ORIGINS',
    afterLabel: 'TODAY',
    outroButton: '➤ SEND',
    outroSecondary: 'Which city should we build next? Comment below 👇',
    outroFooter: (handle) => `Save · Follow @${handle}`,
  },
};

function tVal(field, lang) {
  if (field == null) return '';
  if (typeof field === 'string') return field;
  return field[lang] ?? field.tr ?? field.en ?? '';
}

function buildFlagSvg(flagColor, accentColor = '#D4A843', timeSec = 0) {
  const wave = Math.sin(timeSec * 4.5) * 1.4;
  return `
    <svg viewBox="0 0 44 30" width="44" height="30" xmlns="http://www.w3.org/2000/svg">
      <rect x="2" y="2" width="2.4" height="26" rx="1.2" fill="#D4A843" />
      <path d="M5,4 Q16,${2 + wave} 26,${4 - wave} T42,${4 + wave * 0.6} L42,${20 + wave * 0.6} Q31,${22 - wave} 21,${20 + wave} T5,20 Z"
            fill="${flagColor}" stroke="rgba(242,239,233,0.4)" stroke-width="0.9" />
      <circle cx="19" cy="12" r="3.2" fill="${accentColor}" opacity="0.9" />
    </svg>
  `;
}

function formatPopulation(num, lang) {
  const rounded = Math.round(num);
  return new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'tr-TR').format(rounded);
}

export class HudController {
  constructor(episode, brand, lang = 'tr', timing = null) {
    this.episode = episode;
    this.brand = brand;
    this.lang = lang;
    this.nodes = episode.nodes;
    this.timing = timing;
    this.cues = Array.isArray(timing?.cues) ? timing.cues : [];

    // Cache DOM elements
    this.elHud = document.getElementById('hud');
    this.elRewindBox = document.getElementById('rewind-year-counter');
    this.elRewindPill = document.getElementById('rewind-pill-label');
    this.elRewindYear = document.getElementById('rewind-year-value');
    this.elHookBanner = document.getElementById('opening-hook-banner');
    this.elHookText = document.getElementById('opening-hook-text');
    this.elCaptionBar = document.getElementById('live-caption-bar');
    this.elCaptionText = document.getElementById('live-caption-text');
    this.elCityName = document.getElementById('city-identity-name');
    this.elCitySpan = document.getElementById('city-identity-span');
    this.elEraMicro = document.getElementById('era-micro-label');
    this.elEraTitle = document.getElementById('era-title');
    this.elEraFlag = document.getElementById('era-flag-wrap');
    this.elDisclaimer = document.getElementById('opening-disclaimer');
    this.elCompass = document.getElementById('compass-rose');

    this.elScaleText = document.getElementById('scale-bar-text');
    this.elScaleLine = document.getElementById('scale-bar-line');
    this.elPopLabel = document.getElementById('population-label');
    this.elPopValue = document.getElementById('population-value');
    this.elPopTrend = document.getElementById('population-trend');

    this.elPlaque = document.getElementById('plaque-content');
    this.elYear = document.getElementById('plaque-year');
    this.elTitle = document.getElementById('plaque-title');
    this.elSubtitle = document.getElementById('plaque-subtitle');

    this.elSecretCard = document.getElementById('secret-fact-card');
    this.elSecretLabel = document.getElementById('secret-fact-label');
    this.elSecretText = document.getElementById('secret-fact-text');

    this.elTimelineFill = document.getElementById('timeline-fill');
    this.elTimelineNodes = document.getElementById('timeline-nodes');
    this.elBrandEmblem = document.getElementById('brand-emblem');
    this.elBrandHandle = document.getElementById('brand-handle');

    this.elSplitOverlay = document.getElementById('split-wipe-overlay');
    this.elSplitLine = document.getElementById('split-wipe-line');
    this.elSplitBefore = document.getElementById('split-label-before');
    this.elSplitAfter = document.getElementById('split-label-after');

    this.elOutroOverlay = document.getElementById('outro-overlay');
    this.elOutroEmblem = document.getElementById('outro-emblem');
    this.elOutroHeadline = document.getElementById('outro-headline');
    this.elOutroButton = document.getElementById('outro-button');
    this.elOutroSecondary = document.getElementById('outro-secondary-prompt');
    this.elOutroNext = document.getElementById('outro-next-episode');
    this.elOutroFooter = document.getElementById('outro-footer');

    this.elFloatingLabels = document.getElementById('floating-labels');
    this.labelElements = [];

    this._initStaticDom();
    this.setLanguage(lang);
  }

  _initStaticDom() {
    this.elTimelineNodes.innerHTML = '';
    this.timelineDotEls = this.nodes.map(() => {
      const dot = document.createElement('div');
      dot.className = 'timeline-node';
      this.elTimelineNodes.appendChild(dot);
      return dot;
    });

    this.elFloatingLabels.innerHTML = '';
    this.labelElements = (this.episode.labels ?? []).map((lbl) => {
      const el = document.createElement('div');
      el.className = 'place-label';
      el.innerHTML = `
        <div class="place-label-text"></div>
        <div class="place-label-stem"></div>
        <div class="place-label-dot"></div>
      `;
      this.elFloatingLabels.appendChild(el);
      const y = getTerrainHeight(lbl.x, lbl.z, this.episode.terrain) + (lbl.yOffset ?? 7.5);
      return {
        data: lbl,
        el,
        textEl: el.querySelector('.place-label-text'),
        worldPos: new THREE.Vector3(lbl.x, y, lbl.z),
      };
    });
  }

  setLanguage(lang) {
    this.lang = lang === 'en' ? 'en' : 'tr';
    const ui = UI_STRINGS[this.lang];
    const handle = this.brand?.handle?.[this.lang] ?? 'katmantarih3d';
    const emblem = this.brand?.emblemText ?? 'KT';

    this.elCityName.textContent = tVal(this.episode.cityName ?? this.episode.title, this.lang);
    this.elCitySpan.textContent = tVal(this.episode.spanLabel, this.lang) || (this.lang === 'en' ? 'CHRONOLOGY' : 'KRONOLOJİ');
    this.elEraMicro.textContent = ui.eraMicro;
    this.elDisclaimer.textContent = ui.disclaimer;
    this.elPopLabel.textContent = ui.populationLabel;
    this.elSecretLabel.textContent = ui.secretLabel;
    this.elSplitBefore.textContent = ui.beforeLabel;
    this.elSplitAfter.textContent = ui.afterLabel;

    this.elBrandEmblem.textContent = emblem;
    this.elBrandHandle.textContent = `@${handle}`;

    this.elOutroEmblem.textContent = emblem;
    this.elOutroHeadline.textContent = tVal(this.episode.outroHeadline, this.lang);
    this.elOutroButton.textContent = ui.outroButton;
    const pollPrompt = tVal(this.episode.commentPoll, this.lang);
    this.elOutroSecondary.textContent = pollPrompt || ui.outroSecondary;
    if (this.elHookText) {
      this.elHookText.textContent = tVal(this.episode.openingHook, this.lang);
    }
    if (this.elRewindPill) {
      this.elRewindPill.textContent = this.lang === 'en' ? '⏪ REWINDING TIME' : '⏪ GERİ SARILIYOR';
    }
    const nextTeaser = tVal(this.episode.nextEpisodeTeaser, this.lang);
    if (nextTeaser) {
      this.elOutroNext.textContent = nextTeaser;
      this.elOutroNext.classList.remove('hidden');
    } else {
      this.elOutroNext.classList.add('hidden');
    }
    this.elOutroFooter.textContent = ui.outroFooter(handle);

    for (const item of this.labelElements) {
      item.textEl.textContent = tVal(item.data.name, this.lang);
    }
  }

  update({
    timeSec,
    nodeIndex,
    nodeLocalT,
    nodeProgress,
    inRewind = false,
    rewindT = 0,
    camera,
    cameraYawRad,
    scaleMeters,
    splitWipe,
    outroProgress,
  }) {
    const node = this.nodes[nodeIndex];
    const prevNode = this.nodes[Math.max(0, nodeIndex - 1)];

    // Opening disclaimer appears cleanly AFTER the 2.2s opening hook so the swipe-zone stays 100% uncluttered
    let disclaimerOpacity = 0;
    if (timeSec >= 2.2 && timeSec < 5.6) {
      disclaimerOpacity = timeSec < 2.8 ? (timeSec - 2.2) / 0.6 : timeSec > 4.8 ? (5.6 - timeSec) / 0.8 : 1;
    }
    this.elDisclaimer.style.opacity = disclaimerOpacity.toFixed(3);

    // Top-left era & waving flag
    this.elEraTitle.textContent = tVal(node.era, this.lang);
    this.elEraFlag.innerHTML = buildFlagSvg(node.flagColor ?? '#B84A39', '#D4A843', timeSec);

    // Top-right compass rose rotates live with camera yaw
    const deg = (cameraYawRad * 180) / Math.PI;
    this.elCompass.style.transform = `rotate(${deg.toFixed(2)}deg)`;

    // Scale bar (100 m / 200 m / 500 m)
    const snappedScale = scaleMeters <= 145 ? 100 : scaleMeters <= 320 ? 200 : 500;
    this.elScaleText.textContent = `${snappedScale} m`;
    this.elScaleLine.style.width = snappedScale === 100 ? '104px' : snappedScale === 200 ? '84px' : '64px';

    // Live rolling population counter (v2 #5)
    const popStart = prevNode.population ?? node.population;
    const popEnd = node.population ?? popStart;
    const easePop = Math.min(1, nodeLocalT * 1.45);
    const currentPop = popStart + (popEnd - popStart) * easePop;
    const isDrop = popEnd < popStart;
    this.elPopValue.textContent = formatPopulation(currentPop, this.lang);
    this.elPopValue.classList.toggle('dropping', isDrop);
    this.elPopTrend.textContent = isDrop ? '▼' : popEnd > popStart ? '▲' : '';
    this.elPopTrend.className = isDrop ? 'down' : 'up';

    // Museum plaque cross-fade on node boundaries
    let plaqueOpacity = 1;
    if (nodeLocalT < 0.08 && nodeIndex > 0) {
      plaqueOpacity = nodeLocalT / 0.08;
    } else if (nodeLocalT > 0.92 && nodeIndex < this.nodes.length - 1) {
      plaqueOpacity = (1 - nodeLocalT) / 0.08;
    }
    this.elPlaque.style.opacity = Math.max(0, Math.min(1, plaqueOpacity)).toFixed(3);
    this.elYear.textContent = tVal(node.year, this.lang);
    this.elTitle.textContent = tVal(node.title, this.lang);
    this.elSubtitle.textContent = tVal(node.subtitle, this.lang);

    // Zoom-in 100m Secret Detail Micro Card (v2 #6)
    const secretText = tVal(node.secretFact, this.lang);
    const nodeDur = node.durationSec ?? 7.5;
    const localSec = nodeLocalT * nodeDur;
    let secretOpacity = 0;
    let secretY = 16;
    const inOpeningHook = timeSec < (this.episode.rewindHookSec ?? 0) + 0.4;
    if (!inOpeningHook && secretText && (node.scaleMeters ?? 200) <= 100 && localSec >= 1.2 && localSec <= 4.4) {
      const cardT = localSec - 1.2; // 0 .. 3.2s
      if (cardT < 0.4) {
        secretOpacity = cardT / 0.4;
      } else if (cardT > 2.75) {
        secretOpacity = (3.2 - cardT) / 0.45;
      } else {
        secretOpacity = 1;
      }
      secretY = (1 - secretOpacity) * 14;
      this.elSecretText.textContent = secretText;
    }
    this.elSecretCard.style.opacity = Math.max(0, Math.min(1, secretOpacity)).toFixed(3);
    this.elSecretCard.style.transform = `translateY(${secretY.toFixed(1)}px)`;

    // 11-Node Horizontal Gold Timeline
    const totalProgress = Math.max(0, Math.min(1, nodeProgress / (this.nodes.length - 1)));
    this.elTimelineFill.style.width = `${(totalProgress * 100).toFixed(2)}%`;
    for (let i = 0; i < this.timelineDotEls.length; i++) {
      const dot = this.timelineDotEls[i];
      dot.classList.toggle('active', i === nodeIndex);
      dot.classList.toggle('passed', i < nodeIndex);
    }

    // 3D Floating Place Labels
    const hideLabels = splitWipe.active || outroProgress > 0.1;
    const proj = new THREE.Vector3();
    for (const item of this.labelElements) {
      const born = item.data.bornAtNode ?? 0;
      const gone = item.data.removedAtNode ?? 999;
      const visible = !hideLabels && nodeIndex >= born && nodeIndex < gone;
      if (!visible) {
        item.el.style.opacity = '0';
        continue;
      }
      proj.copy(item.worldPos).project(camera);
      if (proj.z > 1 || proj.x < -0.92 || proj.x > 0.92 || proj.y < -0.68 || proj.y > 0.72) {
        item.el.style.opacity = '0';
        continue;
      }
      const sx = (proj.x * 0.5 + 0.5) * 1080;
      const sy = (-proj.y * 0.5 + 0.5) * 1920;
      item.el.style.left = `${sx.toFixed(1)}px`;
      item.el.style.top = `${sy.toFixed(1)}px`;
      item.el.style.opacity = '0.94';
    }

    // Before / After Golden Split-Wipe Overlay (v2 #4)
    if (splitWipe.active) {
      this.elSplitOverlay.classList.remove('hidden');
      this.elSplitLine.style.left = `${(splitWipe.ratio * 100).toFixed(2)}%`;
      this.elHud.style.opacity = '0.35';
    } else {
      this.elSplitOverlay.classList.add('hidden');
      this.elHud.style.opacity = outroProgress > 0 ? (1 - outroProgress * 0.85).toFixed(3) : '1';
    }

    // Dual-Hook Viral Outro Card (v2 #9)
    this.elOutroOverlay.style.opacity = Math.max(0, Math.min(1, outroProgress)).toFixed(3);

    // Giant Golden Year-Rewind Countdown (0-2.2s scroll-stopper)
    if (this.elRewindBox && this.elRewindYear) {
      if (inRewind) {
        const rwOp = rewindT < 0.12 ? rewindT / 0.12 : rewindT > 0.84 ? Math.max(0, (1 - rewindT) / 0.16) : 1;
        const rwScale = 0.94 + rwOp * 0.06;
        this.elRewindYear.textContent = tVal(node.year, this.lang);
        this.elRewindBox.style.opacity = rwOp.toFixed(3);
        this.elRewindBox.style.transform = `scale(${rwScale.toFixed(3)})`;
      } else {
        this.elRewindBox.style.opacity = '0';
      }
    }

    // Opening Viral Hook Banner (during rewindHookSec)
    if (this.elHookBanner && this.elHookText) {
      const hookText = tVal(this.episode.openingHook, this.lang);
      const hookEnd = (this.episode.rewindHookSec ?? 1.8) + 0.3;
      let hOp = 0;
      if (hookText && timeSec <= hookEnd) {
        if (timeSec < 0.25) hOp = timeSec / 0.25;
        else if (timeSec > hookEnd - 0.35) hOp = Math.max(0, (hookEnd - timeSec) / 0.35);
        else hOp = 1;
      }
      this.elHookBanner.style.opacity = hOp.toFixed(3);
      this.elHookBanner.style.transform = `translateY(${((1 - hOp) * 14).toFixed(1)}px)`;
    }

    // Synchronized Karaoke Serif Caption Bar (word-by-word gold highlight)
    // Suppress duplicate caption bar during opening hook when #opening-hook-banner is already displaying it
    if (this.elCaptionBar && this.elCaptionText) {
      const hookBannerActive =
        Boolean(tVal(this.episode.openingHook, this.lang)) &&
        timeSec <= (this.episode.rewindHookSec ?? 1.8) + 0.25;
      const activeCue =
        outroProgress > 0.55 || hookBannerActive
          ? null
          : this.cues.find((c) => c.type !== 'hook' && timeSec >= c.startSec - 0.04 && timeSec <= c.endSec + 0.14);

      if (!activeCue || !activeCue.text) {
        this.elCaptionBar.style.opacity = '0';
      } else {
        const words = activeCue.text.trim().split(/\s+/).filter(Boolean);
        const weights = words.map((w) => Math.max(2, w.length + (/[.,;:!?]$/.test(w) ? 3 : 0)));
        const totalW = weights.reduce((a, b) => a + b, 0) || 1;
        const relT = Math.max(0, Math.min(0.999, (timeSec - activeCue.startSec) / Math.max(0.25, activeCue.durationSec)));
        const targetW = relT * totalW;
        let activeIdx = 0;
        let accW = 0;
        for (let i = 0; i < words.length; i++) {
          accW += weights[i];
          if (accW >= targetW) {
            activeIdx = i;
            break;
          }
        }

        // Chunk into <= 9 words per clean 2-line caption window
        const pageSize = 9;
        const pageStart = Math.floor(activeIdx / pageSize) * pageSize;
        const pageWords = words.slice(pageStart, pageStart + pageSize);
        const localActive = activeIdx - pageStart;

        this.elCaptionText.innerHTML = pageWords
          .map((w, idx) => {
            const cls = idx === localActive ? 'cap-word active' : idx < localActive ? 'cap-word spoken' : 'cap-word';
            const safe = w.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            return `<span class="${cls}">${safe}</span>`;
          })
          .join(' ');

        const fadeIn = Math.min(1, (timeSec - (activeCue.startSec - 0.04)) / 0.12);
        const fadeOut = Math.min(1, ((activeCue.endSec + 0.14) - timeSec) / 0.12);
        const capOp = Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));
        this.elCaptionBar.style.opacity = capOp.toFixed(3);
      }
    }
  }
}
