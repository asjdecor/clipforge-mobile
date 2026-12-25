const api = window.clipforge;
const desktopOnlyMessage = "Para usar os recursos locais de vídeo e IA, abra o ClipForge pelo atalho ou por start.bat.";

const TRANSITION_META = {
  cut: { short: "✂", label: "Corte seco" },
  dissolve: { short: "✦", label: "Dissolução" },
  fade: { short: "✦", label: "Fade" },
  fadefast: { short: "⚡", label: "Fade rápido" },
  fadeslow: { short: "◐", label: "Fade lento" },
  fadeblack: { short: "⬛", label: "Fade preto" },
  hblur: { short: "◉", label: "Blur óptico" },
  smoothleft: { short: "←", label: "Whip esq." },
  smoothright: { short: "→", label: "Whip dir." },
  smoothup: { short: "↑", label: "Whip cima" },
  smoothdown: { short: "↓", label: "Whip baixo" },
  zoomin: { short: "⊕", label: "Zoom in" },
  radial: { short: "◔", label: "Radial" },
};

const clips = [];
const state = {
  selectedClipIndex: 0,
  selectedJunctionIndex: null,
  transitions: [], // length = Math.max(0, clips.length - 1)
  detectedSceneBatch: [], // [{ clipId, sourcePath, sourceVideoName, width, height, fps, hasAudio, sourceDuration, fileUrl, shot, checked }]
  vaultItems: [],
  vaultFavOnly: false,
  music: null,
  musicEnabled: false,
  musicOffset: 0,
  musicDelay: 0,
  lipSyncResult: null,
  lipHudTimer: null,
  safeZoneVisible: false,
  viralBatch: [],
  captions: {
    enabled: true,
    preset: "hormozi",
    position: "reels_safe",
    fontSize: "medium",
    wordsPerLine: 3,
    accentColor: "#FFE600",
    words: [],
  },
  socialMeta: {
    title: "",
    hook: "",
    description: "",
    hashtags: [],
    postKitText: "",
  },
  voiceCatalog: { voices: [], clones: [] },
  voiceLastRender: null,
  voiceover: null, // { path, fileUrl, duration, voiceName, volume, delay, duckOthers }
  audioDenoise: false,
  cinemaFades: false,
  fxCompareRaw: false,
  isDirty: false,
  autosaveTimer: null,
  isBooting: true,
  brolls: [], // [{ id, path, name, fileUrl, thumbUrl, start, duration, sourceStart, sourceDuration, mode }]
  textEditCutSet: new Set(),
  textEditLastIndex: null,
  overlays: {
    hook: {
      enabled: false,
      text: "",
      style: "viral_box",
      position: "top",
      start: 0,
      duration: 3.5,
      fullVideo: false,
      textColor: "#FFFFFF",
      bgColor: "#E11D48",
    },
    watermark: {
      enabled: false,
      path: "",
      name: "",
      fileUrl: "",
      position: "top-right",
      scale: 0.16,
      opacity: 0.85,
    },
  },
  history: {
    undo: [],
    redo: [],
  },
  beats: [],
  strongBeats: [],
  playbackMode: "sequence", // "sequence" | "clip"
  isPlaying: false,
  rafId: null,
  transitionFxTimer: null,
  toastTimer: null,
  restoreOriginalAudioOnRemove: false,
  originalAudioBeforeExtraction: true,
};

let clipUidCounter = 1;
const nextUid = () => `clip_${Date.now().toString(36)}_${clipUidCounter++}`;

const $ = (selector) => document.querySelector(selector);
const elements = {
  projectName: $("#project-name"),
  list: $("#clip-list"),
  count: $("#clip-count"),
  duration: $("#clip-duration"),
  tabSeqCount: $("#tab-seq-count"),
  tabVaultCount: $("#tab-vault-count"),
  drop: $("#drop-area"),
  previewStage: $("#preview-stage"),
  preview: $("#video-preview"),
  brollPreview: $("#broll-preview"),
  previewVignette: $("#preview-vignette"),
  veil: $("#transition-veil"),
  liveHookBanner: $("#live-hook-banner"),
  liveWatermarkImg: $("#live-watermark-img"),
  previewEmpty: $("#preview-empty"),
  previewName: $("#preview-filename"),
  previewCaption: $("#preview-caption"),
  hudScene: $("#hud-scene"),
  hudTransition: $("#hud-transition"),
  hudLip: $("#hud-lip"),
  lipHudBox: $("#lip-hud-box"),
  lipHudTag: $("#lip-hud-tag"),
  lipHudSvg: $("#lip-hud-svg"),
  lipHudPoly: $("#lip-hud-poly"),
  safeZoneOverlay: $("#safe-zone-overlay"),
  safeZoneFrame: $("#safe-zone-frame"),
  safeZoneToggle: $("#safe-zone-toggle"),
  liveCaptionStage: $("#live-caption-stage"),
  liveCaptionLine: $("#live-caption-line"),
  viralStudio: $("#viral-studio"),
  viralResults: $("#viral-results"),
  captionsStudio: $("#captions-studio"),
  voiceStudio: $("#voice-studio"),
  fxStudio: $("#fx-studio"),
  overlayStudio: $("#overlay-studio"),
  textEditStudio: $("#text-edit-studio"),
  brollStudio: $("#broll-studio"),
  undoBtn: $("#undo-btn"),
  redoBtn: $("#redo-btn"),
  projectDirtyDot: $("#project-dirty-dot"),
  recoveryBanner: $("#recovery-banner"),
  recoveryBannerText: $("#recovery-banner-text"),
  cancelExportBtn: $("#cancel-export-btn"),
  voiceoverAudio: $("#voiceover-audio"),
  resolution: $("#preview-resolution"),
  timecode: $("#timecode"),
  playBtn: $("#play-seq-btn"),
  timelineStage: $("#timeline-stage"),
  timelineRuler: $("#timeline-ruler"),
  timelineBrollLane: $("#timeline-broll-lane"),
  timelinePlayhead: $("#timeline-playhead"),
  track: $("#timeline-track"),
  timelineDuration: $("#timeline-duration"),
  junctionInspector: $("#junction-inspector"),
  jiTitle: $("#ji-title"),
  jiRelation: $("#ji-relation"),
  jiReason: $("#ji-reason"),
  jiType: $("#ji-type"),
  jiDuration: $("#ji-duration"),
  jiDurVal: $("#ji-dur-val"),
  musicAudio: $("#music-audio"),
  musicTrack: $("#music-track"),
  musicTimeline: $("#music-timeline-label"),
  musicTitle: $("#music-title"),
  musicSubtitle: $("#music-subtitle"),
  beatMeter: $("#beat-meter"),
  lipSyncBar: $("#lip-sync-bar"),
  lipSyncTitle: $("#lip-sync-title"),
  lipSyncDetail: $("#lip-sync-detail"),
  lipSyncAlts: $("#lip-sync-alts"),
  lipCurveWrap: $("#lip-curve-wrap"),
  status: $("#analysis-status"),
  sceneStudio: $("#scene-studio"),
  sceneStudioTitle: $("#scene-studio-title"),
  sceneStudioSub: $("#scene-studio-sub"),
  scenes: $("#scene-results"),
  motion: $("#motion-results"),
  vaultGrid: $("#vault-grid"),
  vaultSearch: $("#vault-search"),
  vaultSourceFilter: $("#vault-source-filter"),
  vaultFavFilter: $("#vault-fav-filter"),
  vaultStats: $("#vault-stats"),
  toast: $("#toast"),
  exportButton: $("#export-btn"),
};

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add("visible");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => elements.toast.classList.remove("visible"), 3800);
}

function setStatus(htmlOrText, isHtml = false) {
  if (isHtml) elements.status.innerHTML = htmlOrText;
  else elements.status.textContent = htmlOrText;
}

function formatTime(seconds, showTenths = false) {
  const safe = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  if (!showTenths) {
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
}

function defaultTransition() {
  return {
    type: "dissolve",
    duration: 0.35,
    relationship: "unknown",
    relationshipLabel: "Automático",
    reason: "Clique em União Perfeita IA para diagnosticar cena, câmera e movimento.",
    score: null,
    colorScore: null,
    motionScore: null,
    exitDirection: "—",
    entryDirection: "—",
  };
}

function syncTransitionsArray() {
  const needed = Math.max(0, clips.length - 1);
  while (state.transitions.length < needed) state.transitions.push(defaultTransition());
  if (state.transitions.length > needed) state.transitions.length = needed;
  if (state.selectedJunctionIndex !== null && state.selectedJunctionIndex >= needed) {
    state.selectedJunctionIndex = null;
  }
}

function clampClipSpeed(raw) {
  const s = Number(raw);
  if (!Number.isFinite(s) || s <= 0) return 1.0;
  return Number(Math.max(0.25, Math.min(4.0, s)).toFixed(2));
}

function clipEffectiveDuration(clip) {
  if (!clip) return 0;
  return Math.max(0.15, (Number(clip.duration) || 0) / clampClipSpeed(clip.speed));
}

function sequenceDuration() {
  if (!clips.length) return 0;
  syncTransitionsArray();
  let total = clipEffectiveDuration(clips[0]);
  for (let i = 1; i < clips.length; i++) {
    const junc = state.transitions[i - 1];
    const prevEff = clipEffectiveDuration(clips[i - 1]);
    const curEff = clipEffectiveDuration(clips[i]);
    const overlap = junc && junc.type !== "cut" ? Math.min(junc.duration || 0, prevEff * 0.35, curEff * 0.35) : 0;
    total += curEff - overlap;
  }
  return Math.max(0, total);
}

function getClipSequenceStart(targetIndex) {
  let t = 0;
  for (let i = 0; i < targetIndex && i < clips.length; i++) {
    const junc = state.transitions[i];
    const curEff = clipEffectiveDuration(clips[i]);
    const nextEff = clipEffectiveDuration(clips[i + 1] || { duration: 1, speed: 1 });
    const overlap = junc && junc.type !== "cut" ? Math.min(junc.duration || 0, curEff * 0.35, nextEff * 0.35) : 0;
    t += curEff - overlap;
  }
  return Math.max(0, t);
}

function setBusy(busy) {
  const ids = [
    "#ai-join-btn",
    "#analyze-btn",
    "#reorder-btn",
    "#sync-btn",
    "#export-takes-btn",
    "#split-all-btn",
    "#save-all-vault-btn",
    "#export-btn",
  ];
  for (const id of ids) {
    const el = $(id);
    if (el) el.disabled = busy;
  }
}

// ======================== PREVIEW & FULL-SEQUENCE PLAYER ========================

function triggerPreviewTransitionFx(junc) {
  if (!junc || junc.type === "cut" || !junc.duration) return;
  clearTimeout(state.transitionFxTimer);
  const v = elements.preview;
  const veil = elements.veil;
  v.classList.remove("fx-blur", "fx-whip-left", "fx-whip-right", "fx-zoom");
  veil.classList.remove("black", "dissolve");

  const meta = TRANSITION_META[junc.type] || { short: "✦", label: junc.type };
  elements.hudTransition.textContent = `${meta.short} ${meta.label.toUpperCase()} · ${junc.duration.toFixed(2)}s`;
  elements.hudTransition.hidden = false;

  if (junc.type === "fadeblack") veil.classList.add("black");
  else if (junc.type === "hblur") v.classList.add("fx-blur");
  else if (junc.type === "smoothleft" || junc.type === "wipeleft") v.classList.add("fx-whip-left");
  else if (junc.type === "smoothright" || junc.type === "wiperight") v.classList.add("fx-whip-right");
  else if (junc.type === "zoomin") v.classList.add("fx-zoom");
  else veil.classList.add("dissolve");

  state.transitionFxTimer = setTimeout(() => {
    v.classList.remove("fx-blur", "fx-whip-left", "fx-whip-right", "fx-zoom");
    veil.classList.remove("black", "dissolve");
    elements.hudTransition.hidden = true;
  }, Math.max(160, Math.min(480, junc.duration * 900)));
}

function syncAudioVolumes() {
  const keepOrig = $("#keep-original-audio").checked;
  const origVol = Number($("#orig-volume").value) / 100;
  const musicVol = Number($("#music-volume").value) / 100;
  const duck = Boolean(state.voiceover && state.voiceover.duckOthers !== false);
  elements.preview.muted = !keepOrig;
  elements.preview.volume = Math.max(0, Math.min(1, duck ? origVol * 0.45 : origVol));
  elements.musicAudio.volume = Math.max(0, Math.min(1, duck ? musicVol * 0.42 : musicVol));
  if (elements.voiceoverAudio) {
    elements.voiceoverAudio.volume = Math.max(0, Math.min(1, state.voiceover?.volume ?? 1.0));
  }
}

async function loadClipIntoPreview(index, autoPlay = false, seekOffset = 0) {
  if (!clips.length) {
    elements.preview.pause();
    elements.preview.removeAttribute("src");
    elements.preview.classList.remove("visible");
    elements.previewEmpty.hidden = false;
    elements.hudScene.hidden = true;
    elements.hudTransition.hidden = true;
    elements.previewName.textContent = "Adicione vídeos ou reutilize cenas do Cofre";
    elements.previewCaption.textContent = "PRONTO PARA REPRODUÇÃO";
    elements.resolution.textContent = "—";
    elements.timecode.textContent = "00:00.0 / 00:00.0";
    return;
  }

  const safeIdx = Math.max(0, Math.min(index, clips.length - 1));
  state.selectedClipIndex = safeIdx;
  const clip = clips[safeIdx];
  const targetTime = Math.min(clip.sourceDuration - 0.05, Math.max(0, clip.start + seekOffset));

  elements.previewEmpty.hidden = true;
  elements.preview.classList.add("visible");
  const spd = clampClipSpeed(clip.speed);
  const effDur = clipEffectiveDuration(clip);
  elements.previewName.textContent = `${safeIdx + 1}/${clips.length} · ${clip.name}`;
  elements.previewCaption.textContent =
    `${clip.sceneGroup || "CLIPE"} · ${clip.start.toFixed(1)}s → ${(clip.start + clip.duration).toFixed(1)}s` +
    (Math.abs(spd - 1) >= 0.01 ? ` · ${spd.toFixed(2)}x (${effDur.toFixed(1)}s)` : "");
  elements.resolution.textContent = `${clip.width}×${clip.height} · ${Math.round(clip.fps || 30)}fps`;

  if (clip.sceneGroup) {
    elements.hudScene.textContent = `${clip.sceneGroup.toUpperCase()}${clip.motionLabel ? ` · ${clip.motionLabel.toUpperCase()}` : ""}`;
    elements.hudScene.hidden = false;
  } else {
    elements.hudScene.hidden = true;
  }

  syncAudioVolumes();
  const sameSrc = elements.preview.dataset.clipPath === clip.path;
  if (!sameSrc) {
    elements.preview.dataset.clipPath = clip.path;
    elements.preview.src = clip.fileUrl;
    await new Promise((resolve) => {
      const done = () => {
        elements.preview.removeEventListener("loadedmetadata", done);
        elements.preview.removeEventListener("error", done);
        resolve();
      };
      elements.preview.addEventListener("loadedmetadata", done, { once: true });
      elements.preview.addEventListener("error", done, { once: true });
    });
  }

  try {
    elements.preview.playbackRate = spd;
    elements.preview.currentTime = targetTime;
  } catch {}

  applyClipVisualPreview(clip, clip.duration > 0 ? seekOffset / clip.duration : 0);
  syncFxStudioFromSelectedClip();
  highlightActiveTimelineItems();
  updateTimecodeDisplay();
  if (state.lipSyncResult && Array.isArray(state.lipSyncResult.perClip)) {
    const cLip = state.lipSyncResult.perClip.find((c) => c.clipIndex === safeIdx);
    if (cLip && cLip.mouthBox && (state.lipHudPinned || !elements.lipHudBox.hidden)) {
      showMouthTrackingHud(cLip.mouthBox, cLip.lipContour, cLip, state.isPlaying);
    }
  }

  if (autoPlay) {
    try {
      await elements.preview.play();
    } catch {}
  }
}

function updateTimecodeDisplay() {
  const total = sequenceDuration();
  if (!clips.length) {
    elements.timecode.textContent = "00:00.0 / 00:00.0";
    updateLiveOverlaysPreview(0);
    updateTimelinePlayhead(0);
    return;
  }
  const clip = clips[state.selectedClipIndex];
  if (!clip) return;
  const spd = clampClipSpeed(clip.speed);
  const rawLocal = Math.max(0, Math.min(clip.duration, (elements.preview.currentTime || clip.start) - clip.start));
  const effLocal = rawLocal / spd;
  const effClipDur = clipEffectiveDuration(clip);
  const seqPos = state.playbackMode === "sequence" ? getClipSequenceStart(state.selectedClipIndex) + effLocal : effLocal;
  const totalDisplay = state.playbackMode === "sequence" ? total : effClipDur;
  elements.timecode.textContent = `${formatTime(seqPos, true)} / ${formatTime(totalDisplay, true)}`;
  applyClipVisualPreview(clip, clip.duration > 0 ? rawLocal / clip.duration : 0);
  updateLiveCaptionPreview(seqPos);
  updateLiveOverlaysPreview(seqPos);
  updateLiveBrollPreview(seqPos);
  updateTimelinePlayhead(state.playbackMode === "sequence" ? seqPos : getClipSequenceStart(state.selectedClipIndex) + effLocal);
  if (state.safeZoneVisible) updateSafeZoneOverlay();
}

function stopPlayback() {
  state.isPlaying = false;
  cancelAnimationFrame(state.rafId);
  elements.preview.pause();
  if (elements.brollPreview) elements.brollPreview.pause();
  elements.musicAudio.pause();
  if (elements.voiceoverAudio) elements.voiceoverAudio.pause();
  elements.playBtn.textContent = "▶";
  if (state.lipHudPinned) {
    state.lipHudPinned = false;
    clearTimeout(state.lipHudTimer);
    state.lipHudTimer = setTimeout(() => {
      if (elements.lipHudBox) elements.lipHudBox.hidden = true;
      if (elements.lipHudSvg) elements.lipHudSvg.hidden = true;
      if (elements.hudLip) elements.hudLip.hidden = true;
    }, 3500);
  }
}

function getCurrentSequencePosition() {
  const clip = clips[state.selectedClipIndex];
  if (!clip) return 0;
  const spd = clampClipSpeed(clip.speed);
  const rawLocal = Math.max(0, Math.min(clip.duration, (elements.preview.currentTime || clip.start) - clip.start));
  const effLocal = rawLocal / spd;
  return state.playbackMode === "sequence" ? getClipSequenceStart(state.selectedClipIndex) + effLocal : effLocal;
}

async function syncMusicAudioToPlayhead(shouldPlay, forceSeek = false) {
  if (!state.musicEnabled || !state.music || !state.music.fileUrl) {
    elements.musicAudio.pause();
    return;
  }
  if (elements.musicAudio.src !== state.music.fileUrl) {
    elements.musicAudio.src = state.music.fileUrl;
  }
  const seqPos = getCurrentSequencePosition();
  const delay = Math.max(0, Number(state.musicDelay) || 0);
  const offset = Math.max(0, Number(state.musicOffset) || 0);

  if (seqPos < delay - 0.03) {
    if (!elements.musicAudio.paused) elements.musicAudio.pause();
    return;
  }

  const dur = Number.isFinite(elements.musicAudio.duration) && elements.musicAudio.duration > 0
    ? elements.musicAudio.duration
    : 9999;
  const desired = (offset + Math.max(0, seqPos - delay)) % dur;
  const drift = Math.abs((elements.musicAudio.currentTime || 0) - desired);
  if (forceSeek || drift > 0.22) {
    try { elements.musicAudio.currentTime = desired; } catch {}
  }
  if (shouldPlay && elements.musicAudio.paused) {
    try { await elements.musicAudio.play(); } catch {}
  }
}

async function syncVoiceoverAudioToPlayhead(shouldPlay, forceSeek = false) {
  if (!elements.voiceoverAudio) return;
  if (!state.voiceover || !state.voiceover.fileUrl) {
    elements.voiceoverAudio.pause();
    return;
  }
  if (elements.voiceoverAudio.src !== state.voiceover.fileUrl) {
    elements.voiceoverAudio.src = state.voiceover.fileUrl;
  }
  const seqPos = getCurrentSequencePosition();
  const delay = Math.max(0, Number(state.voiceover.delay) || 0);
  const voDur = Number(state.voiceover.duration) || 999;
  const desired = seqPos - delay;
  if (desired < -0.02 || desired > voDur + 0.08) {
    if (!elements.voiceoverAudio.paused) elements.voiceoverAudio.pause();
    return;
  }
  const target = Math.max(0, desired);
  const drift = Math.abs((elements.voiceoverAudio.currentTime || 0) - target);
  if (forceSeek || drift > 0.22) {
    try { elements.voiceoverAudio.currentTime = target; } catch {}
  }
  if (shouldPlay && elements.voiceoverAudio.paused) {
    try { await elements.voiceoverAudio.play(); } catch {}
  }
}

async function startPlayback() {
  if (!clips.length) {
    showToast("Adicione pelo menos um vídeo ou cena do Cofre para reproduzir.");
    return;
  }
  state.isPlaying = true;
  elements.playBtn.textContent = "⏸";
  syncAudioVolumes();

  const clip = clips[state.selectedClipIndex] || clips[0];
  const curT = elements.preview.currentTime || 0;
  const outsideClip = curT < clip.start - 0.08 || curT >= clip.start + clip.duration - 0.08;
  await loadClipIntoPreview(state.selectedClipIndex, true, outsideClip ? 0 : curT - clip.start);
  await syncMusicAudioToPlayhead(true, true);
  await syncVoiceoverAudioToPlayhead(true, true);

  let advancing = false;
  const tick = async () => {
    if (!state.isPlaying) return;
    const active = clips[state.selectedClipIndex];
    if (!active) {
      stopPlayback();
      return;
    }
    updateTimecodeDisplay();
    if (state.musicEnabled && state.music) {
      syncMusicAudioToPlayhead(true, false);
    }
    if (state.voiceover) {
      syncVoiceoverAudioToPlayhead(true, false);
    }

    const clipEnd = active.start + active.duration;
    if (!advancing && (elements.preview.currentTime >= clipEnd - 0.04 || elements.preview.ended)) {
      if (state.playbackMode === "sequence" && state.selectedClipIndex < clips.length - 1) {
        advancing = true;
        const junc = state.transitions[state.selectedClipIndex];
        triggerPreviewTransitionFx(junc);
        await loadClipIntoPreview(state.selectedClipIndex + 1, true, 0);
        advancing = false;
      } else {
        stopPlayback();
        await loadClipIntoPreview(0, false, 0);
        return;
      }
    }
    state.rafId = requestAnimationFrame(tick);
  };
  state.rafId = requestAnimationFrame(tick);
}

function togglePlayback() {
  if (state.isPlaying) stopPlayback();
  else startPlayback();
}

function highlightActiveTimelineItems() {
  document.querySelectorAll(".clip-row").forEach((row) => {
    row.classList.toggle("selected", Number(row.dataset.index) === state.selectedClipIndex);
  });
  document.querySelectorAll(".timeline-segment").forEach((seg) => {
    seg.classList.toggle("active", Number(seg.dataset.index) === state.selectedClipIndex);
  });
}

// ======================== RENDER SEQUENCE, TIMELINE & INSPECTOR ========================

function render() {
  syncTransitionsArray();
  if (state.selectedClipIndex >= clips.length) state.selectedClipIndex = Math.max(0, clips.length - 1);

  elements.list.replaceChildren();
  clips.forEach((clip, index) => {
    const row = document.createElement("li");
    row.className = `clip-row${index === state.selectedClipIndex ? " selected" : ""}`;
    row.draggable = true;
    row.dataset.index = String(index);

    const thumbHtml = clip.thumbUrl
      ? `<img class="clip-thumb" src="${clip.thumbUrl}" alt="">`
      : '<div class="clip-thumb"></div>';

    row.innerHTML =
      '<span class="clip-grip" title="Arraste para reordenar">⠿</span>' +
      thumbHtml +
      '<div class="clip-details">' +
        '<div class="clip-title-line">' +
          '<span class="clip-name"></span>' +
          (clip.sceneGroup ? `<span class="scene-tag">${clip.sceneGroup}</span>` : "") +
        "</div>" +
        '<span class="clip-sub"></span>' +
      "</div>" +
      '<div class="clip-controls">' +
        '<label class="clip-input" title="Início em segundos"><span>IN</span><input class="clip-start" type="number" min="0" step="0.1"></label>' +
        '<label class="clip-input" title="Duração em segundos"><span>SEG</span><input class="clip-length" type="number" min="0.4" step="0.1"></label>' +
        '<button class="clip-act split-one" title="Detectar cenas & câmeras deste vídeo e separar">⚡</button>' +
        '<button class="clip-act save-one" title="Salvar esta cena no Cofre Reutilizável">★</button>' +
        '<button class="clip-act wav-one" title="Extrair áudio WAV">WAV</button>' +
        '<button class="clip-act remove" title="Remover clipe">×</button>' +
      "</div>";

    row.querySelector(".clip-name").textContent = clip.name;
    const fxTags = [];
    if (clip.colorAdjust) fxTags.push("cor IA");
    if (clip.grade && clip.grade.preset && clip.grade.preset !== "none") fxTags.push(clip.grade.preset.replace("_", " "));
    if (Math.abs(clampClipSpeed(clip.speed) - 1) >= 0.01) fxTags.push(`${clampClipSpeed(clip.speed).toFixed(2)}x`);
    if (clip.zoomMode && clip.zoomMode !== "none") fxTags.push("zoom");
    row.querySelector(".clip-sub").textContent =
      `${clip.width}×${clip.height} · ${clip.motionLabel || "clipe"}${fxTags.length ? ` · ${fxTags.join(" · ")}` : ""}`;

    const startInput = row.querySelector(".clip-start");
    const lengthInput = row.querySelector(".clip-length");
    startInput.max = String(Math.max(0, clip.sourceDuration - 0.4));
    startInput.value = clip.start.toFixed(1);
    lengthInput.max = String(Math.max(0.4, clip.sourceDuration - clip.start));
    lengthInput.value = clip.duration.toFixed(1);

    row.addEventListener("click", (e) => {
      if (e.target.closest("input, button")) return;
      stopPlayback();
      loadClipIntoPreview(index, false, 0);
    });

    startInput.addEventListener("change", async () => {
      pushHistorySnapshot();
      clip.start = Math.max(0, Math.min(Number(startInput.value) || 0, clip.sourceDuration - 0.4));
      clip.duration = Math.max(0.4, Math.min(clip.duration, clip.sourceDuration - clip.start));
      try {
        clip.thumbUrl = await api.generateThumbnail(clip.path, clip.start + clip.duration * 0.35);
      } catch {}
      render();
      if (index === state.selectedClipIndex) loadClipIntoPreview(index, false, 0);
    });

    lengthInput.addEventListener("change", () => {
      pushHistorySnapshot();
      clip.duration = Math.max(0.4, Math.min(Number(lengthInput.value) || 0.4, clip.sourceDuration - clip.start));
      render();
    });

    row.querySelector(".split-one").addEventListener("click", () => runSceneDetection([clip]));

    row.querySelector(".save-one").addEventListener("click", async () => {
      try {
        await api.saveShotsToVault({
          shots: [clipToVaultPayload(clip)],
          projectOrigin: elements.projectName.value.trim() || "Projeto Expert",
        });
        await refreshVault();
        showToast(`Cena "${clip.name}" salva no Cofre de Cenas Reutilizáveis!`);
      } catch (err) {
        showToast(err.message);
      }
    });

    row.querySelector(".wav-one").addEventListener("click", async (event) => {
      const btn = event.currentTarget;
      btn.disabled = true;
      try {
        const result = await api.extractAudio(clip.path);
        if (result.canceled) return;
        const originalAudio = $("#keep-original-audio");
        state.originalAudioBeforeExtraction = originalAudio.checked;
        state.restoreOriginalAudioOnRemove = true;
        originalAudio.checked = false;
        await loadMusic(result.filePath, clip.path);
        showToast("Áudio extraído para WAV e carregado na trilha.");
      } catch (error) {
        showToast(error.message);
      } finally {
        btn.disabled = false;
      }
    });

    row.querySelector(".remove").addEventListener("click", () => {
      stopPlayback();
      pushHistorySnapshot();
      clips.splice(index, 1);
      if (index > 0 && index - 1 < state.transitions.length) state.transitions.splice(index - 1, 1);
      else if (state.transitions.length) state.transitions.splice(0, 1);
      render();
      if (clips.length) loadClipIntoPreview(Math.min(index, clips.length - 1), false, 0);
      else loadClipIntoPreview(0, false, 0);
    });

    row.addEventListener("dragstart", (event) => {
      event.dataTransfer.setData("text/plain", String(index));
      event.dataTransfer.effectAllowed = "move";
    });
    row.addEventListener("dragover", (event) => event.preventDefault());
    row.addEventListener("drop", (event) => {
      event.preventDefault();
      const from = Number(event.dataTransfer.getData("text/plain"));
      const to = Number(row.dataset.index);
      if (Number.isInteger(from) && from !== to) {
        pushHistorySnapshot();
        clips.splice(to, 0, clips.splice(from, 1)[0]);
        state.selectedClipIndex = to;
        render();
      }
    });

    elements.list.append(row);
  });

  const total = sequenceDuration();
  elements.count.textContent = `${clips.length} ${clips.length === 1 ? "clipe" : "clipes"}`;
  elements.tabSeqCount.textContent = String(clips.length);
  elements.duration.textContent = `${formatTime(total)} no total`;
  elements.timelineDuration.textContent = formatTime(total, true);

  renderTimeline();
  renderJunctionInspector();
  renderMusicState();
  updateTimecodeDisplay();
  if (!state.isBooting) scheduleAutosave();
}

function updateTimelinePlayhead(seqPos = 0) {
  const ph = elements.timelinePlayhead;
  if (!ph) return;
  const total = sequenceDuration();
  if (!clips.length || total <= 0) {
    ph.hidden = true;
    return;
  }
  const pct = Math.max(0, Math.min(100, (seqPos / total) * 100));
  ph.hidden = false;
  ph.style.left = `${pct.toFixed(3)}%`;
}

function renderTimelineRuler() {
  const ruler = elements.timelineRuler;
  if (!ruler) return;
  ruler.replaceChildren();
  const total = sequenceDuration();
  if (!clips.length || total <= 0) return;

  let step = 1;
  if (total > 240) step = 30;
  else if (total > 120) step = 15;
  else if (total > 60) step = 10;
  else if (total > 25) step = 5;
  else if (total > 10) step = 2;

  for (let t = 0; t <= total; t += step) {
    const pct = (t / total) * 100;
    if (pct > 97 && t > 0) continue;
    const tick = document.createElement("span");
    tick.className = `ruler-tick${t % (step * 2) === 0 ? " major" : ""}`;
    tick.style.left = `${pct.toFixed(2)}%`;
    tick.textContent = formatTime(t, false);
    ruler.append(tick);
  }
}

function renderTimelineBrollLane() {
  const lane = elements.timelineBrollLane;
  if (!lane) return;
  const total = sequenceDuration();
  if (!clips.length || !state.brolls.length || total <= 0) {
    lane.hidden = true;
    lane.replaceChildren();
    return;
  }
  lane.hidden = false;
  lane.replaceChildren();
  state.brolls.forEach((b, idx) => {
    const startPct = Math.max(0, Math.min(98, ((Number(b.start) || 0) / total) * 100));
    const widthPct = Math.max(2, Math.min(100 - startPct, ((Number(b.duration) || 1) / total) * 100));
    const pill = document.createElement("button");
    pill.type = "button";
    pill.className = "broll-pill-seg";
    pill.style.left = `${startPct.toFixed(2)}%`;
    pill.style.width = `${widthPct.toFixed(2)}%`;
    const modeShort = b.mode === "fullscreen" ? "FULL" : "PiP";
    pill.textContent = `🎞 #${idx + 1} ${b.name} (${modeShort})`;
    pill.title = `B-Roll #${idx + 1}: ${b.name} · ${Number(b.start).toFixed(1)}s–${(Number(b.start) + Number(b.duration)).toFixed(1)}s · Clique para saltar`;
    pill.addEventListener("click", (e) => {
      e.stopPropagation();
      stopPlayback();
      seekSequenceToTime(Number(b.start) + 0.05);
      updateLiveBrollPreview(Number(b.start) + 0.05);
    });
    lane.append(pill);
  });
}

function renderTimeline() {
  elements.track.replaceChildren();
  renderTimelineRuler();
  renderTimelineBrollLane();
  if (!clips.length) {
    const empty = document.createElement("div");
    empty.className = "timeline-empty";
    empty.textContent = "Sua sequência com transições inteligentes aparecerá aqui";
    elements.track.append(empty);
    updateTimelinePlayhead(0);
    return;
  }

  clips.forEach((clip, index) => {
    const effDur = clipEffectiveDuration(clip);
    const spd = clampClipSpeed(clip.speed);
    const seg = document.createElement("div");
    seg.className = `timeline-segment${index === state.selectedClipIndex ? " active" : ""}`;
    seg.dataset.index = String(index);
    seg.style.flexGrow = String(Math.max(1, effDur));
    seg.title = `${clip.name} · ${effDur.toFixed(1)}s${Math.abs(spd - 1) >= 0.01 ? ` (${spd.toFixed(2)}x)` : ""} (clique em qualquer ponto para saltar)`;
    seg.innerHTML =
      `<span class="seg-name">${escapeHtml(clip.name)}</span>` +
      `<span class="seg-meta"><span>${escapeHtml(clip.sceneGroup || `#${index + 1}`)}${Math.abs(spd - 1) >= 0.01 ? ` · ${spd}x` : ""}</span><span>${effDur.toFixed(1)}s</span></span>`;
    seg.addEventListener("click", (e) => {
      stopPlayback();
      const rect = seg.getBoundingClientRect();
      const ratio = rect.width > 0 ? Math.max(0, Math.min(0.98, (e.clientX - rect.left) / rect.width)) : 0;
      loadClipIntoPreview(index, false, ratio * clip.duration);
    });
    elements.track.append(seg);

    // Junction transition pill between clip[index] and clip[index + 1]
    if (index < clips.length - 1) {
      const junc = state.transitions[index] || defaultTransition();
      const meta = TRANSITION_META[junc.type] || { short: "✦", label: junc.type };
      const node = document.createElement("button");
      node.type = "button";
      node.className = `junction-node${junc.type === "cut" ? " is-cut" : ""}${state.selectedJunctionIndex === index ? " active" : ""}`;
      node.title = `${meta.label} (${junc.duration.toFixed(2)}s) — ${junc.reason || "Clique para editar"}`;
      node.textContent = junc.type === "cut" ? "✂" : `${meta.short}${junc.duration.toFixed(1)}s`;
      node.addEventListener("click", () => {
        state.selectedJunctionIndex = state.selectedJunctionIndex === index ? null : index;
        renderTimeline();
        renderJunctionInspector();
      });
      elements.track.append(node);
    }
  });
}

function renderJunctionInspector() {
  const idx = state.selectedJunctionIndex;
  if (idx === null || idx < 0 || idx >= state.transitions.length || clips.length < 2) {
    elements.junctionInspector.hidden = true;
    return;
  }
  const junc = state.transitions[idx];
  const fromClip = clips[idx];
  const toClip = clips[idx + 1];

  elements.junctionInspector.hidden = false;
  elements.jiTitle.textContent = `Corte #${idx + 1} · ${fromClip.name} → ${toClip.name}`;
  elements.jiRelation.textContent =
    junc.score !== null ? `${junc.relationshipLabel} · ${junc.score}% IA` : junc.relationshipLabel || "Manual";
  elements.jiReason.textContent = junc.reason || "Ajuste manual da transição para este corte.";
  elements.jiType.value = junc.type || "dissolve";
  elements.jiDuration.value = String(junc.type === "cut" ? 0 : junc.duration || 0.35);
  elements.jiDurVal.textContent = `${Number(elements.jiDuration.value).toFixed(2)}s`;
  elements.jiDuration.disabled = junc.type === "cut";
}

function renderMusicState() {
  const hasMusic = Boolean(state.music);
  const activeMusic = hasMusic && state.musicEnabled;
  const offset = Math.max(0, Number(state.musicOffset) || 0);
  const delay = Math.max(0, Number(state.musicDelay) || 0);

  elements.musicTrack.classList.toggle("has-music", activeMusic);
  elements.musicTrack.classList.toggle("is-muted", hasMusic && !state.musicEnabled);

  const posInfo = delay > 0
    ? ` · entra em +${delay.toFixed(1)}s`
    : offset > 0
      ? ` · início ${formatTime(offset, true)}`
      : "";
  elements.musicTimeline.textContent = hasMusic
    ? `${state.music.name}${state.music.bpm ? ` · ~${state.music.bpm} BPM` : ""}${posInfo}${!state.musicEnabled ? " (Retirada)" : ""}`
    : "Nenhuma música";

  elements.musicTitle.textContent = hasMusic ? state.music.name : "Sua trilha sonora";
  elements.musicSubtitle.textContent = hasMusic
    ? !state.musicEnabled
      ? "Música retirada do vídeo · clique em “＋ Incluir música” para reativar"
      : state.lipSyncResult
        ? `Sincronia labial IA (${state.lipSyncResult.confidence}%) · posição ${formatTime(offset, true)}${delay > 0 ? ` · entrada +${delay.toFixed(1)}s` : ""}`
        : state.beats.length
          ? `${state.beats.length} batidas (${state.strongBeats.length} fortes)${state.music.bpm ? ` · ~${state.music.bpm} BPM` : ""} · use Leitura Labial IA para posicionar`
          : "Faixa pronta · use Leitura Labial IA ou Sincronizar Batidas"
    : "Importe uma música para posicionar por leitura labial ou batidas";
  elements.beatMeter.classList.toggle("active", activeMusic && state.beats.length > 0);
  $("#remove-music").hidden = !hasMusic;

  // Main Music Card Toggle Button (Add / Include / Remove from video)
  const musicToggle = $("#music-toggle");
  musicToggle.classList.toggle("is-on", activeMusic);
  musicToggle.setAttribute("aria-pressed", String(activeMusic));
  $("#music-toggle-label").textContent = !hasMusic
    ? "＋ Adicionar música"
    : activeMusic
      ? "♪ Tirar música"
      : "＋ Incluir música";

  // Timeline Music Bar Toggle Button (always visible right above the music track!)
  const tlToggle = $("#timeline-music-toggle");
  if (tlToggle) {
    tlToggle.classList.toggle("is-on", activeMusic);
    tlToggle.setAttribute("aria-pressed", String(activeMusic));
    $("#timeline-music-toggle-label").textContent = !hasMusic
      ? "＋ Adicionar música"
      : activeMusic
        ? "♪ Tirar música"
        : "＋ Incluir música";
  }

  // Offset nudge bar
  const offControls = $("#music-offset-controls");
  if (offControls) {
    offControls.hidden = !hasMusic;
    $("#music-pos-badge").textContent = delay > 0 ? `+${delay.toFixed(2)}s` : formatTime(offset, true);
  }

  // Render Lip-Sync AI Diagnostic Bar (alternatives + lip-vs-vocal alignment curves)
  if (elements.lipSyncBar) {
    const ls = state.lipSyncResult;
    elements.lipSyncBar.hidden = !hasMusic || !ls;
    if (hasMusic && ls) {
      const modeBadge = ls.neuralMode ? "Visão Neural 478pts" : "Visão Labial CV";
      const singTxt = ls.totalAnalyzedClips > 1
        ? ` · ${ls.singingClipsCount}/${ls.totalAnalyzedClips} clipes cantando`
        : "";
      const audioTxt = ls.audioConfirmed ? " · Áudio confirmado" : "";
      elements.lipSyncTitle.textContent = `◎ ${modeBadge} · ${ls.confidence}% confiança`;
      elements.lipSyncDetail.textContent =
        `${ls.faceFound ? "Boca rastreada" : "Movimento facial"}${singTxt}${audioTxt} · boca ativa ${ls.activeLipRatio}% (abertura em ${ls.lipOnsetTime.toFixed(2)}s) · música em ${formatTime(offset, true)}`;

      elements.lipSyncAlts.replaceChildren();
      (ls.alternatives || []).forEach((alt) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "lip-alt-chip";
        const isSel = Math.abs(alt.musicOffset - offset) < 0.06 && (alt.musicDelay || 0) === delay;
        if (isSel) btn.classList.add("active");
        btn.textContent = `#${alt.rank} ${formatTime(alt.musicOffset, true)} (${alt.confidence}%)`;
        btn.title = `Posicionar música em ${formatTime(alt.musicOffset, true)} (${alt.label})`;
        btn.addEventListener("click", () => {
          state.musicOffset = alt.musicOffset;
          state.musicDelay = alt.musicDelay || 0;
          state.musicEnabled = true;
          render();
          if (state.isPlaying) syncMusicAudioToPlayhead(true, true);
          showToast(`Música reposicionada para ${formatTime(state.musicOffset, true)} (${alt.label}).`);
        });
        elements.lipSyncAlts.append(btn);
      });

      // Visual comparison bars (lip curve vs matched vocal curve)
      elements.lipCurveWrap.replaceChildren();
      const lCurve = ls.lipCurve || [];
      const vCurve = ls.vocalCurve || [];
      const bins = Math.max(lCurve.length, vCurve.length);
      for (let i = 0; i < bins; i++) {
        const col = document.createElement("span");
        col.className = "lip-curve-col";
        const lh = Math.max(10, Math.round((lCurve[i] || 0) * 100));
        const vh = Math.max(10, Math.round((vCurve[i] || 0) * 100));
        col.innerHTML = `<i class="lc-lip" style="height:${lh}%"></i><i class="lc-voc" style="height:${vh}%"></i>`;
        elements.lipCurveWrap.append(col);
      }
    }
  }

  // Render beat ticks on music track shifted by exact musicOffset & musicDelay
  elements.musicTrack.replaceChildren();
  const total = Math.max(1, sequenceDuration());
  if (!hasMusic) {
    const empty = document.createElement("div");
    empty.className = "music-empty";
    empty.textContent = "A música certa eleva o ritmo da edição — clique em ＋ Adicionar música";
    elements.musicTrack.append(empty);
  } else if (!state.musicEnabled) {
    const empty = document.createElement("div");
    empty.className = "music-empty";
    empty.textContent = `${state.music.name} está retirada do vídeo · clique em ＋ Incluir música para ativar`;
    elements.musicTrack.append(empty);
  } else if (state.beats.length) {
    for (const beat of state.beats) {
      const timelinePos = beat - offset + delay;
      if (timelinePos < 0 || timelinePos > total) continue;
      const tick = document.createElement("span");
      tick.className = "beat-tick";
      tick.style.left = `${(timelinePos / total) * 100}%`;
      elements.musicTrack.append(tick);
    }
  }
}

function renderMotionResults(transitions) {
  elements.motion.replaceChildren();
  transitions.forEach((tr, idx) => {
    const meta = TRANSITION_META[tr.transitionType] || { short: "✦", label: tr.transitionType };
    const card = document.createElement("article");
    card.className = "motion-card";
    card.title = "Clique para editar esta transição na timeline";
    card.innerHTML =
      `<div class="motion-heading"><span>#${idx + 1} · ${escapeHtml(tr.from)} → ${escapeHtml(tr.to)}</span>` +
      `<strong class="motion-score">${tr.score === null ? "—" : `${tr.score}%`}</strong></div>` +
      `<div class="motion-badges">` +
        `<span class="diag-pill trans">${meta.short} ${escapeHtml(meta.label)} ${tr.transitionDuration > 0 ? `${tr.transitionDuration.toFixed(2)}s` : ""}</span>` +
        `<span class="diag-pill cam">${escapeHtml(tr.relationshipLabel || tr.label)}</span>` +
        (tr.colorScore !== null ? `<span class="diag-pill">Cor ${tr.colorScore}%</span>` : "") +
        (tr.motionScore !== null ? `<span class="diag-pill">Fluxo ${tr.motionScore}%</span>` : "") +
      `</div>` +
      `<p class="motion-label">${escapeHtml(tr.reason || tr.label)}</p>` +
      `<span class="motion-directions">Saída: ${escapeHtml(tr.exitDirection)} · Entrada: ${escapeHtml(tr.entryDirection)}</span>`;

    card.addEventListener("click", () => {
      state.selectedJunctionIndex = idx;
      renderTimeline();
      renderJunctionInspector();
      elements.junctionInspector.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
    elements.motion.append(card);
  });
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ======================== IMPORT & SPLIT INTO SCENES ========================

function clipToVaultPayload(clip) {
  return {
    title: `${clip.sceneGroup || "Cena"} · ${clip.name.replace(/\.[^.]+$/, "")}`,
    sourceVideoName: clip.sourceVideoName || clip.name,
    sourcePath: clip.path,
    start: clip.start,
    duration: clip.duration,
    sourceDuration: clip.sourceDuration,
    width: clip.width,
    height: clip.height,
    fps: clip.fps || 30,
    hasAudio: clip.hasAudio,
    sceneGroup: clip.sceneGroup || "Cena A",
    motionLabel: clip.motionLabel || "estático",
    lighting: clip.lighting || "Neutro",
    qualityScore: clip.qualityScore || 80,
  };
}

async function addVideos(filePaths) {
  let added = 0;
  for (const filePath of filePaths) {
    try {
      const info = await api.inspect(filePath);
      if (!Number.isFinite(info.duration) || info.duration <= 0) {
        throw new Error(`O vídeo ${filePath} não tem uma duração válida.`);
      }
      const name = filePath.split(/[\\/]/).pop();
      clips.push({
        uid: nextUid(),
        path: filePath,
        sourceVideoName: name,
        name,
        duration: Number(info.duration.toFixed(2)), // Preserve full duration by default!
        sourceDuration: Number(info.duration.toFixed(2)),
        start: 0,
        width: info.width,
        height: info.height,
        fps: info.fps || 30,
        hasAudio: info.hasAudio,
        fileUrl: info.fileUrl,
        thumbUrl: info.thumbUrl,
        sceneGroup: null,
        motionLabel: null,
        lighting: null,
        colorAdjust: null,
      });
      added++;
    } catch (error) {
      showToast(error.message);
    }
  }
  if (added) {
    render();
    await loadClipIntoPreview(clips.length - added, false, 0);
    setStatus(
      `${added} ${added === 1 ? "vídeo adicionado" : "vídeos adicionados"} com duração completa. Use <b>⚡ Separar Cenas</b> para dividir em takes reutilizáveis ou <b>✳ União Perfeita IA</b> para unir perfeitamente.`,
      true,
    );
  }
}

async function runSceneDetection(targetClips) {
  if (!targetClips.length) {
    showToast("Adicione pelo menos um vídeo antes de detectar cenas e câmeras.");
    return;
  }
  stopPlayback();
  setBusy(true);
  state.detectedSceneBatch = [];
  elements.scenes.replaceChildren();

  let totalCuts = 0;
  let cameraCuts = 0;
  let sceneChanges = 0;

  try {
    for (const clip of targetClips) {
      setStatus(`Analisando cenas, ângulos de câmera e fluxo em ${clip.name}…`);
      const result = await api.detectScenes({
        filePath: clip.path,
        duration: clip.sourceDuration,
      });
      totalCuts += result.cuts.length;
      cameraCuts += result.cuts.filter((c) => c.type === "camera_cut").length;
      sceneChanges += result.cuts.filter((c) => c.type === "different_scene").length;

      for (const shot of result.shots) {
        state.detectedSceneBatch.push({
          clipUid: clip.uid,
          sourcePath: clip.path,
          sourceVideoName: clip.sourceVideoName || clip.name,
          width: clip.width,
          height: clip.height,
          fps: clip.fps || 30,
          hasAudio: clip.hasAudio,
          sourceDuration: clip.sourceDuration,
          fileUrl: clip.fileUrl,
          shot,
          checked: !shot.isBlank,
        });
      }
    }

    renderDetectedScenesDrawer(totalCuts, sceneChanges, cameraCuts);
    setStatus(
      `IA identificou <b>${state.detectedSceneBatch.length} cenas separadas</b> (${sceneChanges} mudanças de cena · ${cameraCuts} cortes de câmera). Aplique na timeline ou salve no Cofre para reutilizar sempre!`,
      true,
    );
  } catch (error) {
    setStatus("Não foi possível analisar as cenas.");
    showToast(error.message);
  } finally {
    setBusy(false);
  }
}

function renderDetectedScenesDrawer(totalCuts, sceneChanges, cameraCuts) {
  elements.scenes.replaceChildren();
  if (!state.detectedSceneBatch.length) {
    elements.sceneStudio.hidden = true;
    return;
  }
  elements.sceneStudio.hidden = false;
  elements.sceneStudioTitle.textContent =
    `${state.detectedSceneBatch.length} takes separados detectados (${sceneChanges} mudanças de cena · ${cameraCuts} trocas de câmera)`;
  elements.sceneStudioSub.textContent =
    "Desmarque takes indesejados (como telas pretas) e clique em Aplicar na Timeline ou Salvar no Cofre Reutilizável.";

  state.detectedSceneBatch.forEach((entry, idx) => {
    const s = entry.shot;
    const card = document.createElement("div");
    card.className = "scene-card";
    const cutBadgeText =
      s.cutTypeIn === "different_scene"
        ? "NOVA CENA"
        : s.cutTypeIn === "camera_cut"
          ? "TROCA CÂMERA"
          : "INÍCIO";
    const isSceneBadge = s.cutTypeIn === "different_scene";

    card.innerHTML =
      `<div class="scene-card-thumb" title="Clique para pré-visualizar este take">` +
        (s.thumbUrl ? `<img src="${s.thumbUrl}" alt="">` : "") +
        `<input type="checkbox" class="scene-card-check" ${entry.checked ? "checked" : ""}>` +
        `<span class="scene-card-cutbadge${isSceneBadge ? " scene" : ""}">${cutBadgeText}</span>` +
        `<span class="vault-dur">${s.duration.toFixed(1)}s</span>` +
      `</div>` +
      `<div class="scene-card-body">` +
        `<div class="scene-card-top"><span>${escapeHtml(s.sceneGroup)} · #${idx + 1}</span><span>${s.qualityScore}% Q</span></div>` +
        `<div class="scene-card-sub">${escapeHtml(s.motionLabel)} · ${escapeHtml(s.lighting)}</div>` +
        `<div class="scene-card-sub">${s.start.toFixed(1)}s–${s.end.toFixed(1)}s · ${escapeHtml(entry.sourceVideoName)}</div>` +
      `</div>`;

    const check = card.querySelector(".scene-card-check");
    check.addEventListener("change", () => {
      entry.checked = check.checked;
    });

    card.querySelector(".scene-card-thumb").addEventListener("click", (e) => {
      if (e.target === check) return;
      previewRawSegment(entry.fileUrl, entry.sourcePath, s.start, s.duration, `${s.sceneGroup} · ${entry.sourceVideoName}`, entry.width, entry.height);
    });

    elements.scenes.append(card);
  });
}

async function previewRawSegment(fileUrl, filePath, start, duration, title, width, height) {
  stopPlayback();
  elements.previewEmpty.hidden = true;
  elements.preview.classList.add("visible");
  elements.previewName.textContent = `Prévia rápida: ${title}`;
  elements.previewCaption.textContent = `${start.toFixed(1)}s → ${(start + duration).toFixed(1)}s (${duration.toFixed(1)}s)`;
  elements.resolution.textContent = `${width}×${height}`;
  syncAudioVolumes();

  if (elements.preview.dataset.clipPath !== filePath) {
    elements.preview.dataset.clipPath = filePath;
    elements.preview.src = fileUrl;
    await new Promise((resolve) => {
      elements.preview.addEventListener("loadedmetadata", resolve, { once: true });
      elements.preview.addEventListener("error", resolve, { once: true });
    });
  }
  try {
    elements.preview.currentTime = start;
    await elements.preview.play();
  } catch {}
}

function applyDetectedScenesToTimeline() {
  const selected = state.detectedSceneBatch.filter((e) => e.checked);
  if (!selected.length) {
    showToast("Marque pelo menos uma cena para aplicar na timeline.");
    return;
  }

  // Group by parent clipUid so each split source clip is replaced cleanly in place
  const grouped = new Map();
  for (const entry of selected) {
    if (!grouped.has(entry.clipUid)) grouped.set(entry.clipUid, []);
    grouped.get(entry.clipUid).push(entry);
  }

  const nextClips = [];
  for (const clip of clips) {
    if (grouped.has(clip.uid)) {
      const entries = grouped.get(clip.uid);
      entries.forEach((entry, idx) => {
        const s = entry.shot;
        nextClips.push({
          uid: nextUid(),
          path: entry.sourcePath,
          sourceVideoName: entry.sourceVideoName,
          name: `${s.sceneGroup} #${idx + 1} · ${entry.sourceVideoName.replace(/\.[^.]+$/, "")}`,
          start: s.start,
          duration: s.duration,
          sourceDuration: entry.sourceDuration,
          width: entry.width,
          height: entry.height,
          fps: entry.fps,
          hasAudio: entry.hasAudio,
          fileUrl: entry.fileUrl,
          thumbUrl: s.thumbUrl || clip.thumbUrl,
          sceneGroup: s.sceneGroup,
          motionLabel: s.motionLabel,
          lighting: s.lighting,
          qualityScore: s.qualityScore,
          colorAdjust: null,
        });
      });
    } else {
      nextClips.push(clip);
    }
  }

  clips.splice(0, clips.length, ...nextClips);
  state.transitions = [];
  state.selectedClipIndex = 0;
  elements.sceneStudio.hidden = true;
  render();
  loadClipIntoPreview(0, false, 0);
  showToast(`${selected.length} cenas aplicadas na timeline! Agora clique em "União Perfeita IA" para conectar tudo.`);
}

async function saveDetectedScenesToVault(materialize = false) {
  const selected = state.detectedSceneBatch.filter((e) => e.checked);
  if (!selected.length) {
    showToast("Marque pelo menos uma cena para salvar no Cofre.");
    return;
  }
  setBusy(true);
  setStatus(
    materialize
      ? `Salvando e renderizando ${selected.length} takes MP4 avulsos no Cofre de Cenas…`
      : `Catalogando ${selected.length} cenas separadas no Cofre Reutilizável…`,
  );
  try {
    const payload = selected.map((entry, idx) => ({
      title: `${entry.shot.sceneGroup} #${idx + 1} · ${entry.sourceVideoName.replace(/\.[^.]+$/, "")}`,
      sourceVideoName: entry.sourceVideoName,
      sourcePath: entry.sourcePath,
      start: entry.shot.start,
      duration: entry.shot.duration,
      sourceDuration: entry.sourceDuration,
      thumbTime: entry.shot.thumbTime,
      width: entry.width,
      height: entry.height,
      fps: entry.fps,
      hasAudio: entry.hasAudio,
      sceneGroup: entry.shot.sceneGroup,
      motionLabel: entry.shot.motionLabel,
      lighting: entry.shot.lighting,
      qualityScore: entry.shot.qualityScore,
      cutTypeIn: entry.shot.cutTypeIn,
      cutTypeOut: entry.shot.cutTypeOut,
    }));
    const saved = await api.saveShotsToVault({
      shots: payload,
      materialize,
      projectOrigin: elements.projectName.value.trim() || "Projeto Expert",
    });
    await refreshVault();
    switchDockTab("vault");
    showToast(`${saved.length} cenas guardadas no Cofre! Reutilize em qualquer projeto.`);
    setStatus(`${saved.length} cenas adicionadas ao Cofre de Cenas Reutilizáveis${materialize ? " como arquivos MP4 independentes" : ""}.`);
  } catch (err) {
    showToast(`Erro ao salvar no Cofre: ${err.message}`);
  } finally {
    setBusy(false);
  }
}

// ======================== AI PERFECT JOIN & FLOW ORDER ========================

async function runPerfectAiJoin() {
  if (clips.length < 2) {
    showToast("Adicione pelo menos dois clipes (ou use ⚡ Separar Cenas primeiro) para a União Perfeita IA.");
    return;
  }
  stopPlayback();
  setBusy(true);
  const preset = $("#ai-preset").value;
  setStatus("IA analisando histogramas HSV, composição espacial, troca de câmera, fluxo óptico e exposição em cada emenda…");

  try {
    const analysis = await api.analyzeContinuity({
      clips: clips.map(({ path, name, start, duration, sourceDuration }) => ({
        path, name, start, duration, sourceDuration,
      })),
      preset,
    });

    // Apply safe AI seam trimming (removes stub camera cuts & blurry/blank edge frames!)
    let trimmedCount = 0;
    for (let i = 0; i < analysis.transitions.length; i++) {
      const tr = analysis.transitions[i];
      if (tr.recommendedTailTrim > 0.08 && clips[i].duration - tr.recommendedTailTrim >= 0.9) {
        clips[i].duration = Number((clips[i].duration - tr.recommendedTailTrim).toFixed(2));
        trimmedCount++;
      }
      if (tr.recommendedHeadTrim > 0.08 && clips[i + 1].duration - tr.recommendedHeadTrim >= 0.9) {
        clips[i + 1].start = Number((clips[i + 1].start + tr.recommendedHeadTrim).toFixed(2));
        clips[i + 1].duration = Number((clips[i + 1].duration - tr.recommendedHeadTrim).toFixed(2));
        trimmedCount++;
      }
    }

    // Apply per-clip AI profile & Color Harmonization adjustments
    analysis.clipProfiles.forEach((prof, idx) => {
      if (!clips[idx]) return;
      clips[idx].lighting = prof.lighting;
      clips[idx].motionLabel = prof.exitMotion !== "estático" ? prof.exitMotion : prof.entryMotion;
      clips[idx].colorAdjust = analysis.colorAdjustments[idx] || null;
    });

    // Apply per-junction AI transitions
    state.transitions = analysis.transitions.map((tr) => ({
      type: tr.transitionType,
      duration: tr.transitionDuration,
      relationship: tr.relationship,
      relationshipLabel: tr.relationshipLabel,
      reason: tr.reason,
      score: tr.score,
      colorScore: tr.colorScore,
      motionScore: tr.motionScore,
      exitDirection: tr.exitDirection,
      entryDirection: tr.entryDirection,
    }));

    render();
    renderMotionResults(analysis.transitions);

    const avgScore = Math.round(
      analysis.transitions.reduce((s, t) => s + (t.score || 0), 0) / Math.max(1, analysis.transitions.length),
    );
    const hardCuts = state.transitions.filter((t) => t.type === "cut").length;
    const blended = state.transitions.length - hardCuts;
    const colorMatched = clips.filter((c) => Boolean(c.colorAdjust)).length;

    setStatus(
      `<b>União Perfeita IA concluída (score médio ${avgScore}%)</b>: ${hardCuts} match-cuts/cortes de câmera, ${blended} transições cinematográficas adaptativas, ${trimmedCount} emendas refinadas e ${colorMatched} clipes harmonizados em cor e luz.`,
      true,
    );
    showToast(`União Perfeita IA aplicada! Score médio de continuidade: ${avgScore}%`);
  } catch (error) {
    setStatus("Falha na análise de união IA.");
    showToast(error.message);
  } finally {
    setBusy(false);
  }
}

async function runOptimizeOrder() {
  if (clips.length < 3) {
    showToast("Adicione pelo menos 3 clipes para a IA calcular a melhor ordem de fluxo.");
    return;
  }
  stopPlayback();
  setBusy(true);
  setStatus("IA calculando matriz de afinidade visual, cor e direção de movimento entre todos os clipes…");
  try {
    const res = await api.optimizeOrder(
      clips.map(({ path, name, start, duration, sourceDuration }) => ({
        path, name, start, duration, sourceDuration,
      })),
    );
    if (!res.improved) {
      setStatus(`A ordem atual já possui excelente continuidade visual (${res.beforeScore}%).`);
      showToast("Sua sequência já está na melhor ordem de fluxo!");
      return;
    }
    const reordered = res.order.map((idx) => clips[idx]);
    clips.splice(0, clips.length, ...reordered);
    state.selectedClipIndex = 0;
    render();
    showToast(`Ordem otimizada pela IA: continuidade subiu de ${res.beforeScore}% para ${res.afterScore}%!`);
    await runPerfectAiJoin();
  } catch (error) {
    showToast(error.message);
  } finally {
    setBusy(false);
  }
}

// ======================== SPLIT AT PLAYHEAD ========================

async function splitClipAtPlayhead() {
  if (!clips.length) return;
  const idx = state.selectedClipIndex;
  const clip = clips[idx];
  const cur = elements.preview.currentTime || clip.start;
  const offset = cur - clip.start;

  if (offset < 0.45 || clip.duration - offset < 0.45) {
    showToast("Posicione o playhead pelo menos 0.5s longe das pontas do clipe para dividir.");
    return;
  }

  stopPlayback();
  pushHistorySnapshot();
  const firstDur = Number(offset.toFixed(2));
  const secondStart = Number((clip.start + offset).toFixed(2));
  const secondDur = Number((clip.duration - offset).toFixed(2));

  clip.duration = firstDur;
  let thumb2 = clip.thumbUrl;
  try {
    thumb2 = await api.generateThumbnail(clip.path, secondStart + secondDur * 0.35);
  } catch {}

  const secondClip = {
    ...clip,
    grade: clip.grade ? JSON.parse(JSON.stringify(clip.grade)) : undefined,
    uid: nextUid(),
    name: `${clip.name.replace(/ \(pt\d+\)$/, "")} (pt2)`,
    start: secondStart,
    duration: secondDur,
    thumbUrl: thumb2,
  };

  clips.splice(idx + 1, 0, secondClip);
  state.transitions.splice(idx, 0, {
    ...defaultTransition(),
    type: "cut",
    duration: 0,
    relationship: "same_scene",
    relationshipLabel: "Corte manual",
    reason: "Divisão manual no playhead.",
  });
  state.selectedClipIndex = idx + 1;
  render();
  await loadClipIntoPreview(idx + 1, false, 0);
  showToast(`Clipe dividido em ${secondStart.toFixed(1)}s!`);
}

// ======================== REUSABLE SHOT VAULT UI ========================

function switchDockTab(tab) {
  const isSeq = tab === "sequence";
  $("#tab-sequence").classList.toggle("active", isSeq);
  $("#tab-sequence").setAttribute("aria-selected", String(isSeq));
  $("#pane-sequence").classList.toggle("active", isSeq);

  $("#tab-vault").classList.toggle("active", !isSeq);
  $("#tab-vault").setAttribute("aria-selected", String(!isSeq));
  $("#pane-vault").classList.toggle("active", !isSeq);
}

async function refreshVault() {
  if (!api || typeof api.listVault !== "function") return;
  try {
    state.vaultItems = await api.listVault();
    elements.tabVaultCount.textContent = String(state.vaultItems.length);
    populateVaultSourceFilter();
    renderVault();
  } catch {}
}

function populateVaultSourceFilter() {
  const prev = elements.vaultSourceFilter.value;
  const sources = [...new Set(state.vaultItems.map((i) => i.sourceVideoName).filter(Boolean))];
  elements.vaultSourceFilter.replaceChildren();
  const allOpt = document.createElement("option");
  allOpt.value = "";
  allOpt.textContent = "Todos os vídeos";
  elements.vaultSourceFilter.append(allOpt);
  for (const src of sources) {
    const opt = document.createElement("option");
    opt.value = src;
    opt.textContent = src;
    elements.vaultSourceFilter.append(opt);
  }
  if (sources.includes(prev)) elements.vaultSourceFilter.value = prev;
}

function getFilteredVaultItems() {
  const query = elements.vaultSearch.value.trim().toLowerCase();
  const source = elements.vaultSourceFilter.value;
  return state.vaultItems.filter((item) => {
    if (state.vaultFavOnly && !item.favorite) return false;
    if (source && item.sourceVideoName !== source) return false;
    if (query) {
      const hay = `${item.title} ${item.sourceVideoName} ${item.sceneGroup} ${item.motionLabel} ${item.lighting} ${item.projectOrigin}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

function insertVaultItemIntoTimeline(item) {
  if (!item.available || !item.effectivePath) {
    showToast("O arquivo original desta cena não foi encontrado. Materialize takes como MP4 para independência total.");
    return;
  }
  clips.push({
    uid: nextUid(),
    path: item.effectivePath,
    sourceVideoName: item.sourceVideoName,
    name: item.title,
    start: item.effectiveStart,
    duration: item.duration,
    sourceDuration: item.isMaterialized ? item.duration : item.sourceDuration,
    width: item.width,
    height: item.height,
    fps: item.fps || 30,
    hasAudio: item.hasAudio,
    fileUrl: item.fileUrl,
    thumbUrl: item.thumbUrl,
    sceneGroup: item.sceneGroup,
    motionLabel: item.motionLabel,
    lighting: item.lighting,
    qualityScore: item.qualityScore,
    colorAdjust: null,
  });
  render();
  loadClipIntoPreview(clips.length - 1, false, 0);
}

function renderVault() {
  const filtered = getFilteredVaultItems();
  elements.vaultStats.textContent = `${filtered.length} de ${state.vaultItems.length} cenas reutilizáveis`;
  elements.vaultGrid.replaceChildren();

  if (!filtered.length) {
    const empty = document.createElement("div");
    empty.className = "vault-empty";
    empty.innerHTML = state.vaultItems.length
      ? "<strong>Nenhuma cena corresponde ao filtro.</strong><p>Limpe a busca ou altere o vídeo de origem.</p>"
      : "<strong>Seu Cofre de Cenas está vazio.</strong><p>Use <b>⚡ Separar Cenas</b> em qualquer vídeo ou exporte um projeto para catalogar automaticamente cada cena reutilizável aqui.</p>";
    elements.vaultGrid.append(empty);
    return;
  }

  for (const item of filtered) {
    const card = document.createElement("article");
    card.className = `vault-card${item.available ? "" : " missing"}`;
    card.innerHTML =
      `<div class="vault-thumb-wrap" title="Clique para pré-visualizar este take">` +
        (item.thumbUrl ? `<img src="${item.thumbUrl}" alt="">` : "") +
        `<span class="vault-badge">${escapeHtml(item.sceneGroup || "Cena")}</span>` +
        (item.isMaterialized ? '<span class="vault-mp4-pill">MP4</span>' : "") +
        `<span class="vault-dur">${item.duration.toFixed(1)}s</span>` +
      `</div>` +
      `<div class="vault-body">` +
        `<div class="vault-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>` +
        `<div class="vault-meta" title="${escapeHtml(item.sourceVideoName)}">${escapeHtml(item.motionLabel || "estático")} · ${escapeHtml(item.projectOrigin || item.sourceVideoName)}</div>` +
        `<div class="vault-card-actions">` +
          `<button class="vault-add-btn" title="Reutilizar esta cena na timeline atual">＋ Timeline</button>` +
          `<button class="vault-icon-btn mp4-btn" title="Exportar esta cena como arquivo MP4 avulso">MP4</button>` +
          `<button class="vault-icon-btn fav-btn${item.favorite ? " fav" : ""}" title="Favoritar cena">★</button>` +
          `<button class="vault-icon-btn del-btn" title="Remover do Cofre">×</button>` +
        `</div>` +
      `</div>`;

    card.querySelector(".vault-thumb-wrap").addEventListener("click", () => {
      if (!item.available) {
        showToast("Arquivo de origem indisponível.");
        return;
      }
      previewRawSegment(item.fileUrl, item.effectivePath, item.effectiveStart, item.duration, item.title, item.width, item.height);
    });

    card.querySelector(".vault-add-btn").addEventListener("click", () => {
      insertVaultItemIntoTimeline(item);
      showToast(`"${item.title}" reutilizada na timeline!`);
    });

    card.querySelector(".mp4-btn").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const res = await api.materializeVaultShot(item.id, true);
        if (!res.canceled) {
          await refreshVault();
          showToast(`Take MP4 exportado: ${res.filePath}`);
        }
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
      }
    });

    card.querySelector(".fav-btn").addEventListener("click", async () => {
      try {
        await api.updateVaultShot(item.id, { favorite: !item.favorite });
        await refreshVault();
      } catch (err) {
        showToast(err.message);
      }
    });

    card.querySelector(".del-btn").addEventListener("click", async () => {
      try {
        await api.deleteVaultShot(item.id);
        await refreshVault();
      } catch (err) {
        showToast(err.message);
      }
    });

    elements.vaultGrid.append(card);
  }
}

// ======================== MUSIC & BEAT SYNC ========================

async function loadMusic(filePath, extractedFrom = null) {
  state.music = {
    path: filePath,
    fileUrl: `file:///${filePath.replace(/\\/g, "/")}`,
    name: filePath.split(/[\\/]/).pop(),
    bpm: null,
    extractedFrom,
  };
  state.musicEnabled = true;
  state.musicOffset = 0;
  state.musicDelay = 0;
  state.lipSyncResult = null;
  state.beats = [];
  state.strongBeats = [];
  if (!extractedFrom) state.restoreOriginalAudioOnRemove = false;
  render();
  setStatus("Analisando batidas e pulsos musicais da trilha…");
  try {
    const result = await api.detectBeats(filePath);
    state.beats = result.beats || [];
    state.strongBeats = result.strongBeats || [];
    state.music.bpm = result.bpm;
    setStatus(
      state.beats.length
        ? `${state.beats.length} batidas detectadas (${state.strongBeats.length} fortes) · ~${result.bpm || "—"} BPM. Clique em Sincronizar Batidas para travar os cortes no ritmo!`
        : "Não foram encontrados pulsos musicais claros. Você ainda pode usar a trilha livremente.",
    );
    render();
  } catch (error) {
    setStatus("Não foi possível analisar as batidas da trilha.");
    showToast(error.message);
  }
}

function syncCutsToBeats() {
  if (!clips.length) {
    showToast("Adicione vídeos para sincronizar com as batidas.");
    return;
  }
  if (!state.beats.length) {
    showToast("Adicione e aguarde a análise de uma trilha sonora primeiro.");
    return;
  }

  syncTransitionsArray();
  const beatPool = state.strongBeats.length >= clips.length ? state.strongBeats : state.beats;
  let elapsed = 0;
  let synced = 0;

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const transOverlap = i < state.transitions.length && state.transitions[i].type !== "cut"
      ? state.transitions[i].duration || 0
      : 0;
    const maxDur = Math.min(clip.sourceDuration - clip.start, 10);
    const target = Math.min(Math.max(1.5, clip.duration), maxDur, 4.5);

    let best = null;
    let bestDist = Infinity;
    for (const beat of beatPool) {
      const candidateDur = beat - elapsed + transOverlap;
      if (candidateDur < 1.0 || candidateDur > maxDur) continue;
      const dist = Math.abs(candidateDur - target);
      if (dist < bestDist) {
        best = candidateDur;
        bestDist = dist;
      }
    }

    if (best !== null) {
      clip.duration = Number(best.toFixed(2));
      elapsed += clip.duration - transOverlap;
      synced++;
    } else {
      clip.duration = Number(target.toFixed(2));
      elapsed += clip.duration - transOverlap;
    }
  }

  render();
  setStatus(
    synced
      ? `${synced} ${synced === 1 ? "corte travado" : "cortes travados"} nas batidas fortes da música (~${state.music?.bpm || "—"} BPM).`
      : "Não houve batidas compatíveis com a duração dos clipes.",
  );
}

let neuralFaceLandmarker = null;
const OUTER_LIP_INDICES = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];

async function getNeuralFaceLandmarker() {
  if (neuralFaceLandmarker) return neuralFaceLandmarker;
  const bundleUrl = new URL("../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs", window.location.href).href;
  const wasmUrl = new URL("../node_modules/@mediapipe/tasks-vision/wasm", window.location.href).href;
  const modelUrl = new URL("../assets/models/face_landmarker.task", window.location.href).href;
  const vision = await import(bundleUrl);
  const fileset = await vision.FilesetResolver.forVisionTasks(wasmUrl);
  const commonOpts = {
    runningMode: "IMAGE",
    numFaces: 1,
    outputFaceBlendshapes: true,
    minFaceDetectionConfidence: 0.30,
    minFacePresenceConfidence: 0.30,
    minTrackingConfidence: 0.30,
  };
  try {
    neuralFaceLandmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
      ...commonOpts,
      baseOptions: { modelAssetPath: modelUrl, delegate: "GPU" },
    });
  } catch {
    neuralFaceLandmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
      ...commonOpts,
      baseOptions: { modelAssetPath: modelUrl, delegate: "CPU" },
    });
  }
  return neuralFaceLandmarker;
}

function seekOffscreenVideo(videoEl, sec) {
  return new Promise((resolve) => {
    const clamped = Math.max(0, Math.min(Math.max(0, (videoEl.duration || 10) - 0.04), sec));
    if (Math.abs(videoEl.currentTime - clamped) < 0.008) { resolve(); return; }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      videoEl.removeEventListener("seeked", done);
      resolve();
    };
    videoEl.addEventListener("seeked", done, { once: true });
    setTimeout(done, 450);
    videoEl.currentTime = clamped;
  });
}

async function extractNeuralLipSequence(clipList, requestedFps = null) {
  const landmarker = await getNeuralFaceLandmarker();
  const offVid = document.createElement("video");
  offVid.muted = true;
  offVid.playsInline = true;
  offVid.preload = "auto";
  const offCv = document.createElement("canvas");
  const offCtx = offCv.getContext("2d", { willReadFrequently: true });

  const totalSeqDur = clipList.reduce((acc, c) => acc + Math.max(0.4, Number(c.duration) || 1), 0);
  const maxTotalSec = 60;
  const targetFps = requestedFps || (totalSeqDur <= 22 ? 12 : totalSeqDur <= 42 ? 10 : 8);
  let usedSec = 0;
  const neuralClips = [];

  for (let ci = 0; ci < clipList.length; ci++) {
    if (usedSec >= maxTotalSec) break;
    const clip = clipList[ci];
    const dur = Math.min(maxTotalSec - usedSec, Math.max(0.4, Number(clip.duration) || 1));
    setStatus(`Visão Neural 478pts · rastreando lábios no clipe ${ci + 1}/${clipList.length}…`);

    offVid.src = clip.fileUrl;
    await new Promise((resolve) => {
      const done = () => { offVid.removeEventListener("loadeddata", done); offVid.removeEventListener("error", done); resolve(); };
      offVid.addEventListener("loadeddata", done, { once: true });
      offVid.addEventListener("error", done, { once: true });
      setTimeout(done, 2500);
    });

    const vw = offVid.videoWidth || clip.width || 640;
    const vh = offVid.videoHeight || clip.height || 360;
    const scale = Math.min(1, 320 / Math.max(vw, vh));
    offCv.width = Math.max(64, Math.round(vw * scale));
    offCv.height = Math.max(64, Math.round(vh * scale));

    const frameCount = Math.max(4, Math.round(dur * targetFps));
    const openness = [];
    let detectedFrames = 0;
    let maxJawOpen = 0;
    let maxMar = 0;
    let maxOpenScore = 0;
    let bestMouthBox = null;
    let bestFaceBox = null;
    let bestContour = null;
    let bestFrameOpen = -1;

    for (let f = 0; f < frameCount; f++) {
      const t = (clip.start || 0) + f / targetFps;
      await seekOffscreenVideo(offVid, t);
      offCtx.drawImage(offVid, 0, 0, offCv.width, offCv.height);
      const res = landmarker.detect(offCv);

      if (res && res.faceLandmarks && res.faceLandmarks.length) {
        detectedFrames++;
        const lm = res.faceLandmarks[0];
        const bsList = res.faceBlendshapes && res.faceBlendshapes[0] ? res.faceBlendshapes[0].categories : [];
        const bs = {};
        for (const cat of bsList) bs[cat.categoryName] = cat.score;

        const jawOpen = bs.jawOpen || 0;
        const mouthFunnel = bs.mouthFunnel || 0;
        const mouthPucker = bs.mouthPucker || 0;
        const upperUp = ((bs.mouthUpperUpLeft || 0) + (bs.mouthUpperUpRight || 0)) * 0.5;
        const lowerDown = ((bs.mouthLowerDownLeft || 0) + (bs.mouthLowerDownRight || 0)) * 0.5;

        // True multi-point anatomical Mouth Aspect Ratio (3 inner lip pairs vs mouth corners #78/#308)
        const vCenter = Math.hypot(lm[13].x - lm[14].x, lm[13].y - lm[14].y);
        const vLeft = Math.hypot(lm[82].x - lm[87].x, lm[82].y - lm[87].y);
        const vRight = Math.hypot(lm[312].x - lm[317].x, lm[312].y - lm[317].y);
        const vSep = (vCenter * 0.5 + vLeft * 0.25 + vRight * 0.25);
        const hWid = Math.max(1e-4, Math.hypot(lm[78].x - lm[308].x, lm[78].y - lm[308].y));
        const mar = Math.min(1, (vSep / hWid) * 2.15);

        const openScore = 0.58 * mar + 0.24 * jawOpen + 0.18 * Math.min(1, mouthFunnel + mouthPucker + upperUp + lowerDown);
        openness.push(openScore);
        if (jawOpen > maxJawOpen) maxJawOpen = jawOpen;
        if (mar > maxMar) maxMar = mar;
        if (openScore > maxOpenScore) maxOpenScore = openScore;

        if (openScore > bestFrameOpen) {
          bestFrameOpen = openScore;
          let mx0 = 1, my0 = 1, mx1 = 0, my1 = 0;
          const contour = [];
          for (const idx of OUTER_LIP_INDICES) {
            const pt = lm[idx];
            if (pt.x < mx0) mx0 = pt.x; if (pt.x > mx1) mx1 = pt.x;
            if (pt.y < my0) my0 = pt.y; if (pt.y > my1) my1 = pt.y;
            contour.push([Number(pt.x.toFixed(4)), Number(pt.y.toFixed(4))]);
          }
          const padX = Math.max(0.012, (mx1 - mx0) * 0.16);
          const padY = Math.max(0.014, (my1 - my0) * 0.22);
          bestMouthBox = {
            x: Number(Math.max(0, mx0 - padX).toFixed(3)),
            y: Number(Math.max(0, my0 - padY).toFixed(3)),
            w: Number(Math.min(1, mx1 - mx0 + padX * 2).toFixed(3)),
            h: Number(Math.min(1, my1 - my0 + padY * 2).toFixed(3)),
          };
          bestContour = contour;

          let fx0 = 1, fy0 = 1, fx1 = 0, fy1 = 0;
          for (let k = 0; k < lm.length; k += 4) {
            const pt = lm[k];
            if (pt.x < fx0) fx0 = pt.x; if (pt.x > fx1) fx1 = pt.x;
            if (pt.y < fy0) fy0 = pt.y; if (pt.y > fy1) fy1 = pt.y;
          }
          bestFaceBox = {
            x: Number(Math.max(0, fx0).toFixed(3)),
            y: Number(Math.max(0, fy0).toFixed(3)),
            w: Number(Math.min(1, fx1 - fx0).toFixed(3)),
            h: Number(Math.min(1, fy1 - fy0).toFixed(3)),
          };
        }
      } else {
        openness.push(0);
      }
    }

    // Subtract per-clip resting-lip floor (p10 of detected frames) so only real articulation drives sync
    const nonZero = openness.filter((v) => v > 0).sort((a, b) => a - b);
    const baseline = nonZero.length >= 4 ? nonZero[Math.floor(nonZero.length * 0.1)] * 0.75 : 0;
    const dynOpen = openness.map((v) => Math.max(0, v - baseline));
    const meanOpen = dynOpen.reduce((a, b) => a + b, 0) / Math.max(1, dynOpen.length);
    const openStd = Math.sqrt(dynOpen.reduce((a, b) => a + (b - meanOpen) ** 2, 0) / Math.max(1, dynOpen.length));

    // Build neural lip signal: relative openness + articulation velocity
    const signal = [];
    let activeCnt = 0;
    let localLipOnset = 0;
    let foundOnset = false;
    const activeThresh = Math.max(0.065, meanOpen + openStd * 0.35);
    for (let i = 0; i < dynOpen.length; i++) {
      const vel = i > 0 ? Math.abs(dynOpen[i] - dynOpen[i - 1]) * 3.0 : 0;
      const val = Number((0.62 * dynOpen[i] + 0.38 * vel).toFixed(4));
      signal.push(val);
      if (dynOpen[i] >= activeThresh) {
        activeCnt++;
        if (!foundOnset) {
          localLipOnset = Number((i / targetFps).toFixed(2));
          foundOnset = true;
        }
      }
    }

    const faceFound = detectedFrames >= Math.max(2, Math.round(frameCount * 0.15));
    const activeRatio = openness.length ? activeCnt / openness.length : 0;
    const isSinging = faceFound
      && (maxMar >= 0.22 || maxJawOpen >= 0.08 || maxOpenScore >= 0.16)
      && activeRatio >= 0.08
      && openStd >= 0.015;

    neuralClips.push({
      clipIndex: ci,
      faceFound,
      isSinging,
      maxJawOpen: Number(maxJawOpen.toFixed(3)),
      maxMar: Number(maxMar.toFixed(3)),
      openStd: Number(openStd.toFixed(4)),
      activeRatio: Number(activeRatio.toFixed(2)),
      localLipOnset,
      faceBox: bestFaceBox || { x: 0.3, y: 0.1, w: 0.4, h: 0.6 },
      mouthBox: bestMouthBox || { x: 0.41, y: 0.48, w: 0.18, h: 0.12 },
      lipContour: bestContour,
      signal,
    });
    usedSec += frameCount / targetFps;
  }

  offVid.removeAttribute("src");
  offVid.load();
  return { fps: targetFps, clips: neuralClips };
}

function getRenderedVideoRect() {
  const stage = elements.previewStage || (elements.preview && elements.preview.parentElement);
  if (!stage) return { x: 0, y: 0, w: 1, h: 1, stageW: 1, stageH: 1 };
  const stageW = stage.clientWidth || 1;
  const stageH = stage.clientHeight || 1;
  const clip = clips[state.selectedClipIndex];
  const vw = (elements.preview && elements.preview.videoWidth) || (clip && clip.width) || 16;
  const vh = (elements.preview && elements.preview.videoHeight) || (clip && clip.height) || 9;
  const stageAspect = stageW / stageH;
  const videoAspect = vw / vh;
  let drawW = stageW;
  let drawH = stageH;
  let offsetX = 0;
  let offsetY = 0;
  if (videoAspect > stageAspect) {
    drawH = stageW / videoAspect;
    offsetY = (stageH - drawH) * 0.5;
  } else {
    drawW = stageH * videoAspect;
    offsetX = (stageW - drawW) * 0.5;
  }
  return { x: offsetX, y: offsetY, w: drawW, h: drawH, stageW, stageH };
}

function showMouthTrackingHud(mouthBox, lipContour = null, clipInfo = null, persistDuringPlay = false) {
  if (!elements.lipHudBox || !mouthBox) return;
  clearTimeout(state.lipHudTimer);
  state.lastHudData = { mouthBox, lipContour, clipInfo };

  const vr = getRenderedVideoRect();
  const bx = vr.x + mouthBox.x * vr.w;
  const by = vr.y + mouthBox.y * vr.h;
  const bw = mouthBox.w * vr.w;
  const bh = mouthBox.h * vr.h;

  elements.lipHudBox.style.left = `${bx.toFixed(1)}px`;
  elements.lipHudBox.style.top = `${by.toFixed(1)}px`;
  elements.lipHudBox.style.width = `${bw.toFixed(1)}px`;
  elements.lipHudBox.style.height = `${bh.toFixed(1)}px`;
  if (elements.lipHudTag) {
    elements.lipHudTag.textContent = clipInfo
      ? (clipInfo.isSinging ? "◎ BOCA IA · CANTANDO" : "◎ ROSTO IA · B-ROLL")
      : "◎ BOCA IA";
  }
  elements.lipHudBox.hidden = false;
  if (elements.lipHudSvg && elements.lipHudPoly) {
    if (Array.isArray(lipContour) && lipContour.length >= 6) {
      elements.lipHudSvg.style.left = `${vr.x.toFixed(1)}px`;
      elements.lipHudSvg.style.top = `${vr.y.toFixed(1)}px`;
      elements.lipHudSvg.style.width = `${vr.w.toFixed(1)}px`;
      elements.lipHudSvg.style.height = `${vr.h.toFixed(1)}px`;
      elements.lipHudPoly.setAttribute("points", lipContour.map(([x, y]) => `${(x * 100).toFixed(2)},${(y * 100).toFixed(2)}`).join(" "));
      elements.lipHudSvg.hidden = false;
    } else {
      elements.lipHudSvg.hidden = true;
    }
  }
  if (elements.hudLip) elements.hudLip.hidden = false;
  state.lipHudPinned = Boolean(persistDuringPlay);
  if (!persistDuringPlay) {
    state.lipHudTimer = setTimeout(() => {
      elements.lipHudBox.hidden = true;
      if (elements.lipHudSvg) elements.lipHudSvg.hidden = true;
      if (elements.hudLip) elements.hudLip.hidden = true;
      state.lipHudPinned = false;
    }, 8000);
  }
}

window.addEventListener("resize", () => {
  if (state.lastHudData && elements.lipHudBox && !elements.lipHudBox.hidden) {
    showMouthTrackingHud(
      state.lastHudData.mouthBox,
      state.lastHudData.lipContour,
      state.lastHudData.clipInfo,
      state.lipHudPinned,
    );
  }
  if (state.safeZoneVisible) updateSafeZoneOverlay();
});

// ======================== VIRAL CLIPPER, AUTO-REFRAME 9:16, WHISPER CAPTIONS & SOCIAL KIT ========================

const CAPTION_PRESET_COLORS = {
  hormozi: "#FFE600",
  mrbeast: "#00FF66",
  neon: "#4ADEFF",
  cinema: "#D8FF6B",
  karaoke: "#FFD15C",
};

function updateSafeZoneOverlay() {
  if (!elements.safeZoneOverlay || !elements.safeZoneFrame) return;
  elements.safeZoneOverlay.hidden = !state.safeZoneVisible;
  if (elements.safeZoneToggle) elements.safeZoneToggle.classList.toggle("active", state.safeZoneVisible);
  if (!state.safeZoneVisible) return;

  const vr = getRenderedVideoRect();
  const clip = clips[state.selectedClipIndex];
  const focusX = clip && Number.isFinite(clip.focusX) ? clip.focusX : 0.5;
  const profile = $("#export-profile") ? $("#export-profile").value : "1080p_vertical";
  const targetRatio = profile === "1080p_portrait" ? 4 / 5 : profile === "1080p_square" ? 1 : 9 / 16;

  let fw = vr.h * targetRatio;
  let fh = vr.h;
  if (fw > vr.w) {
    fw = vr.w;
    fh = vr.w / targetRatio;
  }
  const idealLeft = vr.x + focusX * vr.w - fw * 0.5;
  const clampedLeft = Math.max(vr.x, Math.min(vr.x + vr.w - fw, idealLeft));
  const clampedTop = vr.y + (vr.h - fh) * 0.5;

  elements.safeZoneFrame.style.left = `${clampedLeft.toFixed(1)}px`;
  elements.safeZoneFrame.style.top = `${clampedTop.toFixed(1)}px`;
  elements.safeZoneFrame.style.width = `${fw.toFixed(1)}px`;
  elements.safeZoneFrame.style.height = `${fh.toFixed(1)}px`;
  const lbl = elements.safeZoneFrame.querySelector(".safe-zone-label");
  if (lbl) {
    lbl.textContent = profile === "1080p_portrait"
      ? "4:5 FEED VERTICAL"
      : profile === "1080p_square"
        ? "1:1 QUADRADO"
        : "9:16 REELS / SHORTS / TIKTOK";
  }
}

function buildClientCaptionGroups(words, maxWordsPerGroup = 3) {
  if (!Array.isArray(words) || !words.length) return [];
  const limit = Math.max(1, Math.min(7, Number(maxWordsPerGroup) || 3));
  const groups = [];
  let cur = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = cur.length ? cur[cur.length - 1] : null;
    const gap = prev ? w.start - prev.end : 0;
    const prevEnds = prev && /[.!?…,:;]$/.test(prev.word);
    const chars = cur.reduce((a, x) => a + x.word.length + 1, 0);
    if (cur.length >= limit || (cur.length > 0 && (gap > 0.55 || prevEnds || chars + w.word.length > 26))) {
      groups.push({ start: cur[0].start, end: cur[cur.length - 1].end, words: cur });
      cur = [];
    }
    cur.push(w);
  }
  if (cur.length) groups.push({ start: cur[0].start, end: cur[cur.length - 1].end, words: cur });
  return groups;
}

function updateLiveCaptionPreview(seqPos) {
  if (!elements.liveCaptionStage || !elements.liveCaptionLine) return;
  const cap = state.captions;
  if (!cap.enabled || !cap.words.length) {
    elements.liveCaptionStage.hidden = true;
    return;
  }
  const groups = buildClientCaptionGroups(cap.words, cap.wordsPerLine);
  const t = Math.max(0, Number(seqPos) || 0);
  const activeGroup = groups.find((g) => t >= g.start - 0.05 && t <= g.end + 0.14);
  if (!activeGroup) {
    elements.liveCaptionStage.hidden = true;
    return;
  }

  elements.liveCaptionStage.className = `live-caption-stage preset-${cap.preset} pos-${cap.position} size-${cap.fontSize}`;
  elements.liveCaptionStage.style.setProperty("--cap-accent", cap.accentColor || "#FFE600");
  elements.liveCaptionLine.replaceChildren();

  let activeIdx = activeGroup.words.findIndex((w) => t >= w.start - 0.04 && t <= w.end + 0.06);
  if (activeIdx < 0) activeIdx = activeGroup.words.length - 1;

  activeGroup.words.forEach((w, idx) => {
    const span = document.createElement("span");
    span.className = `live-cap-word${idx === activeIdx ? " is-active" : ""}`;
    span.textContent = w.word;
    elements.liveCaptionLine.append(span);
  });
  elements.liveCaptionStage.hidden = false;
}

function updateCaptionStatsUi() {
  const lbl = $("#cap-word-count");
  if (lbl) {
    const n = state.captions.words.length;
    lbl.textContent = n ? `${n} palavras sincronizadas · prontas para prévia e exportação` : "0 palavras sincronizadas";
  }
  updateLiveCaptionPreview(getCurrentSequencePosition());
  if (typeof renderTextEditWords === "function") renderTextEditWords();
}

let localWhisperPipeline = null;
async function getLocalWhisperPipeline(onProgress) {
  if (localWhisperPipeline) return localWhisperPipeline;
  const tfUrl = new URL("../node_modules/@huggingface/transformers/dist/transformers.web.min.js", window.location.href).href;
  const wasmDir = new URL("../node_modules/@huggingface/transformers/dist/", window.location.href).href;
  const tf = await import(tfUrl);
  if (tf.env) {
    tf.env.allowLocalModels = false;
    tf.env.useBrowserCache = true;
    if (tf.env.backends && tf.env.backends.onnx && tf.env.backends.onnx.wasm) {
      tf.env.backends.onnx.wasm.wasmPaths = wasmDir;
    }
  }
  localWhisperPipeline = await tf.pipeline("automatic-speech-recognition", "Xenova/whisper-tiny", {
    dtype: "q8",
    progress_callback: (info) => {
      if (typeof onProgress === "function" && info && info.status === "progress" && Number.isFinite(info.progress)) {
        onProgress(Math.round(info.progress));
      }
    },
  });
  return localWhisperPipeline;
}

async function runLocalWhisperTranscription() {
  if (!api || typeof api.extractAudioPcm16k !== "function") {
    showToast(desktopOnlyMessage);
    return;
  }
  if (!clips.length && !state.music) {
    showToast("Adicione um vídeo ou música antes de transcrever.");
    return;
  }
  stopPlayback();
  setBusy(true);
  elements.captionsStudio.hidden = false;
  try {
    setStatus("Carregando motor Whisper IA 100% local (na 1ª vez baixa o modelo compacto ~40MB e salva no PC)…");
    const transcriber = await getLocalWhisperPipeline((pct) => {
      setStatus(`Baixando modelo Whisper IA local (${pct}%)…`);
    });

    const sourceMode = $("#whisper-source").value;
    const useMusic = (sourceMode === "music" && state.music)
      || (sourceMode === "auto" && state.musicEnabled && state.music && !$("#keep-original-audio").checked);
    const langVal = $("#whisper-lang").value;
    const whisperOpts = {
      return_timestamps: "word",
      chunk_length_s: 30,
      stride_length_s: 5,
      task: "transcribe",
    };
    if (langVal && langVal !== "auto") whisperOpts.language = langVal;

    const allWords = [];
    if (useMusic && state.music) {
      const seqDur = Math.max(4, sequenceDuration() || 30);
      const delay = Math.max(0, Number(state.musicDelay) || 0);
      const offset = Math.max(0, Number(state.musicOffset) || 0);
      setStatus(`Whisper IA transcrevendo áudio da música (${formatTime(offset, true)} · ${seqDur.toFixed(1)}s)…`);
      const pcm = await api.extractAudioPcm16k({
        filePath: state.music.path,
        start: offset,
        duration: Math.min(180, seqDur),
      });
      const out = await transcriber(pcm.samples, whisperOpts);
      const chunks = Array.isArray(out?.chunks) ? out.chunks : [];
      for (const ch of chunks) {
        const wText = String(ch.text || "").trim();
        if (!wText) continue;
        const ts = Array.isArray(ch.timestamp) ? ch.timestamp : [0, 0.35];
        const st = Math.max(0, (Number(ts[0]) || 0) + delay);
        const en = Math.max(st + 0.08, (Number(ts[1]) || (st + 0.35)) + delay);
        allWords.push({ word: wText, start: Number(st.toFixed(3)), end: Number(en.toFixed(3)) });
      }
    } else {
      for (let i = 0; i < clips.length; i++) {
        const c = clips[i];
        if (!c.hasAudio) continue;
        const seqStart = getClipSequenceStart(i);
        setStatus(`Whisper IA transcrevendo fala do clipe ${i + 1}/${clips.length}…`);
        const pcm = await api.extractAudioPcm16k({
          filePath: c.path,
          start: c.start,
          duration: Math.min(120, c.duration),
        });
        if (!pcm.samples || pcm.samples.length < 1600) continue;
        const out = await transcriber(pcm.samples, whisperOpts);
        const chunks = Array.isArray(out?.chunks) ? out.chunks : [];
        for (const ch of chunks) {
          const wText = String(ch.text || "").trim();
          if (!wText) continue;
          const ts = Array.isArray(ch.timestamp) ? ch.timestamp : [0, 0.35];
          const st = seqStart + Math.max(0, Number(ts[0]) || 0);
          const en = seqStart + Math.min(c.duration, Math.max((Number(ts[0]) || 0) + 0.08, Number(ts[1]) || (Number(ts[0]) || 0) + 0.35));
          allWords.push({ word: wText, start: Number(st.toFixed(3)), end: Number(en.toFixed(3)) });
        }
      }
    }

    if (!allWords.length) {
      showToast("Nenhuma fala clara detectada no áudio. Você pode colar o texto/letra e clicar em 'Sincronizar Texto na Voz'.");
      setStatus("Whisper IA não encontrou fala clara — cole o texto/letra no editor para sincronizar instantaneamente.");
      return;
    }

    state.captions.words = allWords;
    state.captions.enabled = true;
    $("#captions-enabled").checked = true;
    $("#cap-text-editor").value = allWords.map((w) => w.word).join(" ");
    updateCaptionStatsUi();
    await refreshSocialMetadata();
    showToast(`Whisper IA gerou ${allWords.length} palavras sincronizadas!`);
    setStatus(`<b>Legendas Animadas prontas:</b> ${allWords.length} palavras sincronizadas localmente via Whisper IA.`, true);
  } catch (err) {
    console.warn("Whisper error:", err);
    showToast(`Transcrição Whisper: ${err.message}`);
    setStatus(`Whisper IA indisponível (${err.message}). Cole o texto/letra e use 'Sincronizar Texto na Voz' (100% offline).`);
  } finally {
    setBusy(false);
  }
}

async function syncEditedTextToVoice() {
  if (!api || typeof api.syncTextToAudio !== "function") {
    showToast(desktopOnlyMessage);
    return;
  }
  const text = ($("#cap-text-editor").value || "").trim();
  if (!text) {
    showToast("Digite ou cole o texto ou letra da música para sincronizar.");
    return;
  }
  const useMusic = state.musicEnabled && state.music;
  const targetClip = clips[state.selectedClipIndex] || clips[0];
  const filePath = useMusic ? state.music.path : (targetClip ? targetClip.path : null);
  const start = useMusic ? (state.musicOffset || 0) : (targetClip ? targetClip.start : 0);
  const duration = Math.max(2, sequenceDuration() || (targetClip ? targetClip.duration : 15));

  setBusy(true);
  setStatus("Sincronizando cada palavra do texto à cadência vocal do áudio…");
  try {
    const res = await api.syncTextToAudio({ text, filePath, start, duration });
    const delay = useMusic ? (state.musicDelay || 0) : 0;
    state.captions.words = (res.words || []).map((w) => ({
      word: w.word,
      start: Number((w.start + delay).toFixed(3)),
      end: Number((w.end + delay).toFixed(3)),
    }));
    state.captions.enabled = true;
    $("#captions-enabled").checked = true;
    updateCaptionStatsUi();
    await refreshSocialMetadata();
    showToast(`${state.captions.words.length} palavras sincronizadas na voz!`);
    setStatus(`<b>${state.captions.words.length} palavras animadas</b> sincronizadas e prontas para prévia e exportação.`, true);
  } catch (err) {
    showToast(`Erro ao sincronizar legendas: ${err.message}`);
  } finally {
    setBusy(false);
  }
}

async function refreshSocialMetadata(override = null) {
  if (!api || typeof api.generateSocialMetadata !== "function") return;
  const transcript = ($("#cap-text-editor")?.value || "").trim();
  const clip0 = clips[0];
  const meta = await api.generateSocialMetadata({
    sourceName: override?.sourceName || (clip0 ? clip0.name : elements.projectName.value),
    transcript: override?.transcript ?? transcript,
    score: override?.score ?? 86,
    duration: override?.duration ?? (sequenceDuration() || 30),
    rank: override?.rank ?? 1,
    platform: $("#meta-platform")?.value || "all",
    breakdown: override?.breakdown,
  });
  state.socialMeta = meta;
  if ($("#meta-title")) $("#meta-title").value = meta.title || "";
  if ($("#meta-description")) $("#meta-description").value = meta.description || "";
}

async function runSmartAutoReframe() {
  if (!clips.length) {
    showToast("Adicione pelo menos um vídeo para aplicar o Auto-Reframe 9:16.");
    return;
  }
  stopPlayback();
  setBusy(true);
  setStatus("Iniciando Smart Auto-Reframe 9:16 com rastreamento facial MediaPipe 478pts…");
  try {
    const landmarker = await getNeuralFaceLandmarker();
    const offVid = document.createElement("video");
    offVid.muted = true;
    offVid.playsInline = true;
    offVid.preload = "auto";
    const offCv = document.createElement("canvas");
    const offCtx = offCv.getContext("2d", { willReadFrequently: true });

    let trackedClips = 0;
    for (let ci = 0; ci < clips.length; ci++) {
      const clip = clips[ci];
      setStatus(`Auto-Reframe 9:16 · rastreando rosto no clipe ${ci + 1}/${clips.length}…`);
      offVid.src = clip.fileUrl;
      await new Promise((resolve) => {
        const done = () => { offVid.removeEventListener("loadeddata", done); offVid.removeEventListener("error", done); resolve(); };
        offVid.addEventListener("loadeddata", done, { once: true });
        offVid.addEventListener("error", done, { once: true });
        setTimeout(done, 2500);
      });
      const vw = offVid.videoWidth || clip.width || 640;
      const vh = offVid.videoHeight || clip.height || 360;
      const scale = Math.min(1, 288 / Math.max(vw, vh));
      offCv.width = Math.max(64, Math.round(vw * scale));
      offCv.height = Math.max(64, Math.round(vh * scale));

      const sampleFps = clip.duration <= 15 ? 3 : 2;
      const count = Math.max(3, Math.min(40, Math.round(clip.duration * sampleFps)));
      const rawPts = [];
      let emaX = 0.5;
      let emaY = 0.42;
      let hasFace = false;

      for (let f = 0; f < count; f++) {
        const relT = (f / Math.max(1, count - 1)) * Math.max(0.1, clip.duration - 0.1);
        await seekOffscreenVideo(offVid, (clip.start || 0) + relT);
        offCtx.drawImage(offVid, 0, 0, offCv.width, offCv.height);
        const res = landmarker.detect(offCv);
        if (res && res.faceLandmarks && res.faceLandmarks.length) {
          const lm = res.faceLandmarks[0];
          // Nose bridge #1 + forehead/chin center for rock-solid speaker framing
          const fx = Math.max(0.12, Math.min(0.88, (lm[1].x * 0.6 + (lm[234].x + lm[454].x) * 0.2)));
          const fy = Math.max(0.20, Math.min(0.75, lm[1].y));
          if (!hasFace) {
            emaX = fx;
            emaY = fy;
            hasFace = true;
          } else {
            if (Math.abs(fx - emaX) > 0.025) emaX = emaX * 0.72 + fx * 0.28;
            if (Math.abs(fy - emaY) > 0.03) emaY = emaY * 0.78 + fy * 0.22;
          }
        }
        rawPts.push({ t: Number(relT.toFixed(2)), cx: Number(emaX.toFixed(3)), cy: Number(emaY.toFixed(3)) });
      }

      if (hasFace) trackedClips++;
      const avgX = rawPts.reduce((a, p) => a + p.cx, 0) / Math.max(1, rawPts.length);
      const avgY = rawPts.reduce((a, p) => a + p.cy, 0) / Math.max(1, rawPts.length);
      clip.reframeTrack = rawPts;
      clip.focusX = Number(avgX.toFixed(3));
      clip.focusY = Number(avgY.toFixed(3));
    }

    offVid.removeAttribute("src");
    offVid.load();

    $("#export-profile").value = "1080p_vertical";
    $("#framing-mode").value = "smart_reframe";
    state.safeZoneVisible = true;
    updateSafeZoneOverlay();
    render();
    showToast(`Auto-Reframe 9:16 aplicado (${trackedClips}/${clips.length} clipes com rosto rastreado)!`);
    setStatus(
      `<b>Smart Auto-Reframe 9:16 ativo:</b> rosto rastreado suavemente em ${trackedClips}/${clips.length} clipe(s). Formato ajustado para <b>1080p Reels/Shorts 9:16</b>.`,
      true,
    );
  } catch (err) {
    showToast(`Auto-Reframe: ${err.message}`);
  } finally {
    setBusy(false);
  }
}

async function runAutoJumpCut() {
  if (!api || typeof api.detectAutoJumpCuts !== "function") {
    showToast(desktopOnlyMessage);
    return;
  }
  const idx = state.selectedClipIndex;
  const clip = clips[idx];
  if (!clip) {
    showToast("Selecione um clipe na sequência para remover silêncios.");
    return;
  }
  stopPlayback();
  setBusy(true);
  setStatus(`Detectando pausas e silêncios em ${clip.name}…`);
  try {
    const res = await api.detectAutoJumpCuts({
      filePath: clip.path,
      start: clip.start,
      duration: clip.duration,
      options: { noiseDb: -32, minSilence: 0.6, padSec: 0.09 },
    });
    if (!res.segments || res.segments.length <= 1 || res.removedSeconds < 0.25) {
      showToast("Nenhuma pausa longa detectada neste clipe (já está com ritmo contínuo!).");
      setStatus("Auto Jump-Cut: ritmo contínuo, nenhum silêncio morto encontrado.");
      return;
    }

    const newClips = res.segments.map((seg, si) => ({
      ...clip,
      uid: nextUid(),
      name: `${clip.name} · JC${si + 1}`,
      start: seg.start,
      duration: seg.duration,
    }));
    clips.splice(idx, 1, ...newClips);
    syncTransitionsArray();
    for (let j = idx; j < idx + newClips.length - 1; j++) {
      state.transitions[j] = {
        type: "cut",
        duration: 0,
        relationship: "same_scene",
        relationshipLabel: "Auto Jump-Cut",
        score: 95,
        reason: "Corte seco dinâmico após remoção automática de silêncio",
      };
    }
    state.selectedClipIndex = idx;
    render();
    await loadClipIntoPreview(idx, false, 0);
    showToast(`Auto Jump-Cut: ${res.silenceCount} silêncio(s) removido(s) (−${res.removedSeconds.toFixed(1)}s)!`);
    setStatus(
      `<b>Auto Jump-Cut concluído:</b> ${res.silenceCount} pausa(s) eliminada(s) (−${res.removedSeconds.toFixed(1)}s), gerando ${newClips.length} cortes secos de alta retenção.`,
      true,
    );
  } catch (err) {
    showToast(`Erro no Jump-Cut: ${err.message}`);
  } finally {
    setBusy(false);
  }
}

async function runViralClipper() {
  if (!api || typeof api.detectViralClips !== "function") {
    showToast(desktopOnlyMessage);
    return;
  }
  elements.viralStudio.hidden = false;
  let targetClip = clips[state.selectedClipIndex] || clips[0];
  if (!targetClip) {
    const picked = await api.pickVideos();
    if (!picked.length) return;
    await addVideos(picked);
    targetClip = clips[0];
  }
  if (!targetClip) return;

  stopPlayback();
  setBusy(true);
  const targetDur = Number($("#viral-target-dur")?.value) || 30;
  setStatus(`Clipes Virais IA analisando ganchos, energia vocal, cortes e retenção em ${targetClip.name}…`);
  try {
    const res = await api.detectViralClips({
      filePath: targetClip.path,
      duration: targetClip.sourceDuration || targetClip.duration,
      targetDuration: targetDur,
      maxClips: 6,
    });
    state.viralBatch = (res.clips || []).map((vc) => ({
      ...vc,
      sourcePath: targetClip.path,
      fileUrl: targetClip.fileUrl,
      width: targetClip.width,
      height: targetClip.height,
      fps: targetClip.fps,
      hasAudio: targetClip.hasAudio,
      sourceDuration: targetClip.sourceDuration || targetClip.duration,
      focusX: targetClip.focusX ?? 0.5,
      focusY: targetClip.focusY ?? 0.42,
      reframeTrack: targetClip.reframeTrack || [],
      checked: true,
    }));
    renderViralStudio(res);
    if (state.viralBatch[0] && state.viralBatch[0].metadata) {
      state.socialMeta = state.viralBatch[0].metadata;
      if ($("#meta-title")) $("#meta-title").value = state.socialMeta.title;
      if ($("#meta-description")) $("#meta-description").value = state.socialMeta.description;
    }
    showToast(`${state.viralBatch.length} clipes virais ranqueados (Top #1: ${state.viralBatch[0]?.viralityScore || 0}/100)!`);
    setStatus(
      `<b>Clipes Virais IA concluído:</b> ${state.viralBatch.length} cortes ranqueados por Pontuação de Viralidade (0–100) em <b>${escapeHtml(targetClip.name)}</b>.`,
      true,
    );
  } catch (err) {
    showToast(`Erro no Clipes Virais IA: ${err.message}`);
    setStatus(`Falha na análise viral: ${err.message}`);
  } finally {
    setBusy(false);
  }
}

function renderViralStudio(analysis) {
  if (!elements.viralResults) return;
  elements.viralResults.replaceChildren();
  if (!state.viralBatch.length) {
    const empty = document.createElement("p");
    empty.className = "viral-reason";
    empty.textContent = "Clique em 'Gerar Clipes Virais' para descobrir os momentos de maior retenção.";
    elements.viralResults.append(empty);
    return;
  }

  if (analysis && $("#viral-studio-sub")) {
    $("#viral-studio-sub").textContent = `${state.viralBatch.length} cortes ranqueados · ${analysis.silencesFound || 0} pausas naturais respeitadas · ${analysis.cutsFound || 0} trocas de cena`;
  }

  state.viralBatch.forEach((vc, idx) => {
    const card = document.createElement("div");
    card.className = "viral-card";

    const top = document.createElement("div");
    top.className = "viral-card-top";
    if (vc.thumbUrl) {
      const img = document.createElement("img");
      img.className = "viral-thumb";
      img.src = vc.thumbUrl;
      img.alt = `Clipe Viral #${vc.rank}`;
      top.append(img);
    }
    const head = document.createElement("div");
    head.className = "viral-card-head";
    head.innerHTML = `
      <div class="viral-score-row">
        <span class="viral-score-pill ${vc.viralityScore >= 85 ? "high" : ""}">#${vc.rank} · ${vc.viralityScore}/100</span>
        <span class="viral-tier">${escapeHtml(vc.tier)}</span>
      </div>
      <div class="viral-time-meta">${formatTime(vc.start, true)} → ${formatTime(vc.end, true)} (${vc.duration.toFixed(1)}s)</div>
    `;
    top.append(head);

    const b = vc.breakdown || { hook: 20, pacing: 20, emotion: 20, retention: 20 };
    const bars = document.createElement("div");
    bars.className = "viral-bars";
    const items = [
      ["Gancho", b.hook],
      ["Ritmo", b.pacing],
      ["Emoção", b.emotion],
      ["Retenção", b.retention],
    ];
    items.forEach(([label, val]) => {
      const el = document.createElement("div");
      el.className = "viral-bar-item";
      el.innerHTML = `<span>${label} ${val}</span><div class="viral-bar-track"><div class="viral-bar-fill" style="width:${Math.round((val / 25) * 100)}%"></div></div>`;
      bars.append(el);
    });

    const reason = document.createElement("p");
    reason.className = "viral-reason";
    reason.textContent = vc.reason;

    const actions = document.createElement("div");
    actions.className = "viral-card-actions";

    const chkLabel = document.createElement("label");
    chkLabel.className = "viral-check";
    const chk = document.createElement("input");
    chk.type = "checkbox";
    chk.checked = vc.checked !== false;
    chk.addEventListener("change", () => { vc.checked = chk.checked; });
    chkLabel.append(chk, "Lote");

    const previewBtn = document.createElement("button");
    previewBtn.className = "mini-btn";
    previewBtn.textContent = "▶ Prévia";
    previewBtn.addEventListener("click", () => {
      previewRawSegment(vc.fileUrl, vc.sourcePath, vc.start, vc.duration, `Viral #${vc.rank} (${vc.viralityScore}/100)`, vc.width, vc.height);
    });

    const applyBtn = document.createElement("button");
    applyBtn.className = "mini-primary-btn";
    applyBtn.textContent = "＋ Timeline";
    applyBtn.addEventListener("click", async () => {
      clips.push({
        uid: nextUid(),
        path: vc.sourcePath,
        fileUrl: vc.fileUrl,
        thumbUrl: vc.thumbUrl,
        name: `Viral #${vc.rank} (${vc.viralityScore}pts)`,
        start: vc.start,
        duration: vc.duration,
        sourceDuration: vc.sourceDuration,
        width: vc.width,
        height: vc.height,
        fps: vc.fps,
        hasAudio: vc.hasAudio,
        sceneGroup: `Viral #${vc.rank}`,
        qualityScore: vc.viralityScore,
        focusX: vc.focusX,
        focusY: vc.focusY,
        reframeTrack: vc.reframeTrack,
      });
      syncTransitionsArray();
      state.selectedClipIndex = clips.length - 1;
      $("#export-profile").value = "1080p_vertical";
      $("#framing-mode").value = "smart_reframe";
      render();
      await loadClipIntoPreview(state.selectedClipIndex, false, 0);
      showToast(`Clipe Viral #${vc.rank} (${vc.viralityScore}/100) adicionado à timeline!`);
    });

    const kitBtn = document.createElement("button");
    kitBtn.className = "mini-btn";
    kitBtn.textContent = "📋 Kit";
    kitBtn.title = "Carregar Título Viral, Gancho e Hashtags deste corte";
    kitBtn.addEventListener("click", () => {
      elements.captionsStudio.hidden = false;
      if (vc.metadata) {
        state.socialMeta = vc.metadata;
        $("#meta-title").value = vc.metadata.title;
        $("#meta-description").value = vc.metadata.description;
      }
      showToast(`Kit Social do Clipe Viral #${idx + 1} carregado!`);
    });

    actions.append(chkLabel, previewBtn, applyBtn, kitBtn);
    card.append(top, bars, reason, actions);
    elements.viralResults.append(card);
  });
}

async function runViralBatchExport() {
  if (!api || typeof api.batchExportViralClips !== "function") {
    showToast(desktopOnlyMessage);
    return;
  }
  const chosen = state.viralBatch.filter((v) => v.checked !== false);
  if (!chosen.length) {
    showToast("Marque pelo menos um clipe viral para exportar em lote.");
    return;
  }
  stopPlayback();
  setBusy(true);
  setStatus(`Exportando lote de ${chosen.length} Clipes Virais prontos para postar (9:16 + Smart Reframe + Kit Social)…`);
  try {
    const res = await api.batchExportViralClips({
      clips: chosen.map((v) => ({
        rank: v.rank,
        viralityScore: v.viralityScore,
        sourcePath: v.sourcePath,
        start: v.start,
        duration: v.duration,
        hasAudio: v.hasAudio,
        focusX: v.focusX,
        focusY: v.focusY,
        reframeTrack: v.reframeTrack,
        metadata: v.metadata,
      })),
      prefix: elements.projectName.value.trim() || "clipforge-viral",
      profile: $("#export-profile").value === "auto" ? "1080p_vertical" : $("#export-profile").value,
      framing: $("#framing-mode").value === "cover" ? "smart_reframe" : $("#framing-mode").value,
      fps: Number($("#export-fps").value) || 30,
      captions: state.captions.enabled && state.captions.words.length ? state.captions : null,
    });
    if (!res.canceled) {
      showToast(`${res.count} clipes virais 9:16 + kits de postagem exportados!`);
      setStatus(`<b>Lote Viral concluído:</b> ${res.count} vídeos MP4 prontos para postar salvos em <b>${escapeHtml(res.outDir)}</b>.`, true);
    }
  } catch (err) {
    showToast(`Erro na exportação em lote: ${err.message}`);
  } finally {
    setBusy(false);
  }
}

async function runLipSyncAi() {
  if (!api || typeof api.analyzeLipSync !== "function") {
    showToast(desktopOnlyMessage);
    return;
  }
  if (!clips.length) {
    showToast("Adicione pelo menos um vídeo na sequência para a leitura labial IA.");
    return;
  }
  if (!state.music || !state.music.path) {
    const filePath = await api.pickAudio();
    if (!filePath) return;
    await loadMusic(filePath);
  }

  stopPlayback();
  setBusy(true);
  setStatus("Iniciando Visão Neural 478pts (MediaPipe FaceLandmarker GPU) para leitura labial…");
  try {
    let neuralLip = null;
    try {
      neuralLip = await extractNeuralLipSequence(clips);
    } catch (neuralErr) {
      console.warn("MediaPipe neural fallback:", neuralErr);
      setStatus("Usando visão labial local de contingência…");
    }

    setStatus("Cruzando curva labial detectada com o espectro vocal da música…");
    const result = await api.analyzeLipSync({
      clips: clips.map(({ path, start, duration, width, height, hasAudio }) => ({ path, start, duration, width, height, hasAudio })),
      musicPath: state.music.path,
      neuralLip,
      transitions: state.transitions,
    });
    state.lipSyncResult = result;
    state.musicOffset = Number(result.musicOffset) || 0;
    state.musicDelay = Number(result.musicDelay) || 0;
    state.musicEnabled = true;

    render();
    state.selectedClipIndex = 0;
    await loadClipIntoPreview(0, false, 0);
    const firstLip = (result.perClip && result.perClip[0]) || null;
    showMouthTrackingHud(
      firstLip ? firstLip.mouthBox : result.mouthBox,
      firstLip ? firstLip.lipContour : result.lipContour,
      firstLip,
      true,
    );
    const posStr = state.musicDelay > 0
      ? `início da música com entrada em +${state.musicDelay.toFixed(2)}s (quando a boca abre)`
      : `ponto ${formatTime(state.musicOffset, true)} da música`;
    const engineTag = result.neuralMode ? "Visão Neural 478pts" : "Visão Labial IA";
    setStatus(
      `<b>${engineTag} concluída (${result.confidence}%):</b> ${result.singingClipsCount || 0}/${result.totalAnalyzedClips || clips.length} clipe(s) cantando · música posicionada no <b>${posStr}</b>.`,
      true,
    );
    showToast(`Posição labial detectada (${result.confidence}%): ${formatTime(state.musicOffset, true)}!`);
    await startPlayback();
  } catch (err) {
    setStatus(`Falha na leitura labial IA: ${err.message}`);
    showToast(err.message);
  } finally {
    setBusy(false);
  }
}

async function toggleImplantedMusic() {
  if (!state.music) {
    if (!api || typeof api.pickAudio !== "function") {
      showToast(desktopOnlyMessage);
      return;
    }
    const filePath = await api.pickAudio();
    if (filePath) await loadMusic(filePath);
    return;
  }
  state.musicEnabled = !state.musicEnabled;
  if (!state.musicEnabled) {
    elements.musicAudio.pause();
    showToast("Música retirada do vídeo (o arquivo continua pronto para reativar).");
  } else {
    showToast(`Música incluída no vídeo (${formatTime(state.musicOffset, true)}).`);
    if (state.isPlaying) await syncMusicAudioToPlayhead(true, true);
  }
  render();
}

function nudgeMusicOffset(deltaSec) {
  if (!state.music) return;
  if (state.musicDelay > 0 && state.musicOffset === 0) {
    state.musicDelay = Math.max(0, Number((state.musicDelay - deltaSec).toFixed(2)));
  } else {
    state.musicOffset = Math.max(0, Number((state.musicOffset + deltaSec).toFixed(2)));
  }
  render();
  if (state.isPlaying) syncMusicAudioToPlayhead(true, true);
}

// ======================== EVENT WIRING ========================

$("#tab-sequence").addEventListener("click", () => switchDockTab("sequence"));
$("#tab-vault").addEventListener("click", () => {
  switchDockTab("vault");
  refreshVault();
});

async function openVideoPicker() {
  if (!api || typeof api.pickVideos !== "function") {
    showToast(desktopOnlyMessage);
    return;
  }
  try {
    const paths = await api.pickVideos();
    if (paths.length) await addVideos(paths);
  } catch (err) {
    showToast(err.message);
  }
}

$("#choose-videos").addEventListener("click", openVideoPicker);
$("#add-videos").addEventListener("click", openVideoPicker);
$("#split-all-btn").addEventListener("click", () => runSceneDetection(clips));
$("#analyze-btn").addEventListener("click", () => runSceneDetection(clips));
$("#ai-join-btn").addEventListener("click", runPerfectAiJoin);
$("#reorder-btn").addEventListener("click", runOptimizeOrder);
$("#sync-btn").addEventListener("click", syncCutsToBeats);
$("#lip-sync-btn").addEventListener("click", runLipSyncAi);
$("#timeline-lip-sync-btn").addEventListener("click", runLipSyncAi);
$("#timeline-music-toggle").addEventListener("click", toggleImplantedMusic);
$("#music-nudge-back").addEventListener("click", () => nudgeMusicOffset(-0.1));
$("#music-nudge-fwd").addEventListener("click", () => nudgeMusicOffset(0.1));
$("#music-offset-reset").addEventListener("click", () => {
  state.musicOffset = 0;
  state.musicDelay = 0;
  render();
  if (state.isPlaying) syncMusicAudioToPlayhead(true, true);
  showToast("Posição da música resetada para 00:00.0.");
});

$("#save-all-vault-btn").addEventListener("click", async () => {
  if (!clips.length) {
    showToast("Adicione pelo menos um clipe antes de salvar no Cofre.");
    return;
  }
  setBusy(true);
  try {
    const saved = await api.saveShotsToVault({
      shots: clips.map(clipToVaultPayload),
      projectOrigin: elements.projectName.value.trim() || "Projeto Expert",
    });
    await refreshVault();
    showToast(`${saved.length} cenas salvas no Cofre Reutilizável!`);
  } catch (err) {
    showToast(err.message);
  } finally {
    setBusy(false);
  }
});

$("#clear-seq-btn").addEventListener("click", () => {
  if (clips.length) pushHistorySnapshot();
  stopPlayback();
  clips.length = 0;
  state.transitions = [];
  state.selectedJunctionIndex = null;
  elements.motion.replaceChildren();
  render();
  loadClipIntoPreview(0, false, 0);
});

// Transport & Preview Controls
elements.playBtn.addEventListener("click", togglePlayback);
$("#prev-clip-btn").addEventListener("click", () => {
  stopPlayback();
  if (clips.length) loadClipIntoPreview(Math.max(0, state.selectedClipIndex - 1), false, 0);
});
$("#next-clip-btn").addEventListener("click", () => {
  stopPlayback();
  if (clips.length) loadClipIntoPreview(Math.min(clips.length - 1, state.selectedClipIndex + 1), false, 0);
});
$("#split-playhead-btn").addEventListener("click", splitClipAtPlayhead);
$("#vault-current-btn").addEventListener("click", async () => {
  const clip = clips[state.selectedClipIndex];
  if (!clip) {
    showToast("Nenhum clipe selecionado.");
    return;
  }
  try {
    await api.saveShotsToVault({
      shots: [clipToVaultPayload(clip)],
      projectOrigin: elements.projectName.value.trim() || "Projeto Expert",
    });
    await refreshVault();
    showToast(`"${clip.name}" salva no Cofre de Cenas!`);
  } catch (err) {
    showToast(err.message);
  }
});

$("#mode-sequence").addEventListener("click", () => {
  state.playbackMode = "sequence";
  $("#mode-sequence").classList.add("active");
  $("#mode-clip").classList.remove("active");
  updateTimecodeDisplay();
});
$("#mode-clip").addEventListener("click", () => {
  state.playbackMode = "clip";
  $("#mode-clip").classList.add("active");
  $("#mode-sequence").classList.remove("active");
  updateTimecodeDisplay();
});

// Junction Inspector Controls
$("#ji-close").addEventListener("click", () => {
  state.selectedJunctionIndex = null;
  renderTimeline();
  renderJunctionInspector();
});

elements.jiType.addEventListener("change", () => {
  const idx = state.selectedJunctionIndex;
  if (idx === null || !state.transitions[idx]) return;
  const t = elements.jiType.value;
  state.transitions[idx].type = t;
  if (t === "cut") state.transitions[idx].duration = 0;
  else if (!state.transitions[idx].duration) state.transitions[idx].duration = 0.35;
  state.transitions[idx].reason = "Transição personalizada manualmente neste corte.";
  render();
});

elements.jiDuration.addEventListener("input", () => {
  const idx = state.selectedJunctionIndex;
  if (idx === null || !state.transitions[idx]) return;
  const val = Number(elements.jiDuration.value);
  state.transitions[idx].duration = val;
  elements.jiDurVal.textContent = `${val.toFixed(2)}s`;
  renderTimeline();
  elements.timelineDuration.textContent = formatTime(sequenceDuration(), true);
  elements.duration.textContent = `${formatTime(sequenceDuration())} no total`;
});

$("#ji-apply-all").addEventListener("click", () => {
  const idx = state.selectedJunctionIndex;
  if (idx === null || !state.transitions[idx]) return;
  const { type, duration } = state.transitions[idx];
  state.transitions.forEach((tr) => {
    tr.type = type;
    tr.duration = type === "cut" ? 0 : duration;
    tr.reason = "Transição aplicada a todos os cortes.";
  });
  render();
  showToast("Transição aplicada em todos os cortes da sequência.");
});

// Scene Studio Drawer Controls
$("#apply-scenes-timeline").addEventListener("click", applyDetectedScenesToTimeline);
$("#save-scenes-vault").addEventListener("click", () => saveDetectedScenesToVault(false));
$("#save-scenes-mp4").addEventListener("click", () => saveDetectedScenesToVault(true));
$("#close-scene-studio").addEventListener("click", () => {
  elements.sceneStudio.hidden = true;
});

// Vault Controls
elements.vaultSearch.addEventListener("input", renderVault);
elements.vaultSourceFilter.addEventListener("change", renderVault);
elements.vaultFavFilter.addEventListener("click", () => {
  state.vaultFavOnly = !state.vaultFavOnly;
  elements.vaultFavFilter.setAttribute("aria-pressed", String(state.vaultFavOnly));
  renderVault();
});
$("#vault-open-folder").addEventListener("click", () => api.openVaultFolder());
$("#vault-insert-all").addEventListener("click", () => {
  const items = getFilteredVaultItems().filter((i) => i.available);
  if (!items.length) {
    showToast("Nenhuma cena disponível para inserir.");
    return;
  }
  for (const item of items) insertVaultItemIntoTimeline(item);
  switchDockTab("sequence");
  showToast(`${items.length} cenas reutilizadas na timeline!`);
});

// Export Separated Takes to Folder
$("#export-takes-btn").addEventListener("click", async () => {
  const sourceShots = state.detectedSceneBatch.filter((e) => e.checked).length
    ? state.detectedSceneBatch.filter((e) => e.checked).map((e) => ({
      sourcePath: e.sourcePath,
      start: e.shot.start,
      duration: e.shot.duration,
      hasAudio: e.hasAudio,
      sceneGroup: e.shot.sceneGroup,
    }))
    : clips.map((c, idx) => ({
      sourcePath: c.path,
      start: c.start,
      duration: c.duration,
      hasAudio: c.hasAudio,
      sceneGroup: c.sceneGroup || `cena-${idx + 1}`,
    }));

  if (!sourceShots.length) {
    showToast("Adicione ou separe cenas antes de exportar takes individuais.");
    return;
  }

  setBusy(true);
  setStatus(`Exportando ${sourceShots.length} takes separados em MP4…`);
  try {
    const res = await api.exportShotsToFolder(sourceShots, elements.projectName.value.trim() || "clipforge");
    if (!res.canceled) {
      showToast(`${res.count} takes MP4 separados salvos em: ${res.outDir}`);
      setStatus(`${res.count} takes individuais salvos em ${res.outDir}.`);
    }
  } catch (err) {
    showToast(`Falha ao exportar takes: ${err.message}`);
  } finally {
    setBusy(false);
    elements.exportButton.innerHTML = '<span class="export-icon">↗</span> Exportar vídeo';
  }
});

// Music & Audio Mix Controls
$("#add-music").addEventListener("click", async () => {
  const filePath = await api.pickAudio();
  if (filePath) await loadMusic(filePath);
});

$("#remove-music").addEventListener("click", () => {
  if (state.restoreOriginalAudioOnRemove && !$("#keep-original-audio").checked) {
    $("#keep-original-audio").checked = state.originalAudioBeforeExtraction;
  }
  state.restoreOriginalAudioOnRemove = false;
  state.music = null;
  state.musicEnabled = false;
  state.musicOffset = 0;
  state.musicDelay = 0;
  state.lipSyncResult = null;
  state.beats = [];
  state.strongBeats = [];
  elements.musicAudio.pause();
  elements.musicAudio.removeAttribute("src");
  render();
});

$("#music-toggle").addEventListener("click", toggleImplantedMusic);

$("#keep-original-audio").addEventListener("change", syncAudioVolumes);
$("#orig-volume").addEventListener("input", syncAudioVolumes);
$("#music-volume").addEventListener("input", syncAudioVolumes);

// Project Save / Load + Shared Hydrator (also used by Autosave Recovery)
function buildSerializableProjectPayload() {
  return {
    name: elements.projectName.value.trim() || "Projeto Expert",
    clips,
    transitions: state.transitions,
    music: state.music,
    musicEnabled: state.musicEnabled,
    musicOffset: state.musicOffset,
    musicDelay: state.musicDelay,
    overlays: state.overlays,
    brolls: state.brolls,
    captions: state.captions,
    socialMeta: state.socialMeta,
    voiceover: state.voiceover,
    settings: {
      profile: $("#export-profile").value,
      quality: $("#export-quality")?.value || "balanced",
      framing: $("#framing-mode").value,
      fps: Number($("#export-fps").value),
      preset: $("#ai-preset").value,
      colorMatch: $("#color-match").checked,
      audioNormalize: $("#audio-normalize").checked,
      audioDenoise: Boolean(state.audioDenoise),
      cinemaFades: Boolean($("#cinema-fades")?.checked),
      gpuAccel: $("#gpu-accel") ? $("#gpu-accel").checked : true,
      keepOriginalAudio: $("#keep-original-audio").checked,
      origVolume: Number($("#orig-volume").value),
      musicVolume: Number($("#music-volume").value),
    },
  };
}

async function applyLoadedProjectData(p) {
  stopPlayback();
  pushHistorySnapshot();
  if (p.name) elements.projectName.value = p.name;
  clips.splice(0, clips.length, ...(Array.isArray(p.clips) ? p.clips : []));
  state.transitions = Array.isArray(p.transitions) ? p.transitions : [];
  state.music = p.music || null;
  state.musicEnabled = Boolean(p.musicEnabled && state.music);
  state.musicOffset = Math.max(0, Number(p.musicOffset) || 0);
  state.musicDelay = Math.max(0, Number(p.musicDelay) || 0);
  state.lipSyncResult = null;
  if (p.overlays) {
    if (p.overlays.hook) Object.assign(state.overlays.hook, p.overlays.hook);
    if (p.overlays.watermark) Object.assign(state.overlays.watermark, p.overlays.watermark);
    syncOverlayStudioUi();
  }
  state.brolls = Array.isArray(p.brolls) ? p.brolls : [];
  renderBrollList();
  if (p.captions && typeof p.captions === "object") {
    Object.assign(state.captions, p.captions);
    if ($("#captions-enabled")) $("#captions-enabled").checked = state.captions.enabled !== false;
    if ($("#cap-text-editor") && Array.isArray(state.captions.words)) {
      $("#cap-text-editor").value = state.captions.words.map((w) => w.word).join(" ");
    }
    if (typeof updateCaptionStatsUi === "function") updateCaptionStatsUi();
  }
  if (p.socialMeta && typeof p.socialMeta === "object") {
    Object.assign(state.socialMeta, p.socialMeta);
    if ($("#meta-title") && p.socialMeta.title) $("#meta-title").value = p.socialMeta.title;
    if ($("#meta-description") && p.socialMeta.description) $("#meta-description").value = p.socialMeta.description;
  }
  if (p.voiceover && p.voiceover.path) {
    state.voiceover = p.voiceover;
    if ($("#voice-active-pill")) {
      $("#voice-active-pill").hidden = false;
      $("#voice-active-pill").textContent = `● Narração: ${p.voiceover.voiceName || "Voz IA"} (${p.voiceover.duration || "?"}s)`;
    }
    if ($("#voice-detach-btn")) $("#voice-detach-btn").hidden = false;
  } else {
    state.voiceover = null;
    if ($("#voice-active-pill")) $("#voice-active-pill").hidden = true;
    if ($("#voice-detach-btn")) $("#voice-detach-btn").hidden = true;
  }
  if (p.settings) {
    if (p.settings.profile) $("#export-profile").value = p.settings.profile;
    if (p.settings.quality && $("#export-quality")) $("#export-quality").value = p.settings.quality;
    if (p.settings.framing) $("#framing-mode").value = p.settings.framing;
    if (p.settings.fps) $("#export-fps").value = String(p.settings.fps);
    if (p.settings.preset) $("#ai-preset").value = p.settings.preset;
    $("#color-match").checked = p.settings.colorMatch !== false;
    $("#audio-normalize").checked = p.settings.audioNormalize !== false;
    setAudioDenoise(Boolean(p.settings.audioDenoise));
    if ($("#cinema-fades")) $("#cinema-fades").checked = Boolean(p.settings.cinemaFades);
    if ($("#gpu-accel") && typeof p.settings.gpuAccel === "boolean") $("#gpu-accel").checked = p.settings.gpuAccel;
    $("#keep-original-audio").checked = p.settings.keepOriginalAudio !== false;
    if (p.settings.origVolume) $("#orig-volume").value = String(p.settings.origVolume);
    if (p.settings.musicVolume) $("#music-volume").value = String(p.settings.musicVolume);
  }
  state.selectedClipIndex = 0;
  state.selectedJunctionIndex = null;
  render();
  if (clips.length) await loadClipIntoPreview(0, false, 0);
  else {
    syncFxStudioFromSelectedClip();
    updateLiveOverlaysPreview(0);
  }
}

$("#save-project-btn").addEventListener("click", async () => {
  try {
    const res = await api.saveProject(buildSerializableProjectPayload());
    if (!res.canceled) {
      setProjectDirty(false);
      showToast(`Projeto salvo: ${res.filePath}`);
    }
  } catch (err) {
    showToast(err.message);
  }
});

$("#load-project-btn").addEventListener("click", async () => {
  try {
    const res = await api.loadProject();
    if (res.canceled || !res.project) return;
    await applyLoadedProjectData(res.project);
    setProjectDirty(false);
    showToast(`Projeto carregado: ${res.project.name || "ClipForge"}`);
  } catch (err) {
    showToast(`Erro ao abrir projeto: ${err.message}`);
  }
});

// Pro NLE Keyboard Shortcuts
window.addEventListener("keydown", (e) => {
  const isTyping = Boolean(e.target.closest("input, textarea, select"));
  if (e.ctrlKey || e.metaKey) {
    const k = e.key.toLowerCase();
    if (k === "s") {
      e.preventDefault();
      $("#save-project-btn")?.click();
      return;
    }
    if (k === "e" && !isTyping) {
      e.preventDefault();
      elements.exportButton?.click();
      return;
    }
    if (!isTyping) {
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        undoHistory();
        return;
      }
      if (k === "y" || (k === "z" && e.shiftKey)) {
        e.preventDefault();
        redoHistory();
        return;
      }
      if (k === "d") {
        e.preventDefault();
        duplicateSelectedClip();
        return;
      }
    }
  }
  if (isTyping) return;
  const keyLow = e.key.toLowerCase();
  if (e.code === "Space") {
    e.preventDefault();
    togglePlayback();
  } else if (keyLow === "k") {
    e.preventDefault();
    stopPlayback();
  } else if (keyLow === "l") {
    e.preventDefault();
    if (!state.isPlaying) startPlayback();
  } else if (keyLow === "j") {
    e.preventDefault();
    stepPlayhead(-2.0);
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    stepPlayhead(e.shiftKey ? -2.0 : -0.5);
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    stepPlayhead(e.shiftKey ? 2.0 : 0.5);
  } else if (keyLow === "i") {
    e.preventDefault();
    trimClipInAtPlayhead();
  } else if (keyLow === "o") {
    e.preventDefault();
    trimClipOutAtPlayhead();
  } else if (keyLow === "s") {
    e.preventDefault();
    splitClipAtPlayhead();
  } else if (e.key === "Delete" || e.key === "Backspace") {
    if (clips.length && clips[state.selectedClipIndex]) {
      e.preventDefault();
      removeSelectedClipWithUndo();
    }
  }
});

// Drag & drop files anywhere
function isFileDrag(event) {
  return Array.from(event.dataTransfer?.types || []).includes("Files");
}

window.addEventListener("dragenter", (event) => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  elements.drop.classList.add("drag-over");
});
window.addEventListener("dragover", (event) => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
  elements.drop.classList.add("drag-over");
});
window.addEventListener("dragleave", (event) => {
  if (event.relatedTarget === null) elements.drop.classList.remove("drag-over");
});
window.addEventListener("drop", async (event) => {
  const files = Array.from(event.dataTransfer?.files || []);
  if (!files.length) return;
  event.preventDefault();
  elements.drop.classList.remove("drag-over");
  if (!api || typeof api.getDroppedFilePath !== "function") {
    showToast(desktopOnlyMessage);
    return;
  }
  const paths = [];
  for (const file of files) {
    const filePath = api.getDroppedFilePath(file);
    if (filePath) paths.push(filePath);
  }
  if (paths.length) {
    switchDockTab("sequence");
    await addVideos(paths);
  }
});

// Export Video
const removeProgressListener = api && typeof api.onExportProgress === "function"
  ? api.onExportProgress((progress) => {
    elements.exportButton.textContent = `Exportando… ${progress}%`;
    elements.exportButton.disabled = true;
  })
  : null;

window.addEventListener("beforeunload", () => {
  stopPlayback();
  if (removeProgressListener) removeProgressListener();
});

elements.cancelExportBtn?.addEventListener("click", async () => {
  if (!api || typeof api.cancelExport !== "function") return;
  elements.cancelExportBtn.disabled = true;
  elements.cancelExportBtn.textContent = "Cancelando…";
  try {
    await api.cancelExport();
  } catch {}
});

elements.exportButton.addEventListener("click", async () => {
  if (!clips.length) {
    showToast("Adicione pelo menos um vídeo ou cena para exportar.");
    return;
  }
  stopPlayback();
  syncTransitionsArray();
  const btn = elements.exportButton;
  setBusy(true);
  btn.textContent = "Renderizando…";
  if (elements.cancelExportBtn) {
    elements.cancelExportBtn.hidden = false;
    elements.cancelExportBtn.disabled = false;
    elements.cancelExportBtn.textContent = "✕ Cancelar";
  }
  try {
    const result = await api.exportVideo({
      name: elements.projectName.value.trim() || "clipforge-expert",
      clips: clips.map(({ path, name, start, duration, sourceDuration, width, height, fps, hasAudio, sceneGroup, motionLabel, lighting, qualityScore, colorAdjust, grade, speed, zoomMode, focusX, focusY, reframeTrack }) => ({
        path,
        title: name,
        start,
        duration,
        sourceDuration,
        width,
        height,
        fps,
        hasAudio,
        sceneGroup,
        motionLabel,
        lighting,
        qualityScore,
        colorAdjust,
        grade: grade || null,
        speed: clampClipSpeed(speed),
        zoomMode: zoomMode || "none",
        focusX,
        focusY,
        reframeTrack,
      })),
      transitions: state.transitions.map(({ type, duration }) => ({ type, duration })),
      music: state.musicEnabled && state.music ? state.music.path : null,
      musicOffset: state.musicOffset || 0,
      musicDelay: state.musicDelay || 0,
      keepOriginalAudio: $("#keep-original-audio").checked,
      originalVolume: Number($("#orig-volume").value) / 100,
      musicVolume: Number($("#music-volume").value) / 100,
      profile: $("#export-profile").value,
      quality: $("#export-quality")?.value || "balanced",
      framing: $("#framing-mode").value,
      fps: Number($("#export-fps").value),
      colorMatch: $("#color-match").checked,
      audioNormalize: $("#audio-normalize").checked,
      audioDenoise: Boolean(state.audioDenoise),
      cinemaFades: Boolean($("#cinema-fades")?.checked),
      gpuAccel: $("#gpu-accel") ? $("#gpu-accel").checked : true,
      overlays: state.overlays,
      brolls: state.brolls,
      archiveShotsToVault: $("#archive-on-export").checked,
      captions: state.captions.enabled && state.captions.words.length ? state.captions : null,
      voiceover: state.voiceover
        ? {
          path: state.voiceover.path,
          volume: state.voiceover.volume ?? 1.0,
          delay: state.voiceover.delay ?? 0,
          duckOthers: state.voiceover.duckOthers !== false,
        }
        : null,
      socialPostKit: ($("#meta-title")?.value || $("#meta-description")?.value)
        ? `TÍTULO VIRAL:\n${$("#meta-title").value}\n\nDESCRIÇÃO & HASHTAGS:\n${$("#meta-description").value}\n`
        : state.socialMeta?.postKitText || "",
    });
    if (result.aborted) {
      showToast("Exportação cancelada pelo usuário.");
      setStatus("Exportação cancelada com segurança — arquivos temporários limpos.");
    } else if (!result.canceled) {
      if (result.archivedCount) await refreshVault();
      const encTag = result.encoderLabel ? ` · ${result.encoderLabel}` : "";
      showToast(
        `Vídeo exportado (${result.dimensions.width}×${result.dimensions.height}${encTag})!${result.archivedCount ? ` ${result.archivedCount} cenas arquivadas no Cofre.` : ""}`,
      );
      setStatus(
        `Exportação concluída: <b>${escapeHtml(result.filePath)}</b> (${result.outputDuration}s · ${result.dimensions.width}×${result.dimensions.height}${escapeHtml(encTag)})${result.archivedCount ? ` · ${result.archivedCount} cenas salvas no Cofre Reutilizável.` : ""}`,
        true,
      );
    }
  } catch (error) {
    showToast(`Falha ao exportar: ${error.message}`);
  } finally {
    setBusy(false);
    if (elements.cancelExportBtn) elements.cancelExportBtn.hidden = true;
    btn.innerHTML = '<span class="export-icon">↗</span> Exportar vídeo';
  }
});

// Wire Viral Clipper, Animated Captions, Auto-Reframe 9:16, Jump-Cut & Social Metadata controls
$("#viral-clipper-btn")?.addEventListener("click", () => {
  elements.viralStudio.hidden = false;
  if (!state.viralBatch.length && clips.length) runViralClipper();
});
$("#viral-scan-btn")?.addEventListener("click", runViralClipper);
$("#viral-batch-export-btn")?.addEventListener("click", runViralBatchExport);
$("#close-viral-studio")?.addEventListener("click", () => { elements.viralStudio.hidden = true; });

$("#captions-toggle-btn")?.addEventListener("click", () => {
  elements.captionsStudio.hidden = !elements.captionsStudio.hidden;
  if (!elements.captionsStudio.hidden && !$("#meta-title").value && clips.length) {
    refreshSocialMetadata();
  }
});
$("#close-captions-studio")?.addEventListener("click", () => { elements.captionsStudio.hidden = true; });
$("#smart-reframe-btn")?.addEventListener("click", runSmartAutoReframe);
$("#jumpcut-btn")?.addEventListener("click", runAutoJumpCut);

$("#safe-zone-toggle")?.addEventListener("click", () => {
  state.safeZoneVisible = !state.safeZoneVisible;
  updateSafeZoneOverlay();
});
$("#export-profile")?.addEventListener("change", () => {
  if (state.safeZoneVisible) updateSafeZoneOverlay();
});

$("#whisper-transcribe-btn")?.addEventListener("click", runLocalWhisperTranscription);
$("#sync-text-captions-btn")?.addEventListener("click", syncEditedTextToVoice);
$("#clear-captions-btn")?.addEventListener("click", () => {
  state.captions.words = [];
  $("#cap-text-editor").value = "";
  updateCaptionStatsUi();
  showToast("Legendas limpas.");
});

$("#captions-enabled")?.addEventListener("change", (e) => {
  state.captions.enabled = e.target.checked;
  updateLiveCaptionPreview(getCurrentSequencePosition());
});
$("#cap-presets")?.addEventListener("click", (e) => {
  const btn = e.target.closest(".cap-preset");
  if (!btn) return;
  const preset = btn.dataset.preset;
  state.captions.preset = preset;
  if (CAPTION_PRESET_COLORS[preset]) {
    state.captions.accentColor = CAPTION_PRESET_COLORS[preset];
    $("#cap-accent-color").value = CAPTION_PRESET_COLORS[preset];
  }
  document.querySelectorAll(".cap-preset").forEach((b) => b.classList.toggle("active", b === btn));
  updateLiveCaptionPreview(getCurrentSequencePosition());
});
$("#cap-position")?.addEventListener("change", (e) => {
  state.captions.position = e.target.value;
  updateLiveCaptionPreview(getCurrentSequencePosition());
});
$("#cap-size")?.addEventListener("change", (e) => {
  state.captions.fontSize = e.target.value;
  updateLiveCaptionPreview(getCurrentSequencePosition());
});
$("#cap-words-line")?.addEventListener("change", (e) => {
  state.captions.wordsPerLine = Number(e.target.value) || 3;
  updateLiveCaptionPreview(getCurrentSequencePosition());
});
$("#cap-accent-color")?.addEventListener("input", (e) => {
  state.captions.accentColor = e.target.value;
  updateLiveCaptionPreview(getCurrentSequencePosition());
});
$("#export-srt-btn")?.addEventListener("click", async () => {
  if (!state.captions.words.length) {
    showToast("Gere ou sincronize legendas antes de exportar .SRT.");
    return;
  }
  try {
    const res = await api.exportSrt({
      words: state.captions.words,
      wordsPerLine: state.captions.wordsPerLine,
      name: elements.projectName.value.trim() || "legendas",
    });
    if (!res.canceled) showToast(`Arquivo .SRT salvo em ${res.filePath}`);
  } catch (err) {
    showToast(`Erro ao salvar .SRT: ${err.message}`);
  }
});

$("#generate-meta-btn")?.addEventListener("click", async () => {
  await refreshSocialMetadata();
  showToast("Kit de Título Viral, Gancho e Hashtags atualizado!");
});
$("#meta-platform")?.addEventListener("change", () => refreshSocialMetadata());
$("#copy-meta-btn")?.addEventListener("click", async () => {
  const title = $("#meta-title").value.trim();
  const desc = $("#meta-description").value.trim();
  if (!title && !desc) {
    showToast("Gere o kit de postagem primeiro.");
    return;
  }
  const fullText = `${title}\n\n${desc}`;
  try {
    await navigator.clipboard.writeText(fullText);
    showToast("Título, gancho, descrição e hashtags copiados!");
  } catch {
    showToast("Não foi possível copiar automaticamente.");
  }
});

// ======================== FISH-AUDIO-STYLE VOICE STUDIO & CLONING WIRING ========================

async function loadVoiceCatalog(selectId = null) {
  if (!api || typeof api.getVoiceCatalog !== "function") return;
  try {
    const cat = await api.getVoiceCatalog();
    state.voiceCatalog = cat;
    renderVoiceLibrarySelect(selectId);
    renderVoiceClonesList();
  } catch (err) {
    console.warn("Voice catalog load error:", err);
  }
}

function renderVoiceLibrarySelect(preferId = null) {
  const sel = $("#voice-select");
  if (!sel) return;
  const filter = $("#voice-lang-filter")?.value || "all";
  const prevVal = preferId || sel.value;
  sel.replaceChildren();

  const clones = state.voiceCatalog.clones || [];
  const voices = state.voiceCatalog.voices || [];

  const addGroup = (label, items) => {
    if (!items.length) return;
    const og = document.createElement("optgroup");
    og.label = label;
    items.forEach((it) => {
      const opt = document.createElement("option");
      opt.value = it.id;
      opt.textContent = it.label;
      og.append(opt);
    });
    sel.append(og);
  };

  if (filter === "all" || filter === "clones") {
    addGroup(
      "★ Minhas Vozes Clonadas (10s)",
      clones.map((c) => ({ id: c.id, label: `★ ${c.name} (${c.f0Hz}Hz · ${c.timbreLabel})` })),
    );
  }
  if (filter === "all" || filter === "pt-BR") {
    addGroup(
      "🇧🇷 Português (Brasil) · Neural",
      voices.filter((v) => v.lang === "pt-BR").map((v) => ({ id: v.id, label: `${v.name} — ${v.style}` })),
    );
  }
  if (filter === "all" || filter === "en") {
    addGroup(
      "🇺🇸/🇬🇧 Inglês · Neural Multilingual",
      voices.filter((v) => v.lang.startsWith("en-")).map((v) => ({ id: v.id, label: `${v.name} — ${v.style}` })),
    );
  }
  if (filter === "all" || filter === "es") {
    addGroup(
      "🇪🇸 Espanhol · Neural",
      voices.filter((v) => v.lang.startsWith("es-")).map((v) => ({ id: v.id, label: `${v.name} — ${v.style}` })),
    );
  }
  if (filter === "all" || filter === "other") {
    addGroup(
      "🌍 Francês, Italiano, Japonês",
      voices.filter((v) => !v.lang.startsWith("pt-") && !v.lang.startsWith("en-") && !v.lang.startsWith("es-"))
        .map((v) => ({ id: v.id, label: `${v.name} — ${v.style}` })),
    );
  }

  if (prevVal && Array.from(sel.options).some((o) => o.value === prevVal)) {
    sel.value = prevVal;
  } else if (sel.options.length) {
    sel.selectedIndex = 0;
  }
}

function renderVoiceClonesList() {
  const list = $("#voice-clones-list");
  if (!list) return;
  const clones = state.voiceCatalog.clones || [];
  list.replaceChildren();
  if (!clones.length) {
    const empty = document.createElement("div");
    empty.className = "clone-empty";
    empty.textContent = "Nenhuma voz clonada salva ainda. Clone de um áudio/vídeo ou do clipe atual para reutilizar sempre.";
    list.append(empty);
    return;
  }
  clones.forEach((c) => {
    const row = document.createElement("div");
    row.className = "clone-item";
    const info = document.createElement("div");
    info.className = "clone-item-info";
    info.innerHTML = `<strong>★ ${escapeHtml(c.name)}</strong><span>${c.f0Hz}Hz · ${c.gender === "female" ? "Feminina" : "Masculina"} · ${escapeHtml(c.timbreLabel)} (${c.durationSec}s)</span>`;

    const acts = document.createElement("div");
    acts.className = "clone-item-actions";

    const useBtn = document.createElement("button");
    useBtn.className = "mini-primary-btn";
    useBtn.textContent = "Usar";
    useBtn.addEventListener("click", () => {
      $("#voice-lang-filter").value = "all";
      renderVoiceLibrarySelect(c.id);
      showToast(`Voz clonada "${c.name}" selecionada!`);
    });

    const playBtn = document.createElement("button");
    playBtn.className = "mini-btn";
    playBtn.textContent = "▶";
    playBtn.title = "Ouvir amostra original de 10s";
    playBtn.addEventListener("click", () => {
      const a = $("#voice-preview-audio");
      if (a && c.sampleUrl) {
        $("#voice-player-bar").hidden = false;
        a.src = c.sampleUrl;
        a.play().catch(() => {});
        $("#voice-render-meta").textContent = `Amostra original: ${c.name} (${c.durationSec}s)`;
      }
    });

    const delBtn = document.createElement("button");
    delBtn.className = "mini-btn danger";
    delBtn.textContent = "×";
    delBtn.title = "Excluir voz clonada";
    delBtn.addEventListener("click", async () => {
      await api.deleteVoiceClone(c.id);
      await loadVoiceCatalog();
      showToast(`Voz "${c.name}" removida.`);
    });

    acts.append(useBtn, playBtn, delBtn);
    row.append(info, acts);
    list.append(row);
  });
}

async function runVoiceSynthesize() {
  if (!api || typeof api.synthesizeVoice !== "function") {
    showToast(desktopOnlyMessage);
    return;
  }
  const text = ($("#voice-script")?.value || "").trim();
  if (!text) {
    showToast("Digite um texto ou roteiro para gerar a voz IA.");
    return;
  }
  const voiceId = $("#voice-select")?.value || "pt-BR-FranciscaNeural";
  setBusy(true);
  setStatus("Sintetizando voz neural com controle de emoções e masterização estúdio…");
  try {
    const res = await api.synthesizeVoice({
      text,
      voiceId,
      emotion: $("#voice-emotion")?.value || "neutro",
      speed: Number($("#voice-speed")?.value) || 1.0,
      pitchSt: Number($("#voice-pitch")?.value) || 0,
      mastering: $("#voice-mastering")?.checked !== false,
      fishApiKey: $("#fish-api-key")?.value?.trim() || "",
      fishReferenceId: $("#fish-ref-id")?.value?.trim() || "",
    });
    state.voiceLastRender = res;
    $("#voice-player-bar").hidden = false;
    const player = $("#voice-preview-audio");
    player.src = res.fileUrl;
    player.play().catch(() => {});
    $("#voice-render-meta").textContent = `${res.voiceName} · ${res.duration}s · ${res.words?.length || 0} palavras (${res.engine})`;
    $("#voice-attach-btn").disabled = false;
    $("#voice-save-btn").disabled = false;
    showToast(`Voz IA gerada (${res.duration}s · ${res.voiceName})!`);
    setStatus(`<b>Voz IA pronta (${escapeHtml(res.engine)}):</b> ${escapeHtml(res.voiceName)} · ${res.duration}s · ${res.words?.length || 0} palavras sincronizadas.`, true);
  } catch (err) {
    showToast(`Erro na Voz IA: ${err.message}`);
    setStatus(`Falha ao gerar voz IA: ${err.message}`);
  } finally {
    setBusy(false);
  }
}

async function attachVoiceoverToTimeline() {
  if (!state.voiceLastRender) return;
  const r = state.voiceLastRender;
  state.voiceover = {
    path: r.filePath,
    fileUrl: r.fileUrl,
    duration: r.duration,
    voiceName: r.voiceName,
    volume: 1.0,
    delay: 0,
    duckOthers: $("#voice-duck-others")?.checked !== false,
  };
  $("#voice-active-pill").hidden = false;
  $("#voice-active-pill").textContent = `● Narração: ${r.voiceName} (${r.duration}s)`;
  $("#voice-detach-btn").hidden = false;

  // Automatically feed exact word-level timestamps into Animated Captions!
  if (Array.isArray(r.words) && r.words.length) {
    state.captions.words = r.words;
    state.captions.enabled = true;
    if ($("#captions-enabled")) $("#captions-enabled").checked = true;
    if ($("#cap-text-editor")) $("#cap-text-editor").value = r.words.map((w) => w.word).join(" ");
    updateCaptionStatsUi();
    await refreshSocialMetadata();
  }
  syncAudioVolumes();
  showToast(`Narração implantada no vídeo (+ ${r.words?.length || 0} legendas animadas sincronizadas)!`);
  setStatus(`<b>Narração IA implantada:</b> ${escapeHtml(r.voiceName)} (${r.duration}s) com Auto-Ducking e legendas animadas sincronizadas.`, true);
}

async function cloneVoiceFromSource(sourcePath, start = 0, duration = 12) {
  if (!api || typeof api.createVoiceClone !== "function") {
    showToast(desktopOnlyMessage);
    return;
  }
  setBusy(true);
  setStatus("Analisando amostra de 10s (F0, gênero e timbre espectral de 6 bandas) para clonagem de voz…");
  try {
    const customName = ($("#clone-name")?.value || "").trim();
    const clone = await api.createVoiceClone({ sourcePath, name: customName, start, duration });
    if ($("#clone-name")) $("#clone-name").value = "";
    await loadVoiceCatalog(clone.id);
    showToast(`Voz "${clone.name}" clonada (${clone.f0Hz}Hz · ${clone.timbreLabel})!`);
    setStatus(`<b>Voz clonada salva no Cofre:</b> ★ ${escapeHtml(clone.name)} (${clone.f0Hz}Hz · ${escapeHtml(clone.timbreLabel)}). Pronta para narrar!`, true);
  } catch (err) {
    showToast(`Erro na clonagem de voz: ${err.message}`);
  } finally {
    setBusy(false);
  }
}

$("#voice-studio-btn")?.addEventListener("click", () => {
  elements.voiceStudio.hidden = !elements.voiceStudio.hidden;
  if (!elements.voiceStudio.hidden && !(state.voiceCatalog.voices || []).length) {
    loadVoiceCatalog();
  }
});
$("#close-voice-studio")?.addEventListener("click", () => { elements.voiceStudio.hidden = true; });
$("#voice-lang-filter")?.addEventListener("change", () => renderVoiceLibrarySelect());
$("#voice-speed")?.addEventListener("input", (e) => { $("#voice-speed-val").textContent = `${Number(e.target.value).toFixed(2)}x`; });
$("#voice-pitch")?.addEventListener("input", (e) => {
  const v = Number(e.target.value);
  $("#voice-pitch-val").textContent = `${v >= 0 ? "+" : ""}${v}st`;
});
$("#voice-duck-others")?.addEventListener("change", (e) => {
  if (state.voiceover) state.voiceover.duckOthers = e.target.checked;
  syncAudioVolumes();
});

$("#emotion-chips")?.addEventListener("click", (e) => {
  const btn = e.target.closest(".emo-chip");
  if (!btn) return;
  const tag = btn.dataset.tag;
  const ta = $("#voice-script");
  if (!ta) return;
  const st = ta.selectionStart ?? ta.value.length;
  const en = ta.selectionEnd ?? ta.value.length;
  const pad = st > 0 && !/\s$/.test(ta.value.slice(0, st)) ? " " : "";
  ta.value = `${ta.value.slice(0, st)}${pad}${tag} ${ta.value.slice(en)}`;
  ta.focus();
  const pos = st + pad.length + tag.length + 1;
  ta.setSelectionRange(pos, pos);
});

$("#voice-pull-stt-btn")?.addEventListener("click", () => {
  const txt = ($("#cap-text-editor")?.value || "").trim();
  if (!txt) {
    showToast("Nenhuma transcrição/legenda disponível ainda. Use 'Transcrever com Whisper IA' em Legendas IA primeiro.");
    return;
  }
  $("#voice-script").value = txt;
  showToast("Texto copiado das Legendas para o Estúdio de Voz!");
});

$("#voice-generate-btn")?.addEventListener("click", runVoiceSynthesize);
$("#voice-attach-btn")?.addEventListener("click", attachVoiceoverToTimeline);
$("#voice-detach-btn")?.addEventListener("click", () => {
  state.voiceover = null;
  if (elements.voiceoverAudio) elements.voiceoverAudio.pause();
  $("#voice-active-pill").hidden = true;
  $("#voice-detach-btn").hidden = true;
  syncAudioVolumes();
  showToast("Narração IA retirada do vídeo.");
});
$("#voice-save-btn")?.addEventListener("click", async () => {
  if (!state.voiceLastRender) return;
  try {
    const res = await api.saveVoiceFile({
      filePath: state.voiceLastRender.filePath,
      name: elements.projectName.value.trim() || "narracao-clipforge",
    });
    if (!res.canceled) showToast(`Áudio salvo em ${res.filePath}`);
  } catch (err) {
    showToast(`Erro ao salvar áudio: ${err.message}`);
  }
});

$("#clone-from-file-btn")?.addEventListener("click", async () => {
  if (!api || typeof api.pickVoiceSample !== "function") { showToast(desktopOnlyMessage); return; }
  const fp = await api.pickVoiceSample();
  if (fp) await cloneVoiceFromSource(fp, 0, 14);
});
$("#clone-from-clip-btn")?.addEventListener("click", async () => {
  const c = clips[state.selectedClipIndex] || clips[0];
  if (!c) { showToast("Adicione um vídeo na sequência para clonar a voz do clipe."); return; }
  await cloneVoiceFromSource(c.path, c.start || 0, Math.min(15, c.duration || 10));
});

// ======================== COLOR GRADING, SPEED, ZOOM, OVERLAYS & UNDO/REDO ========================

const LUT_PREVIEW_PRESETS = {
  none: { brightness: 0, contrast: 1.0, saturation: 1.0, warmth: 0, vignette: 0, bw: false, hue: 0 },
  cinema_teal: { brightness: -0.02, contrast: 1.12, saturation: 1.08, warmth: 0.04, vignette: 0.32, bw: false, hue: -6 },
  golden_hour: { brightness: 0.03, contrast: 1.07, saturation: 1.18, warmth: 0.12, vignette: 0.22, bw: false, hue: 0 },
  vivid_viral: { brightness: 0.02, contrast: 1.16, saturation: 1.28, warmth: 0.02, vignette: 0.12, bw: false, hue: 0 },
  noir_bw: { brightness: -0.02, contrast: 1.26, saturation: 0.0, warmth: 0, vignette: 0.45, bw: true, hue: 0 },
  cyber_cool: { brightness: -0.02, contrast: 1.18, saturation: 1.15, warmth: -0.11, vignette: 0.28, bw: false, hue: -14 },
  vintage_35mm: { brightness: 0.03, contrast: 0.94, saturation: 0.86, warmth: 0.08, vignette: 0.36, bw: false, hue: 4 },
  drama_moody: { brightness: -0.05, contrast: 1.22, saturation: 0.82, warmth: -0.03, vignette: 0.42, bw: false, hue: -4 },
};

function defaultClipGrade() {
  return {
    preset: "none",
    brightness: 0,
    contrast: 1.0,
    saturation: 1.0,
    warmth: 0,
    sharpness: 0,
    vignette: 0,
  };
}

function ensureClipGrade(clip) {
  if (!clip.grade || typeof clip.grade !== "object") {
    clip.grade = defaultClipGrade();
  }
  return clip.grade;
}

function applyClipVisualPreview(clip, localRatio = 0) {
  const v = elements.preview;
  if (!v) return;
  if (!clip || state.fxCompareRaw) {
    v.style.filter = "";
    v.style.transform = "";
    if (elements.previewVignette) elements.previewVignette.style.opacity = "0";
    return;
  }
  const g = clip.grade || defaultClipGrade();
  const preset = LUT_PREVIEW_PRESETS[g.preset] || LUT_PREVIEW_PRESETS.none;

  const bright = Math.max(0.5, Math.min(1.6, 1 + (Number(g.brightness) || 0) + preset.brightness));
  const cont = Math.max(0.5, Math.min(1.8, (Number(g.contrast) || 1) * preset.contrast));
  const sat = preset.bw ? 0 : Math.max(0, Math.min(2.2, (Number(g.saturation) || 1) * preset.saturation));
  const warmth = (Number(g.warmth) || 0) + preset.warmth;
  const sepia = warmth > 0.01 ? Math.min(0.42, warmth * 1.9) : 0;
  const hueRot = preset.hue + (warmth < -0.01 ? warmth * 95 : 0);
  const vig = Math.max(0, Math.min(1, (Number(g.vignette) || 0) + preset.vignette));

  const filterParts = [
    `brightness(${bright.toFixed(2)})`,
    `contrast(${cont.toFixed(2)})`,
    `saturate(${sat.toFixed(2)})`,
  ];
  if (preset.bw) filterParts.push("grayscale(1)");
  if (sepia > 0.01) filterParts.push(`sepia(${sepia.toFixed(2)})`);
  if (Math.abs(hueRot) >= 1) filterParts.push(`hue-rotate(${Math.round(hueRot)}deg)`);

  v.style.filter = filterParts.join(" ");
  if (elements.previewVignette) {
    elements.previewVignette.style.opacity = vig > 0.02 ? vig.toFixed(2) : "0";
  }

  // Dynamic Retention Zoom live preview
  const r = Math.max(0, Math.min(1, Number(localRatio) || 0));
  let scale = 1.0;
  if (clip.zoomMode === "zoom_in") scale = 1.0 + 0.12 * r;
  else if (clip.zoomMode === "zoom_out") scale = 1.12 - 0.12 * r;
  else if (clip.zoomMode === "punch_in") scale = r >= 0.28 && r <= 0.72 ? 1.13 : 1.0;
  v.style.transform = Math.abs(scale - 1) >= 0.002 ? `scale(${scale.toFixed(4)})` : "";
}

function updateLiveOverlaysPreview(seqPos = 0) {
  const hook = state.overlays.hook;
  const banner = elements.liveHookBanner;
  if (banner) {
    const text = (hook.text || "").trim();
    const inWindow = hook.fullVideo || (seqPos >= (Number(hook.start) || 0) && seqPos <= (Number(hook.start) || 0) + Math.max(0.5, Number(hook.duration) || 3.5));
    if (hook.enabled && text && clips.length && inWindow) {
      banner.hidden = false;
      banner.textContent = text;
      banner.className = `live-hook-banner pos-${hook.position || "top"} style-${hook.style || "viral_box"}`;
      if (hook.style === "neon_badge") {
        banner.style.background = hook.bgColor || "#D9FA68";
        banner.style.color = hook.textColor || "#0B0D12";
      } else {
        banner.style.background = hook.bgColor || "#E11D48";
        banner.style.color = hook.textColor || "#FFFFFF";
      }
    } else {
      banner.hidden = true;
    }
  }

  const wm = state.overlays.watermark;
  const wmImg = elements.liveWatermarkImg;
  if (wmImg) {
    if (wm.enabled && wm.fileUrl && clips.length) {
      if (wmImg.src !== wm.fileUrl) wmImg.src = wm.fileUrl;
      wmImg.hidden = false;
      wmImg.className = `live-watermark-img pos-${wm.position || "top-right"}`;
      wmImg.style.width = `${Math.round((Number(wm.scale) || 0.16) * 100)}%`;
      wmImg.style.opacity = String(Math.max(0.1, Math.min(1, Number(wm.opacity) || 0.85)));
    } else {
      wmImg.hidden = true;
    }
  }
}

function syncFxStudioFromSelectedClip() {
  const clip = clips[state.selectedClipIndex];
  const label = $("#fx-active-clip-label");
  if (!clip) {
    if (label) label.textContent = "Adicione um clipe na sequência para ajustar cor, velocidade e zoom dinâmico";
    return;
  }
  const g = ensureClipGrade(clip);
  const spd = clampClipSpeed(clip.speed);
  const effDur = clipEffectiveDuration(clip);

  if (label) {
    label.textContent = `Editando clipe #${state.selectedClipIndex + 1}: ${clip.name} (${clip.duration.toFixed(1)}s → ${effDur.toFixed(1)}s em ${spd.toFixed(2)}x)`;
  }
  document.querySelectorAll("#lut-presets .lut-chip").forEach((b) => {
    b.classList.toggle("active", b.dataset.lut === (g.preset || "none"));
  });

  const setRange = (id, valId, val, fmt) => {
    const el = $(id);
    const out = $(valId);
    if (el) el.value = String(val);
    if (out) out.textContent = fmt;
  };

  setRange("#fx-brightness", "#fx-brightness-val", Math.round((g.brightness || 0) * 100), `${Math.round((g.brightness || 0) * 100)}%`);
  setRange("#fx-contrast", "#fx-contrast-val", Math.round((g.contrast ?? 1) * 100), `${Math.round((g.contrast ?? 1) * 100)}%`);
  setRange("#fx-saturation", "#fx-saturation-val", Math.round((g.saturation ?? 1) * 100), `${Math.round((g.saturation ?? 1) * 100)}%`);
  setRange("#fx-warmth", "#fx-warmth-val", Math.round((g.warmth || 0) * 100), `${Math.round((g.warmth || 0) * 100)}`);
  setRange("#fx-sharpness", "#fx-sharpness-val", Math.round((g.sharpness || 0) * 100), `${Math.round((g.sharpness || 0) * 100)}%`);
  setRange("#fx-vignette", "#fx-vignette-val", Math.round((g.vignette || 0) * 100), `${Math.round((g.vignette || 0) * 100)}%`);

  setRange("#fx-speed", "#fx-speed-val", spd, `${spd.toFixed(2)}x`);
  if ($("#fx-speed-dur-pill")) {
    $("#fx-speed-dur-pill").textContent = `${clip.duration.toFixed(1)}s → ${effDur.toFixed(1)}s`;
  }
  document.querySelectorAll("#speed-pills .speed-pill").forEach((b) => {
    b.classList.toggle("active", Math.abs(Number(b.dataset.speed) - spd) < 0.02);
  });
  if ($("#fx-zoom-mode")) $("#fx-zoom-mode").value = clip.zoomMode || "none";
}

function syncOverlayStudioUi() {
  const h = state.overlays.hook;
  const w = state.overlays.watermark;
  if ($("#hook-enabled")) $("#hook-enabled").checked = Boolean(h.enabled);
  if ($("#hook-style")) $("#hook-style").value = h.style || "viral_box";
  if ($("#hook-position")) $("#hook-position").value = h.position || "top";
  if ($("#hook-text")) $("#hook-text").value = h.text || "";
  if ($("#hook-start")) $("#hook-start").value = String(h.start ?? 0);
  if ($("#hook-duration")) $("#hook-duration").value = String(h.duration ?? 3.5);
  if ($("#hook-full-video")) $("#hook-full-video").checked = Boolean(h.fullVideo);
  if ($("#hook-text-color")) $("#hook-text-color").value = h.textColor || "#FFFFFF";
  if ($("#hook-bg-color")) $("#hook-bg-color").value = h.bgColor || "#E11D48";

  if ($("#wm-enabled")) $("#wm-enabled").checked = Boolean(w.enabled);
  if ($("#wm-position")) $("#wm-position").value = w.position || "top-right";
  const scPct = Math.round((Number(w.scale) || 0.16) * 100);
  const opPct = Math.round((Number(w.opacity) || 0.85) * 100);
  if ($("#wm-scale")) $("#wm-scale").value = String(scPct);
  if ($("#wm-scale-val")) $("#wm-scale-val").textContent = `${scPct}%`;
  if ($("#wm-opacity")) $("#wm-opacity").value = String(opPct);
  if ($("#wm-opacity-val")) $("#wm-opacity-val").textContent = `${opPct}%`;
  if ($("#wm-file-label")) {
    $("#wm-file-label").textContent = w.name ? `Logo ativa: ${w.name}` : "Nenhuma imagem selecionada (PNG transparente recomendado)";
  }
  if ($("#wm-clear-btn")) $("#wm-clear-btn").hidden = !w.path;
  updateLiveOverlaysPreview(getCurrentSequencePosition());
}

function setAudioDenoise(enabled) {
  state.audioDenoise = Boolean(enabled);
  if ($("#audio-denoise")) $("#audio-denoise").checked = state.audioDenoise;
  if ($("#fx-denoise-toggle")) $("#fx-denoise-toggle").checked = state.audioDenoise;
}

// Undo / Redo History Engine (40-step timeline & studio history)
function captureHistorySnapshot() {
  return JSON.stringify({
    clips,
    transitions: state.transitions,
    selectedClipIndex: state.selectedClipIndex,
    overlays: state.overlays,
    brolls: state.brolls,
    captionsWords: state.captions.words,
    audioDenoise: state.audioDenoise,
  });
}

function updateHistoryButtons() {
  if (elements.undoBtn) elements.undoBtn.disabled = state.history.undo.length === 0;
  if (elements.redoBtn) elements.redoBtn.disabled = state.history.redo.length === 0;
}

function pushHistorySnapshot() {
  const snap = captureHistorySnapshot();
  const stack = state.history.undo;
  if (stack.length && stack[stack.length - 1] === snap) return;
  stack.push(snap);
  if (stack.length > 40) stack.shift();
  state.history.redo.length = 0;
  updateHistoryButtons();
}

async function restoreHistorySnapshot(snapStr) {
  const data = JSON.parse(snapStr);
  stopPlayback();
  clips.splice(0, clips.length, ...(Array.isArray(data.clips) ? data.clips : []));
  state.transitions = Array.isArray(data.transitions) ? data.transitions : [];
  state.selectedClipIndex = Math.max(0, Math.min(data.selectedClipIndex || 0, Math.max(0, clips.length - 1)));
  if (data.overlays) {
    if (data.overlays.hook) Object.assign(state.overlays.hook, data.overlays.hook);
    if (data.overlays.watermark) Object.assign(state.overlays.watermark, data.overlays.watermark);
  }
  state.brolls = Array.isArray(data.brolls) ? data.brolls : [];
  if (Array.isArray(data.captionsWords)) {
    state.captions.words = data.captionsWords;
    if ($("#cap-text-editor")) $("#cap-text-editor").value = data.captionsWords.map((w) => w.word).join(" ");
    if (typeof updateCaptionStatsUi === "function") updateCaptionStatsUi();
  }
  state.textEditCutSet.clear();
  setAudioDenoise(Boolean(data.audioDenoise));
  syncOverlayStudioUi();
  renderBrollList();
  renderTextEditWords();
  render();
  if (clips.length) await loadClipIntoPreview(state.selectedClipIndex, false, 0);
  else {
    await loadClipIntoPreview(0, false, 0);
    syncFxStudioFromSelectedClip();
  }
}

async function undoHistory() {
  if (!state.history.undo.length) return;
  state.history.redo.push(captureHistorySnapshot());
  const prev = state.history.undo.pop();
  updateHistoryButtons();
  await restoreHistorySnapshot(prev);
  showToast("Alteração desfeita (Ctrl+Z).");
}

async function redoHistory() {
  if (!state.history.redo.length) return;
  state.history.undo.push(captureHistorySnapshot());
  const next = state.history.redo.pop();
  updateHistoryButtons();
  await restoreHistorySnapshot(next);
  showToast("Alteração refeita (Ctrl+Y).");
}

async function duplicateSelectedClip() {
  const clip = clips[state.selectedClipIndex];
  if (!clip) {
    showToast("Selecione um clipe na timeline para duplicar.");
    return;
  }
  stopPlayback();
  pushHistorySnapshot();
  const copy = JSON.parse(JSON.stringify(clip));
  copy.uid = nextUid();
  copy.name = `${clip.name} (cópia)`;
  const insertAt = state.selectedClipIndex + 1;
  clips.splice(insertAt, 0, copy);
  state.transitions.splice(state.selectedClipIndex, 0, defaultTransition());
  state.selectedClipIndex = insertAt;
  render();
  await loadClipIntoPreview(insertAt, false, 0);
  showToast(`Clipe duplicado na posição #${insertAt + 1}.`);
}

// Wire History, Duplicate, Color/Speed Studio & Overlay Studio
elements.undoBtn?.addEventListener("click", undoHistory);
elements.redoBtn?.addEventListener("click", redoHistory);
$("#duplicate-clip-btn")?.addEventListener("click", duplicateSelectedClip);

$("#fx-studio-btn")?.addEventListener("click", () => {
  elements.fxStudio.hidden = !elements.fxStudio.hidden;
  if (!elements.fxStudio.hidden) syncFxStudioFromSelectedClip();
});
$("#close-fx-studio")?.addEventListener("click", () => { elements.fxStudio.hidden = true; });

$("#overlay-studio-btn")?.addEventListener("click", () => {
  elements.overlayStudio.hidden = !elements.overlayStudio.hidden;
  if (!elements.overlayStudio.hidden) syncOverlayStudioUi();
});
$("#close-overlay-studio")?.addEventListener("click", () => { elements.overlayStudio.hidden = true; });

$("#audio-denoise")?.addEventListener("change", (e) => {
  setAudioDenoise(e.target.checked);
  showToast(state.audioDenoise ? "Limpeza de Ruído IA (FFT De-Noise) ativada na exportação." : "Limpeza de Ruído IA desativada.");
});
$("#fx-denoise-toggle")?.addEventListener("change", (e) => {
  setAudioDenoise(e.target.checked);
  showToast(state.audioDenoise ? "Limpeza de Ruído IA (FFT De-Noise) ativada na exportação." : "Limpeza de Ruído IA desativada.");
});

$("#lut-presets")?.addEventListener("click", (e) => {
  const btn = e.target.closest(".lut-chip");
  if (!btn) return;
  const clip = clips[state.selectedClipIndex];
  if (!clip) { showToast("Adicione um clipe para aplicar Color Grading."); return; }
  pushHistorySnapshot();
  const g = ensureClipGrade(clip);
  g.preset = btn.dataset.lut || "none";
  syncFxStudioFromSelectedClip();
  applyClipVisualPreview(clip, 0);
  render();
  showToast(`Look "${btn.textContent}" aplicado ao clipe #${state.selectedClipIndex + 1}.`);
});

const bindGradeSlider = (inputId, valId, prop, scaleDiv, suffix) => {
  const el = $(inputId);
  if (!el) return;
  el.addEventListener("input", () => {
    const clip = clips[state.selectedClipIndex];
    if (!clip) return;
    const g = ensureClipGrade(clip);
    g[prop] = Number(el.value) / scaleDiv;
    if ($(valId)) $(valId).textContent = `${el.value}${suffix}`;
    applyClipVisualPreview(clip, 0);
  });
  el.addEventListener("change", () => {
    render();
  });
};
bindGradeSlider("#fx-brightness", "#fx-brightness-val", "brightness", 100, "%");
bindGradeSlider("#fx-contrast", "#fx-contrast-val", "contrast", 100, "%");
bindGradeSlider("#fx-saturation", "#fx-saturation-val", "saturation", 100, "%");
bindGradeSlider("#fx-warmth", "#fx-warmth-val", "warmth", 100, "");
bindGradeSlider("#fx-sharpness", "#fx-sharpness-val", "sharpness", 100, "%");
bindGradeSlider("#fx-vignette", "#fx-vignette-val", "vignette", 100, "%");

function applySelectedClipSpeed(rawSpeed) {
  const clip = clips[state.selectedClipIndex];
  if (!clip) { showToast("Adicione um clipe para alterar a velocidade."); return; }
  clip.speed = clampClipSpeed(rawSpeed);
  try { elements.preview.playbackRate = clip.speed; } catch {}
  syncFxStudioFromSelectedClip();
  render();
}

$("#speed-pills")?.addEventListener("click", (e) => {
  const btn = e.target.closest(".speed-pill");
  if (!btn) return;
  pushHistorySnapshot();
  applySelectedClipSpeed(Number(btn.dataset.speed));
});
$("#fx-speed")?.addEventListener("input", (e) => {
  applySelectedClipSpeed(Number(e.target.value));
});
$("#fx-zoom-mode")?.addEventListener("change", (e) => {
  const clip = clips[state.selectedClipIndex];
  if (!clip) return;
  pushHistorySnapshot();
  clip.zoomMode = e.target.value || "none";
  applyClipVisualPreview(clip, 0.5);
  render();
});

$("#fx-apply-all-btn")?.addEventListener("click", () => {
  const src = clips[state.selectedClipIndex];
  if (!src || clips.length < 2) {
    showToast("Adicione pelo menos 2 clipes para copiar os ajustes.");
    return;
  }
  pushHistorySnapshot();
  const srcGrade = JSON.parse(JSON.stringify(ensureClipGrade(src)));
  const srcSpeed = clampClipSpeed(src.speed);
  const srcZoom = src.zoomMode || "none";
  clips.forEach((c) => {
    c.grade = JSON.parse(JSON.stringify(srcGrade));
    c.speed = srcSpeed;
    c.zoomMode = srcZoom;
  });
  render();
  syncFxStudioFromSelectedClip();
  showToast(`Cor, velocidade (${srcSpeed}x) e zoom aplicados em todos os ${clips.length} clipes!`);
});

$("#fx-reset-btn")?.addEventListener("click", () => {
  const clip = clips[state.selectedClipIndex];
  if (!clip) return;
  pushHistorySnapshot();
  clip.grade = defaultClipGrade();
  clip.speed = 1.0;
  clip.zoomMode = "none";
  try { elements.preview.playbackRate = 1.0; } catch {}
  applyClipVisualPreview(clip, 0);
  syncFxStudioFromSelectedClip();
  render();
  showToast("Cor, velocidade e zoom restaurados para o padrão.");
});

// Hook Banner & Watermark Overlay Studio events
const syncHookFromInputs = () => {
  const h = state.overlays.hook;
  h.enabled = Boolean($("#hook-enabled")?.checked);
  h.style = $("#hook-style")?.value || "viral_box";
  h.position = $("#hook-position")?.value || "top";
  h.text = $("#hook-text")?.value || "";
  h.start = Math.max(0, Number($("#hook-start")?.value) || 0);
  h.duration = Math.max(0.5, Number($("#hook-duration")?.value) || 3.5);
  h.fullVideo = Boolean($("#hook-full-video")?.checked);
  h.textColor = $("#hook-text-color")?.value || "#FFFFFF";
  h.bgColor = $("#hook-bg-color")?.value || "#E11D48";
  updateLiveOverlaysPreview(getCurrentSequencePosition());
};
["#hook-enabled", "#hook-style", "#hook-position", "#hook-text", "#hook-start", "#hook-duration", "#hook-full-video", "#hook-text-color", "#hook-bg-color"]
  .forEach((sel) => {
    $(sel)?.addEventListener("input", syncHookFromInputs);
    $(sel)?.addEventListener("change", syncHookFromInputs);
  });

$("#overlay-pull-title-btn")?.addEventListener("click", () => {
  const t = ($("#meta-title")?.value || state.socialMeta?.title || "").trim();
  if (!t) {
    showToast("Gere um Título Viral em 'Legendas IA & Kit Social' ou 'Clipes Virais IA' primeiro.");
    return;
  }
  state.overlays.hook.text = t;
  state.overlays.hook.enabled = true;
  syncOverlayStudioUi();
  showToast("Título Viral puxado para o Banner de Gancho!");
});

$("#wm-pick-btn")?.addEventListener("click", async () => {
  if (!api || typeof api.pickImage !== "function") {
    showToast(desktopOnlyMessage);
    return;
  }
  const picked = await api.pickImage();
  if (!picked) return;
  pushHistorySnapshot();
  state.overlays.watermark.path = picked.path;
  state.overlays.watermark.name = picked.name;
  state.overlays.watermark.fileUrl = picked.fileUrl;
  state.overlays.watermark.enabled = true;
  syncOverlayStudioUi();
  showToast(`Marca d'água "${picked.name}" carregada!`);
});

$("#wm-clear-btn")?.addEventListener("click", () => {
  pushHistorySnapshot();
  state.overlays.watermark.enabled = false;
  state.overlays.watermark.path = "";
  state.overlays.watermark.name = "";
  state.overlays.watermark.fileUrl = "";
  syncOverlayStudioUi();
  showToast("Marca d'água removida.");
});

$("#wm-enabled")?.addEventListener("change", (e) => {
  state.overlays.watermark.enabled = e.target.checked;
  updateLiveOverlaysPreview(getCurrentSequencePosition());
});
$("#wm-position")?.addEventListener("change", (e) => {
  state.overlays.watermark.position = e.target.value;
  updateLiveOverlaysPreview(getCurrentSequencePosition());
});
$("#wm-scale")?.addEventListener("input", (e) => {
  const pct = Number(e.target.value) || 16;
  state.overlays.watermark.scale = pct / 100;
  if ($("#wm-scale-val")) $("#wm-scale-val").textContent = `${pct}%`;
  updateLiveOverlaysPreview(getCurrentSequencePosition());
});
$("#wm-opacity")?.addEventListener("input", (e) => {
  const pct = Number(e.target.value) || 85;
  state.overlays.watermark.opacity = pct / 100;
  if ($("#wm-opacity-val")) $("#wm-opacity-val").textContent = `${pct}%`;
  updateLiveOverlaysPreview(getCurrentSequencePosition());
});

// ======================== TEXT-BASED VIDEO EDITING (DESCRIPT-STYLE) ========================

const FILLER_WORD_SET = new Set([
  "e", "ee", "eee", "eh", "hm", "hmm", "humm", "ah", "ahh", "uh", "um", "uhm",
  "tipo", "ne", "ta", "assim", "entao", "enfim", "basicamente", "actually", "like",
]);

function normalizeWordToken(raw) {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function isFillerWord(word) {
  const norm = normalizeWordToken(word);
  if (!norm) return false;
  if (norm === "e") return false; // normal conjunction "e" (keep unless user clicks)
  return FILLER_WORD_SET.has(norm) || /^([ehau])\1{1,}$/.test(norm);
}

function seekSequenceToTime(seqSec) {
  if (!clips.length) return;
  const clamped = Math.max(0, Math.min(sequenceDuration(), Number(seqSec) || 0));
  for (let i = 0; i < clips.length; i++) {
    const st = getClipSequenceStart(i);
    const en = st + clipEffectiveDuration(clips[i]);
    if (clamped <= en || i === clips.length - 1) {
      const localEff = Math.max(0, clamped - st);
      const rawOffset = localEff * clampClipSpeed(clips[i].speed);
      loadClipIntoPreview(i, false, Math.min(clips[i].duration - 0.05, rawOffset));
      return;
    }
  }
}

function renderTextEditWords() {
  const box = $("#te-words-box");
  const stats = $("#te-stats");
  if (!box) return;
  const words = Array.isArray(state.captions.words) ? state.captions.words : [];
  box.replaceChildren();

  if (!words.length) {
    const empty = document.createElement("div");
    empty.className = "clone-empty";
    empty.innerHTML = "Nenhuma palavra transcrita ainda. Clique em <b>🎙 Transcrever Agora</b> (ou sincronize um roteiro em Legendas IA) para editar o vídeo pelo texto.";
    box.append(empty);
    if (stats) stats.textContent = "0 palavras · 0 marcadas para corte";
    return;
  }

  let cutDuration = 0;
  words.forEach((w, idx) => {
    const isCut = state.textEditCutSet.has(idx);
    if (isCut) cutDuration += Math.max(0.05, (w.end || 0) - (w.start || 0));
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `te-word${isFillerWord(w.word) ? " is-filler" : ""}${isCut ? " is-cut" : ""}`;
    btn.textContent = w.word;
    btn.title = `${formatTime(w.start, true)}–${formatTime(w.end, true)} · Clique para riscar · Duplo clique para saltar`;
    btn.addEventListener("click", (e) => {
      if (e.shiftKey && state.textEditLastIndex !== null) {
        const a = Math.min(state.textEditLastIndex, idx);
        const b = Math.max(state.textEditLastIndex, idx);
        const targetState = !state.textEditCutSet.has(idx);
        for (let k = a; k <= b; k++) {
          if (targetState) state.textEditCutSet.add(k);
          else state.textEditCutSet.delete(k);
        }
      } else {
        if (state.textEditCutSet.has(idx)) state.textEditCutSet.delete(idx);
        else state.textEditCutSet.add(idx);
      }
      state.textEditLastIndex = idx;
      renderTextEditWords();
    });
    btn.addEventListener("dblclick", () => {
      stopPlayback();
      seekSequenceToTime(w.start || 0);
    });
    box.append(btn);
  });

  if (stats) {
    stats.textContent = `${words.length} palavras · ${state.textEditCutSet.size} marcadas para corte (economizando ~${cutDuration.toFixed(1)}s)`;
  }
}

function applyTextBasedCutsToTimeline() {
  const words = Array.isArray(state.captions.words) ? state.captions.words : [];
  if (!clips.length || !words.length) {
    showToast("Transcreva o vídeo primeiro para cortar pelo texto.");
    return;
  }
  if (state.textEditCutSet.size === 0) {
    showToast("Clique nas palavras que deseja remover do vídeo antes de aplicar os cortes.");
    return;
  }
  const keptWords = words.filter((_w, i) => !state.textEditCutSet.has(i));
  if (!keptWords.length) {
    showToast("Mantenha pelo menos uma palavra no vídeo.");
    return;
  }

  const totalSeq = sequenceDuration();
  // Build merged kept intervals on sequence time with natural breathing room
  const rawIntervals = keptWords.map((w) => ({
    start: Math.max(0, (Number(w.start) || 0) - 0.08),
    end: Math.min(totalSeq, (Number(w.end) || 0) + 0.08),
  })).filter((it) => it.end > it.start);

  rawIntervals.sort((a, b) => a.start - b.start);
  const merged = [];
  for (const it of rawIntervals) {
    const last = merged[merged.length - 1];
    if (last && it.start - last.end <= 0.28) {
      last.end = Math.max(last.end, it.end);
    } else {
      merged.push({ ...it });
    }
  }

  // Map merged sequence intervals back onto underlying clips
  const newClips = [];
  const intervalMap = []; // [{ oldStart, oldEnd, newStart }]
  let newCursor = 0;

  for (const seg of merged) {
    const segStartNew = newCursor;
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i];
      const cStart = getClipSequenceStart(i);
      const cEff = clipEffectiveDuration(c);
      const cEnd = cStart + cEff;
      const ovS = Math.max(seg.start, cStart);
      const ovE = Math.min(seg.end, cEnd);
      const ovEff = ovE - ovS;
      if (ovEff < 0.22) continue;
      const spd = clampClipSpeed(c.speed);
      const subStart = Number((c.start + (ovS - cStart) * spd).toFixed(2));
      const subDur = Number(Math.min(c.sourceDuration - subStart, ovEff * spd).toFixed(2));
      if (subDur < 0.25) continue;
      newClips.push({
        ...c,
        grade: c.grade ? JSON.parse(JSON.stringify(c.grade)) : undefined,
        uid: nextUid(),
        start: subStart,
        duration: subDur,
      });
      newCursor += subDur / spd;
    }
    if (newCursor > segStartNew) {
      intervalMap.push({ oldStart: seg.start, oldEnd: seg.end, newStart: segStartNew });
    }
  }

  if (!newClips.length) {
    showToast("Os trechos mantidos ficaram curtos demais para gerar clipes válidos.");
    return;
  }

  stopPlayback();
  pushHistorySnapshot();
  clips.splice(0, clips.length, ...newClips);
  state.transitions = newClips.slice(1).map(() => ({
    ...defaultTransition(),
    type: "cut",
    duration: 0,
    relationshipLabel: "Corte por Texto IA",
    reason: "Trecho removido via Edição por Texto.",
  }));

  // Remap kept captions word timestamps onto the newly compacted timeline
  const remappedWords = [];
  for (const w of keptWords) {
    const mid = ((w.start || 0) + (w.end || 0)) / 2;
    const mapped = intervalMap.find((m) => mid >= m.oldStart - 0.1 && mid <= m.oldEnd + 0.1);
    if (!mapped) continue;
    const ns = Math.max(0, mapped.newStart + Math.max(0, (w.start || 0) - mapped.oldStart));
    const dur = Math.max(0.08, (w.end || 0) - (w.start || 0));
    remappedWords.push({
      word: w.word,
      start: Number(ns.toFixed(3)),
      end: Number((ns + dur).toFixed(3)),
    });
  }
  const removedCount = state.textEditCutSet.size;
  state.captions.words = remappedWords;
  state.textEditCutSet.clear();
  state.textEditLastIndex = null;
  if ($("#cap-text-editor")) $("#cap-text-editor").value = remappedWords.map((w) => w.word).join(" ");
  if (typeof updateCaptionStatsUi === "function") updateCaptionStatsUi();

  state.selectedClipIndex = 0;
  render();
  renderTextEditWords();
  loadClipIntoPreview(0, false, 0);
  showToast(`Edição por Texto aplicada: ${removedCount} palavras cortadas (${newClips.length} trechos limpos)!`);
  setStatus(`<b>Edição por Texto concluída:</b> ${removedCount} palavras removidas, ${newClips.length} segmentos limpos na timeline e legendas ressincronizadas (Ctrl+Z desfaz).`, true);
}

// ======================== AUTO B-ROLL IA (CUTAWAYS & PICTURE-IN-PICTURE) ========================

function updateLiveBrollPreview(seqPos = 0) {
  const v = elements.brollPreview;
  if (!v) return;
  const active = clips.length
    ? state.brolls.find((b) => seqPos >= (Number(b.start) || 0) && seqPos < (Number(b.start) || 0) + (Number(b.duration) || 0))
    : null;

  if (!active || !active.fileUrl) {
    if (!v.hidden) v.hidden = true;
    if (!v.paused) v.pause();
    return;
  }

  v.className = `broll-preview mode-${active.mode || "fullscreen"}`;
  if (v.hidden) v.hidden = false;
  if (v.dataset.brollPath !== active.path) {
    v.dataset.brollPath = active.path;
    v.src = active.fileUrl;
  }
  const target = Math.max(0, (Number(active.sourceStart) || 0) + (seqPos - (Number(active.start) || 0)));
  if (Math.abs((v.currentTime || 0) - target) > 0.25) {
    try { v.currentTime = target; } catch {}
  }
  if (state.isPlaying && v.paused) {
    v.play().catch(() => {});
  } else if (!state.isPlaying && !v.paused) {
    v.pause();
  }
}

function renderBrollList() {
  const list = $("#broll-list");
  if (!list) return;
  list.replaceChildren();
  if (!state.brolls.length) {
    const empty = document.createElement("div");
    empty.className = "clone-empty";
    empty.innerHTML = "Nenhum B-Roll inserido. Use <b>✨ Auto-Distribuir do Cofre</b> ou adicione um vídeo no ponto atual do playhead.";
    list.append(empty);
    renderTimelineBrollLane();
    updateLiveBrollPreview(getCurrentSequencePosition());
    if (!state.isBooting) scheduleAutosave();
    return;
  }

  state.brolls.forEach((b, idx) => {
    const card = document.createElement("div");
    card.className = "broll-card";
    card.innerHTML =
      (b.thumbUrl ? `<img class="broll-thumb" src="${b.thumbUrl}" alt="">` : '<div class="broll-thumb"></div>') +
      `<div class="broll-card-body">` +
        `<div class="broll-card-top">` +
          `<strong>#${idx + 1} · ${escapeHtml(b.name)}</strong>` +
          `<div class="clone-item-actions">` +
            `<button type="button" class="mini-btn br-jump" title="Visualizar B-Roll no monitor">▶</button>` +
            `<button type="button" class="mini-btn danger br-del" title="Remover B-Roll">×</button>` +
          `</div>` +
        `</div>` +
        `<div class="broll-card-controls">` +
          `<label class="clip-input" title="Início na timeline (s)"><span>IN</span><input type="number" class="br-start" min="0" step="0.5" value="${Number(b.start).toFixed(1)}"></label>` +
          `<label class="clip-input" title="Duração (s)"><span>DUR</span><input type="number" class="br-dur" min="0.5" max="30" step="0.5" value="${Number(b.duration).toFixed(1)}"></label>` +
          `<select class="br-mode" title="Estilo de exibição do B-Roll">` +
            `<option value="fullscreen"${b.mode === "fullscreen" ? " selected" : ""}>Tela Cheia (Cutaway)</option>` +
            `<option value="pip_tr"${b.mode === "pip_tr" ? " selected" : ""}>PiP Sup. Dir.</option>` +
            `<option value="pip_tl"${b.mode === "pip_tl" ? " selected" : ""}>PiP Sup. Esq.</option>` +
            `<option value="pip_br"${b.mode === "pip_br" ? " selected" : ""}>PiP Inf. Dir.</option>` +
            `<option value="pip_bl"${b.mode === "pip_bl" ? " selected" : ""}>PiP Inf. Esq.</option>` +
          `</select>` +
        `</div>` +
      `</div>`;

    card.querySelector(".br-start").addEventListener("change", (e) => {
      b.start = Math.max(0, Number(e.target.value) || 0);
      updateLiveBrollPreview(getCurrentSequencePosition());
    });
    card.querySelector(".br-dur").addEventListener("change", (e) => {
      b.duration = Math.max(0.5, Math.min(b.sourceDuration || 30, Number(e.target.value) || 2.5));
      updateLiveBrollPreview(getCurrentSequencePosition());
    });
    card.querySelector(".br-mode").addEventListener("change", (e) => {
      b.mode = e.target.value;
      updateLiveBrollPreview(getCurrentSequencePosition());
    });
    card.querySelector(".br-jump").addEventListener("click", () => {
      stopPlayback();
      seekSequenceToTime(b.start + 0.1);
      updateLiveBrollPreview(b.start + 0.1);
    });
    card.querySelector(".br-del").addEventListener("click", () => {
      pushHistorySnapshot();
      state.brolls.splice(idx, 1);
      renderBrollList();
    });

    list.append(card);
  });
  renderTimelineBrollLane();
  updateLiveBrollPreview(getCurrentSequencePosition());
  if (!state.isBooting) scheduleAutosave();
}

async function autoDistributeBrollsFromVault() {
  if (!clips.length) {
    showToast("Adicione vídeos à timeline antes de distribuir B-Roll.");
    return;
  }
  const total = sequenceDuration();
  if (total < 4.5) {
    showToast("A sequência precisa ter pelo menos 4.5s para distribuir B-Rolls automaticamente.");
    return;
  }
  const mainPaths = new Set(clips.map((c) => c.path));
  const externalShots = (state.vaultItems || []).filter((v) => v.sourcePath && !mainPaths.has(v.sourcePath));
  const pool = externalShots.length ? externalShots : (state.vaultItems || []);

  if (!pool.length) {
    showToast("Seu Cofre de Cenas está vazio. Salve cenas no Cofre ou clique em '＋ Vídeo B-Roll no Playhead'.");
    return;
  }

  const ranked = [...pool].sort((a, b) => (b.qualityScore || 0) - (a.qualityScore || 0));
  pushHistorySnapshot();
  const created = [];
  let cursor = Math.min(2.5, total * 0.22);
  let pickIdx = 0;

  while (cursor + 2.0 < total - 1.0 && created.length < 8) {
    const shot = ranked[pickIdx % ranked.length];
    pickIdx++;
    const bDur = Number(Math.min(3.0, shot.duration || 2.5, total - cursor - 0.8).toFixed(1));
    if (bDur < 0.8) break;
    created.push({
      id: `br_${Date.now().toString(36)}_${created.length}`,
      path: shot.materializedPath || shot.sourcePath,
      name: shot.title || shot.sourceVideoName || "B-Roll",
      fileUrl: shot.materializedUrl || shot.fileUrl,
      thumbUrl: shot.thumbUrl || null,
      start: Number(cursor.toFixed(1)),
      duration: bDur,
      sourceStart: shot.materializedPath ? 0 : Number(shot.start || 0),
      sourceDuration: Number(shot.duration || bDur),
      mode: created.length % 3 === 2 ? "pip_tr" : "fullscreen",
    });
    cursor += bDur + 4.0;
  }

  state.brolls = created;
  renderBrollList();
  showToast(`${created.length} cenas B-Roll distribuídas automaticamente mantendo o áudio contínuo!`);
  setStatus(`<b>B-Roll IA aplicado:</b> ${created.length} cutaways/PiP distribuídos ao longo de ${total.toFixed(1)}s sem interromper a fala ou música.`, true);
}

async function addBrollFromFileAtPlayhead() {
  if (!api || typeof api.pickVideos !== "function") {
    showToast(desktopOnlyMessage);
    return;
  }
  const paths = await api.pickVideos();
  if (!paths || !paths.length) return;
  pushHistorySnapshot();
  let cursor = getCurrentSequencePosition();
  for (const fp of paths) {
    try {
      const info = await api.inspect(fp);
      const dur = Number(Math.min(3.5, Math.max(0.6, info.duration || 2.5)).toFixed(1));
      state.brolls.push({
        id: `br_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        path: fp,
        name: fp.split(/[\\/]/).pop() || "B-Roll",
        fileUrl: info.fileUrl,
        thumbUrl: info.thumbUrl || null,
        start: Number(cursor.toFixed(1)),
        duration: dur,
        sourceStart: 0,
        sourceDuration: info.duration || dur,
        mode: "fullscreen",
      });
      cursor += dur + 2.5;
    } catch (err) {
      showToast(`Não foi possível carregar B-Roll: ${err.message}`);
    }
  }
  renderBrollList();
  showToast("Vídeo(s) adicionado(s) como camada B-Roll!");
}

// Wire Text-Based Editing & B-Roll Studio buttons
$("#text-edit-studio-btn")?.addEventListener("click", () => {
  elements.textEditStudio.hidden = !elements.textEditStudio.hidden;
  if (!elements.textEditStudio.hidden) renderTextEditWords();
});
$("#close-text-edit-studio")?.addEventListener("click", () => { elements.textEditStudio.hidden = true; });
$("#te-transcribe-btn")?.addEventListener("click", async () => {
  await runLocalWhisperTranscription();
  renderTextEditWords();
});
$("#te-mark-fillers-btn")?.addEventListener("click", () => {
  const words = Array.isArray(state.captions.words) ? state.captions.words : [];
  if (!words.length) { showToast("Transcreva o áudio primeiro."); return; }
  let count = 0;
  words.forEach((w, idx) => {
    if (isFillerWord(w.word)) {
      state.textEditCutSet.add(idx);
      count++;
    }
  });
  renderTextEditWords();
  showToast(count ? `${count} muletas de fala marcadas para corte!` : "Nenhuma muleta de fala encontrada.");
});
$("#te-clear-cuts-btn")?.addEventListener("click", () => {
  state.textEditCutSet.clear();
  state.textEditLastIndex = null;
  renderTextEditWords();
});
$("#te-apply-cuts-btn")?.addEventListener("click", applyTextBasedCutsToTimeline);

$("#broll-studio-btn")?.addEventListener("click", () => {
  elements.brollStudio.hidden = !elements.brollStudio.hidden;
  if (!elements.brollStudio.hidden) renderBrollList();
});
$("#close-broll-studio")?.addEventListener("click", () => { elements.brollStudio.hidden = true; });
$("#broll-auto-btn")?.addEventListener("click", autoDistributeBrollsFromVault);
$("#broll-add-file-btn")?.addEventListener("click", addBrollFromFileAtPlayhead);
$("#broll-clear-btn")?.addEventListener("click", () => {
  if (!state.brolls.length) return;
  pushHistorySnapshot();
  state.brolls = [];
  renderBrollList();
  showToast("Camadas B-Roll removidas.");
});

// ======================== PRO NLE PLAYHEAD, TRIM I/O, COVER PNG, FX COMPARE & AUTOSAVE RECOVERY ========================

const AUTOSAVE_STORAGE_KEY = "clipforge_autosave_v2";

function setProjectDirty(dirty) {
  state.isDirty = Boolean(dirty);
  if (elements.projectDirtyDot) {
    elements.projectDirtyDot.classList.toggle("dirty", state.isDirty);
    elements.projectDirtyDot.title = state.isDirty
      ? "Alterações não salvas (autosave local ativo · Ctrl+S para salvar projeto)"
      : "Projeto salvo";
  }
}

function scheduleAutosave() {
  if (!clips.length) {
    setProjectDirty(false);
    return;
  }
  setProjectDirty(true);
  clearTimeout(state.autosaveTimer);
  state.autosaveTimer = setTimeout(() => {
    try {
      if (!clips.length) return;
      const payload = buildSerializableProjectPayload();
      localStorage.setItem(
        AUTOSAVE_STORAGE_KEY,
        JSON.stringify({ savedAt: Date.now(), project: payload }),
      );
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, 1100);
}

function checkAutosaveRecovery() {
  try {
    const raw = localStorage.getItem(AUTOSAVE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const proj = parsed && parsed.project;
    if (!proj || !Array.isArray(proj.clips) || !proj.clips.length) return;
    if (!elements.recoveryBanner || !elements.recoveryBannerText) return;
    const when = new Date(parsed.savedAt || Date.now()).toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
    });
    elements.recoveryBannerText.textContent =
      `Sessão anterior encontrada: "${proj.name || "Projeto Expert"}" (${proj.clips.length} ${proj.clips.length === 1 ? "clipe" : "clipes"}, salvo às ${when}).`;
    elements.recoveryBanner.hidden = false;

    $("#recovery-restore-btn")?.addEventListener("click", async () => {
      elements.recoveryBanner.hidden = true;
      try {
        await applyLoadedProjectData(proj);
        setProjectDirty(true);
        showToast(`Sessão "${proj.name || "Projeto Expert"}" restaurada com sucesso!`);
      } catch (err) {
        showToast(`Não foi possível restaurar a sessão: ${err.message}`);
      }
    }, { once: true });

    $("#recovery-dismiss-btn")?.addEventListener("click", () => {
      elements.recoveryBanner.hidden = true;
      try { localStorage.removeItem(AUTOSAVE_STORAGE_KEY); } catch {}
    }, { once: true });
  } catch {
    // Corrupted storage entry
  }
}

function stepPlayhead(deltaSec) {
  if (!clips.length) return;
  stopPlayback();
  const cur = getCurrentSequencePosition();
  const next = Math.max(0, Math.min(sequenceDuration() - 0.02, cur + deltaSec));
  seekSequenceToTime(next);
}

async function trimClipInAtPlayhead() {
  const clip = clips[state.selectedClipIndex];
  if (!clip) {
    showToast("Selecione um clipe na timeline para definir o ponto IN.");
    return;
  }
  const curRaw = elements.preview.currentTime || clip.start;
  const clipEnd = clip.start + clip.duration;
  const newStart = Math.max(0, Math.min(clipEnd - 0.4, curRaw));
  if (Math.abs(newStart - clip.start) < 0.05) {
    showToast("Mova o playhead para frente antes de marcar IN (Tecla I).");
    return;
  }
  stopPlayback();
  pushHistorySnapshot();
  clip.start = Number(newStart.toFixed(2));
  clip.duration = Number(Math.max(0.4, clipEnd - clip.start).toFixed(2));
  try {
    clip.thumbUrl = await api.generateThumbnail(clip.path, clip.start + clip.duration * 0.35);
  } catch {}
  render();
  await loadClipIntoPreview(state.selectedClipIndex, false, 0);
  showToast(`Ponto IN ajustado para ${clip.start.toFixed(1)}s (duração ${clip.duration.toFixed(1)}s).`);
}

async function trimClipOutAtPlayhead() {
  const clip = clips[state.selectedClipIndex];
  if (!clip) {
    showToast("Selecione um clipe na timeline para definir o ponto OUT.");
    return;
  }
  const curRaw = elements.preview.currentTime || (clip.start + clip.duration);
  const newDur = Math.max(0.4, Math.min(clip.sourceDuration - clip.start, curRaw - clip.start));
  if (Math.abs(newDur - clip.duration) < 0.05) {
    showToast("Mova o playhead para o ponto final desejado antes de marcar OUT (Tecla O).");
    return;
  }
  stopPlayback();
  pushHistorySnapshot();
  clip.duration = Number(newDur.toFixed(2));
  render();
  await loadClipIntoPreview(state.selectedClipIndex, false, Math.max(0, clip.duration - 0.08));
  showToast(`Ponto OUT ajustado: duração agora é ${clip.duration.toFixed(1)}s.`);
}

async function removeSelectedClipWithUndo() {
  const idx = state.selectedClipIndex;
  if (!clips[idx]) return;
  stopPlayback();
  pushHistorySnapshot();
  const removed = clips.splice(idx, 1)[0];
  if (idx > 0 && idx - 1 < state.transitions.length) state.transitions.splice(idx - 1, 1);
  else if (state.transitions.length) state.transitions.splice(0, 1);
  render();
  if (clips.length) await loadClipIntoPreview(Math.min(idx, clips.length - 1), false, 0);
  else await loadClipIntoPreview(0, false, 0);
  showToast(`Clipe "${removed.name}" removido (Ctrl+Z desfaz).`);
}

function initTimelineScrubber() {
  const ruler = elements.timelineRuler;
  if (!ruler) return;
  let dragging = false;

  const scrubAtClientX = (clientX) => {
    const total = sequenceDuration();
    if (!clips.length || total <= 0) return;
    const rect = ruler.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const targetSec = ratio * total;
    updateTimelinePlayhead(targetSec);
    seekSequenceToTime(targetSec);
  };

  ruler.addEventListener("pointerdown", (e) => {
    if (!clips.length) return;
    dragging = true;
    stopPlayback();
    try { ruler.setPointerCapture(e.pointerId); } catch {}
    scrubAtClientX(e.clientX);
  });
  ruler.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    scrubAtClientX(e.clientX);
  });
  const endDrag = () => { dragging = false; };
  ruler.addEventListener("pointerup", endDrag);
  ruler.addEventListener("pointercancel", endDrag);
}

async function captureMonitorCoverPng() {
  const v = elements.preview;
  if (!clips.length || !v || !v.videoWidth || !v.videoHeight) {
    showToast("Carregue um vídeo no monitor antes de capturar a capa PNG.");
    return;
  }
  if (!api || typeof api.saveSnapshot !== "function") {
    showToast(desktopOnlyMessage);
    return;
  }
  try {
    const w = v.videoWidth;
    const h = v.videoHeight;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");

    // Bake active color grading filter unless comparing raw
    ctx.save();
    if (!state.fxCompareRaw && v.style.filter) {
      ctx.filter = v.style.filter;
    }
    ctx.drawImage(v, 0, 0, w, h);
    ctx.restore();

    // Bake active B-Roll video layer if visible
    const br = elements.brollPreview;
    if (br && !br.hidden && br.videoWidth > 0) {
      if (br.classList.contains("mode-fullscreen")) {
        ctx.drawImage(br, 0, 0, w, h);
      } else {
        const pipW = Math.round(w * 0.35);
        const pipH = Math.round(pipW * (10 / 16));
        const padX = Math.round(w * 0.04);
        const padY = Math.round(h * 0.05);
        let px = w - pipW - padX;
        let py = padY;
        if (br.classList.contains("mode-pip_tl")) { px = padX; py = padY; }
        else if (br.classList.contains("mode-pip_bl")) { px = padX; py = h - pipH - padY * 1.5; }
        else if (br.classList.contains("mode-pip_br")) { px = w - pipW - padX; py = h - pipH - padY * 1.5; }
        ctx.drawImage(br, px, py, pipW, pipH);
        ctx.strokeStyle = "rgba(255,255,255,0.88)";
        ctx.lineWidth = Math.max(3, Math.round(w * 0.004));
        ctx.strokeRect(px, py, pipW, pipH);
      }
    }

    // Bake vignette if active
    const vigOp = elements.previewVignette ? Number(elements.previewVignette.style.opacity || 0) : 0;
    if (!state.fxCompareRaw && vigOp > 0.02) {
      const grad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.72);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(1, `rgba(0,0,0,${(vigOp * 0.78).toFixed(2)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Bake watermark image if enabled
    const wm = state.overlays.watermark;
    const wmImg = elements.liveWatermarkImg;
    if (wm.enabled && wmImg && !wmImg.hidden && wmImg.complete && wmImg.naturalWidth > 0) {
      const wmW = Math.round(w * (Number(wm.scale) || 0.16));
      const wmH = Math.round(wmW * (wmImg.naturalHeight / wmImg.naturalWidth));
      const padX = Math.round(w * 0.032);
      const padY = Math.round(h * 0.032);
      let wx = w - wmW - padX;
      let wy = padY;
      if (wm.position === "top-left") { wx = padX; wy = padY; }
      else if (wm.position === "bottom-left") { wx = padX; wy = h - wmH - padY; }
      else if (wm.position === "bottom-right") { wx = w - wmW - padX; wy = h - wmH - padY; }
      else if (wm.position === "center") { wx = (w - wmW) / 2; wy = (h - wmH) / 2; }
      ctx.save();
      ctx.globalAlpha = Math.max(0.1, Math.min(1, Number(wm.opacity) || 0.85));
      ctx.drawImage(wmImg, wx, wy, wmW, wmH);
      ctx.restore();
    }

    // Bake Hook Banner text if currently visible
    const hook = state.overlays.hook;
    const banner = elements.liveHookBanner;
    if (hook.enabled && banner && !banner.hidden && hook.text.trim()) {
      const fontSize = Math.max(26, Math.round(Math.min(w, h) * 0.052));
      ctx.save();
      ctx.font = `900 ${fontSize}px "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const text = hook.text.trim().replace(/\s+/g, " ");
      const textW = Math.min(w * 0.86, ctx.measureText(text).width);
      const boxPadX = Math.round(fontSize * 0.55);
      const boxPadY = Math.round(fontSize * 0.35);
      const boxW = Math.min(w * 0.92, textW + boxPadX * 2);
      const boxH = fontSize + boxPadY * 2;
      let cy = Math.round(h * 0.14);
      if (hook.position === "upper_third") cy = Math.round(h * 0.25);
      else if (hook.position === "center") cy = Math.round(h * 0.5);
      else if (hook.position === "bottom") cy = Math.round(h * 0.8);
      if (hook.style !== "clean_bold") {
        ctx.fillStyle = hook.style === "cinema_bar" ? "rgba(0,0,0,0.72)" : (hook.bgColor || "#E11D48");
        ctx.fillRect((w - boxW) / 2, cy - boxH / 2, boxW, boxH);
      }
      ctx.fillStyle = hook.textColor || "#FFFFFF";
      ctx.fillText(text, w / 2, cy, w * 0.88);
      ctx.restore();
    }

    const dataUrl = canvas.toDataURL("image/png");
    const res = await api.saveSnapshot({
      dataUrl,
      name: elements.projectName.value.trim() || "capa-clipforge",
    });
    if (!res.canceled) {
      showToast(`Capa PNG (${w}×${h}) salva em ${res.filePath}!`);
    }
  } catch (err) {
    showToast(`Erro ao salvar capa PNG: ${err.message}`);
  }
}

function syncStudioButtonHighlights() {
  const pairs = [
    ["#viral-clipper-btn", elements.viralStudio],
    ["#captions-toggle-btn", elements.captionsStudio],
    ["#voice-studio-btn", elements.voiceStudio],
    ["#fx-studio-btn", elements.fxStudio],
    ["#overlay-studio-btn", elements.overlayStudio],
    ["#text-edit-studio-btn", elements.textEditStudio],
    ["#broll-studio-btn", elements.brollStudio],
  ];
  for (const [btnSel, panel] of pairs) {
    const btn = $(btnSel);
    if (btn && panel) btn.classList.toggle("studio-open", !panel.hidden);
  }
}

async function detectSystemGpuLabel() {
  if (!api || typeof api.getSystemCapabilities !== "function") return;
  try {
    const caps = await api.getSystemCapabilities();
    const lbl = $("#gpu-accel-label");
    const chk = $("#gpu-accel");
    if (caps?.gpu && lbl) {
      lbl.textContent = caps.gpu.available ? caps.gpu.label : "CPU x264";
      if (!caps.gpu.available && chk) {
        chk.checked = false;
        chk.title = "Nenhuma GPU H.264 dedicada detectada — usando codificador libx264 CPU";
      }
    }
  } catch {}
}

// Wire new pro transport buttons, FX Before/After compare, studio highlights & scrubber
$("#trim-in-btn")?.addEventListener("click", trimClipInAtPlayhead);
$("#trim-out-btn")?.addEventListener("click", trimClipOutAtPlayhead);
$("#snapshot-cover-btn")?.addEventListener("click", captureMonitorCoverPng);

$("#fx-compare-btn")?.addEventListener("click", (e) => {
  state.fxCompareRaw = !state.fxCompareRaw;
  const btn = e.currentTarget;
  btn.setAttribute("aria-pressed", String(state.fxCompareRaw));
  btn.classList.toggle("active-toggle", state.fxCompareRaw);
  btn.textContent = state.fxCompareRaw ? "👁 Vendo Original (Antes)" : "👁 Antes / Depois";
  const clip = clips[state.selectedClipIndex];
  applyClipVisualPreview(clip, 0);
});

[
  "#viral-clipper-btn", "#close-viral-studio",
  "#captions-toggle-btn", "#close-captions-studio",
  "#voice-studio-btn", "#close-voice-studio",
  "#fx-studio-btn", "#close-fx-studio",
  "#overlay-studio-btn", "#close-overlay-studio",
  "#text-edit-studio-btn", "#close-text-edit-studio",
  "#broll-studio-btn", "#close-broll-studio",
].forEach((sel) => {
  $(sel)?.addEventListener("click", () => setTimeout(syncStudioButtonHighlights, 0));
});

elements.projectName?.addEventListener("input", () => {
  if (!state.isBooting && clips.length) scheduleAutosave();
});

initTimelineScrubber();

// Boot
render();
syncOverlayStudioUi();
renderBrollList();
renderTextEditWords();
updateHistoryButtons();
syncStudioButtonHighlights();
state.isBooting = false;
loadVoiceCatalog();
refreshVault();
detectSystemGpuLabel();
checkAutosaveRecovery();
if (!api || typeof api.pickVideos !== "function") {
  setStatus(desktopOnlyMessage);
}
