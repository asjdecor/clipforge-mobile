const { app, BrowserWindow, dialog, ipcMain, shell } = require("electron");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const {
  run,
  detectSmartScenes,
  analyzeAndOptimizeSequence,
  optimizeClipOrder,
  detectMusicalBeats,
  analyzeLipSyncMusicPosition,
} = require("./ai-engine.cjs");
const { ShotVaultStore, sanitizeFileSegment } = require("./library-store.cjs");
const {
  extractAudioPcm16k,
  detectAutoJumpCuts,
  detectViralClips,
  autoSyncTextToAudio,
  generateSocialMetadata,
} = require("./viral-engine.cjs");
const {
  generateAssSubtitles,
  generateSrtSubtitles,
  escapeAssFilterPath,
} = require("./captions-engine.cjs");
const {
  VOICE_LIBRARY,
  EMOTION_TAGS,
  VoiceStudioStore,
} = require("./voice-engine.cjs");
const {
  COLOR_PRESETS,
  clampSpeed,
  getEffectiveClipDuration,
  buildAtempoChain,
  buildColorGradeFilters,
  buildDynamicZoomFilter,
  buildDenoiseAudioFilter,
  generateHookBannerAss,
  buildWatermarkPositionExpr,
  buildBrollFilterStage,
} = require("./effects-engine.cjs");

const isVideo = /\.(mp4|mov|m4v|mkv|avi|webm)$/i;
const isAudio = /\.(mp3|wav|m4a|aac|flac|ogg)$/i;
const isImage = /\.(png|jpe?g|webp|bmp)$/i;

const VALID_XFADE = new Set([
  "fade",
  "dissolve",
  "fadefast",
  "fadeslow",
  "fadeblack",
  "fadewhite",
  "hblur",
  "smoothleft",
  "smoothright",
  "smoothup",
  "smoothdown",
  "wipeleft",
  "wiperight",
  "slideleft",
  "slideright",
  "zoomin",
  "radial",
  "distance",
  "circleopen",
  "circleclose",
]);

let vault = null;
let voiceStore = null;
let activeExportChild = null;
let activeExportCanceled = false;
let cachedGpuEncoder = null;
let gpuProbePromise = null;

async function detectHardwareEncoder() {
  if (cachedGpuEncoder) return cachedGpuEncoder;
  if (gpuProbePromise) return gpuProbePromise;

  gpuProbePromise = (async () => {
    const candidates = [
      { codec: "h264_nvenc", label: "GPU NVENC" },
      { codec: "h264_qsv", label: "GPU QuickSync" },
      { codec: "h264_amf", label: "GPU AMF" },
    ];
    for (const cand of candidates) {
      try {
        await run("ffmpeg", [
          "-hide_banner", "-loglevel", "error",
          "-f", "lavfi", "-i", "color=c=black:s=128x128:d=0.04",
          "-frames:v", "1", "-pix_fmt", "yuv420p",
          "-c:v", cand.codec, "-f", "null", "-",
        ]);
        cachedGpuEncoder = { available: true, codec: cand.codec, label: cand.label };
        return cachedGpuEncoder;
      } catch {
        // try next hardware encoder
      }
    }
    cachedGpuEncoder = { available: false, codec: "libx264", label: "CPU x264" };
    return cachedGpuEncoder;
  })();

  return gpuProbePromise;
}

function buildVideoEncoderArgs(encoderCodec, quality = "balanced") {
  const q = quality === "fast" || quality === "max" ? quality : "balanced";
  if (encoderCodec === "h264_nvenc") {
    const map = {
      fast: ["-c:v", "h264_nvenc", "-preset", "p3", "-rc", "vbr", "-cq", "23", "-pix_fmt", "yuv420p"],
      balanced: ["-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr", "-cq", "19", "-pix_fmt", "yuv420p"],
      max: ["-c:v", "h264_nvenc", "-preset", "p7", "-rc", "vbr", "-cq", "16", "-pix_fmt", "yuv420p"],
    };
    return map[q];
  }
  if (encoderCodec === "h264_qsv") {
    const map = {
      fast: ["-c:v", "h264_qsv", "-preset", "veryfast", "-global_quality", "23", "-pix_fmt", "nv12"],
      balanced: ["-c:v", "h264_qsv", "-preset", "medium", "-global_quality", "19", "-pix_fmt", "nv12"],
      max: ["-c:v", "h264_qsv", "-preset", "veryslow", "-global_quality", "16", "-pix_fmt", "nv12"],
    };
    return map[q];
  }
  if (encoderCodec === "h264_amf") {
    const map = {
      fast: ["-c:v", "h264_amf", "-quality", "speed", "-rc", "cqp", "-qp_i", "22", "-qp_p", "22", "-pix_fmt", "yuv420p"],
      balanced: ["-c:v", "h264_amf", "-quality", "balanced", "-rc", "cqp", "-qp_i", "18", "-qp_p", "18", "-pix_fmt", "yuv420p"],
      max: ["-c:v", "h264_amf", "-quality", "quality", "-rc", "cqp", "-qp_i", "15", "-qp_p", "15", "-pix_fmt", "yuv420p"],
    };
    return map[q];
  }
  const map = {
    fast: ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p"],
    balanced: ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p"],
    max: ["-c:v", "libx264", "-preset", "slow", "-crf", "15", "-pix_fmt", "yuv420p"],
  };
  return map[q];
}

function getVault() {
  if (!vault) {
    vault = new ShotVaultStore(path.join(app.getPath("userData"), "clipforge-vault"));
  }
  return vault;
}

function getVoiceStore() {
  if (!voiceStore) {
    voiceStore = new VoiceStudioStore(path.join(app.getPath("userData"), "clipforge-voices"));
  }
  return voiceStore;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function parseFrameRate(rateStr) {
  if (!rateStr || typeof rateStr !== "string") return 30;
  const [num, den] = rateStr.split("/").map(Number);
  if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
    const fps = num / den;
    if (fps >= 10 && fps <= 120) return Number(fps.toFixed(2));
  }
  const parsed = Number(rateStr);
  return Number.isFinite(parsed) && parsed >= 10 && parsed <= 120 ? Number(parsed.toFixed(2)) : 30;
}

function resolveExportDimensions(clips, profile = "auto") {
  if (profile === "1080p") return { width: 1920, height: 1080 };
  if (profile === "1080p_vertical") return { width: 1080, height: 1920 };
  if (profile === "1080p_portrait") return { width: 1080, height: 1350 };
  if (profile === "1080p_square") return { width: 1080, height: 1080 };
  if (profile === "720p") return { width: 1280, height: 720 };

  // Smart Auto: detect dominant orientation and preserve high resolution up to 1080p
  let verticalCount = 0;
  let squareCount = 0;
  let maxW = 0;
  let maxH = 0;
  for (const clip of clips) {
    const w = Number(clip.width) || 1280;
    const h = Number(clip.height) || 720;
    if (h > w * 1.08) verticalCount++;
    else if (Math.abs(w - h) / Math.max(w, h) < 0.12) squareCount++;
    if (w > maxW) maxW = w;
    if (h > maxH) maxH = h;
  }

  if (verticalCount > clips.length / 2) {
    return maxH >= 1440 ? { width: 1080, height: 1920 } : { width: 720, height: 1280 };
  }
  if (squareCount > clips.length / 2) {
    return maxW >= 960 ? { width: 1080, height: 1080 } : { width: 720, height: 720 };
  }
  return maxW >= 1600 || maxH >= 900 ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
}

async function validateMp4Output(filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).size === 0) {
    throw new Error("O FFmpeg terminou, mas não gerou um arquivo de vídeo.");
  }
  const { stdout } = await run("ffprobe", [
    "-v", "error",
    "-show_entries", "format=format_name,duration:stream=codec_type,codec_name",
    "-of", "json",
    filePath,
  ]);
  const metadata = JSON.parse(stdout);
  const video = metadata.streams?.find((stream) => stream.codec_type === "video");
  const duration = Number(metadata.format?.duration);
  if (!video || video.codec_name !== "h264" || !Number.isFinite(duration) || duration <= 0 ||
      !metadata.format?.format_name?.split(",").includes("mp4")) {
    throw new Error("A exportação não produziu um MP4 H.264 válido.");
  }
  await run("ffmpeg", [
    "-v", "error", "-xerror", "-i", filePath,
    "-map", "0:v:0", "-map", "0:a?", "-t", "1", "-f", "null", "-",
  ]);
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1480,
    height: 960,
    minWidth: 1080,
    minHeight: 720,
    backgroundColor: "#0a0b0e",
    title: "ClipForge Expert AI",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.webContents.on("preload-error", (_event, preloadPath, error) => {
    console.error(`Falha ao carregar o preload ${preloadPath}: ${error.message}`);
    dialog.showErrorBox("Falha ao iniciar o ClipForge", error.message);
  });
  window.loadFile(path.join(__dirname, "index.html"));
}

ipcMain.handle("media:pick-video", async (event) => {
  const owner = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(owner, {
    title: "Adicionar vídeos",
    properties: ["openFile", "multiSelections"],
    filters: [{ name: "Vídeos", extensions: ["mp4", "mov", "m4v", "mkv", "avi", "webm"] }],
  });
  return result.canceled ? [] : result.filePaths;
});

ipcMain.handle("media:pick-audio", async (event) => {
  const owner = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(owner, {
    title: "Selecionar trilha sonora",
    properties: ["openFile"],
    filters: [{ name: "Áudio", extensions: ["mp3", "wav", "m4a", "aac", "flac", "ogg"] }],
  });
  return result.canceled ? null : result.filePaths[0];
});

ipcMain.handle("media:pick-image", async (event) => {
  const owner = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(owner, {
    title: "Selecionar logo ou marca d'água",
    properties: ["openFile"],
    filters: [{ name: "Imagens (PNG, JPG, WebP)", extensions: ["png", "jpg", "jpeg", "webp", "bmp"] }],
  });
  if (result.canceled || !result.filePaths.length) return null;
  const fp = result.filePaths[0];
  return {
    path: fp,
    name: path.basename(fp),
    fileUrl: pathToFileURL(fp).href,
  };
});

ipcMain.handle("effects:presets", async () => ({
  colorPresets: Object.values(COLOR_PRESETS),
}));

ipcMain.handle("system:capabilities", async () => {
  const gpu = await detectHardwareEncoder();
  return { gpu };
});

ipcMain.handle("media:save-snapshot", async (event, payload) => {
  const dataUrl = String(payload?.dataUrl || "");
  if (!dataUrl.startsWith("data:image/png;base64,")) {
    throw new Error("Imagem de capa inválida.");
  }
  const owner = BrowserWindow.fromWebContents(event.sender);
  const baseName = sanitizeFileSegment(payload?.name || "capa-clipforge");
  const sel = await dialog.showSaveDialog(owner, {
    title: "Salvar capa / thumbnail PNG",
    defaultPath: path.join(app.getPath("pictures"), `${baseName}-capa.png`),
    filters: [{ name: "Imagem PNG", extensions: ["png"] }],
  });
  if (sel.canceled || !sel.filePath) return { canceled: true };
  const base64 = dataUrl.slice("data:image/png;base64,".length);
  fs.writeFileSync(sel.filePath, Buffer.from(base64, "base64"));
  return { canceled: false, filePath: sel.filePath };
});

ipcMain.handle("media:export-cancel", async () => {
  if (!activeExportChild) return { canceled: false };
  activeExportCanceled = true;
  try {
    activeExportChild.kill("SIGTERM");
    setTimeout(() => {
      if (activeExportChild && !activeExportChild.killed) {
        try { activeExportChild.kill("SIGKILL"); } catch {}
      }
    }, 1500);
  } catch {}
  return { canceled: true };
});

ipcMain.handle("media:inspect", async (_event, filePath) => {
  if (typeof filePath !== "string" || !isVideo.test(filePath) || !fs.existsSync(filePath)) {
    throw new Error("Arquivo de vídeo inválido ou indisponível.");
  }
  const { stdout } = await run("ffprobe", [
    "-v", "error",
    "-show_entries", "format=duration:stream=codec_type,width,height,avg_frame_rate,r_frame_rate",
    "-of", "json",
    filePath,
  ]);
  const probe = JSON.parse(stdout);
  const video = probe.streams.find((stream) => stream.codec_type === "video");
  if (!video) throw new Error(`Nenhuma faixa de vídeo encontrada em ${path.basename(filePath)}.`);

  const duration = Number(probe.format.duration);
  const fps = parseFrameRate(video.avg_frame_rate && video.avg_frame_rate !== "0/0" ? video.avg_frame_rate : video.r_frame_rate);

  let thumbUrl = null;
  try {
    const hash = crypto.createHash("sha1").update(`${filePath}|0`).digest("hex").slice(0, 12);
    const thumbRes = await getVault().generateThumbnail(filePath, Math.min(1.0, duration * 0.25), `src_${hash}`);
    thumbUrl = thumbRes.thumbUrl;
  } catch {
    thumbUrl = null;
  }

  return {
    duration,
    width: video.width,
    height: video.height,
    fps,
    hasAudio: probe.streams.some((stream) => stream.codec_type === "audio"),
    fileUrl: pathToFileURL(filePath).href,
    thumbUrl,
  };
});

ipcMain.handle("media:thumbnail", async (_event, { filePath, timestamp }) => {
  if (typeof filePath !== "string" || !isVideo.test(filePath) || !fs.existsSync(filePath)) {
    throw new Error("Arquivo de vídeo inválido.");
  }
  const ts = Math.max(0, Number(timestamp) || 0);
  const hash = crypto.createHash("sha1").update(`${filePath}|${ts.toFixed(2)}`).digest("hex").slice(0, 12);
  const res = await getVault().generateThumbnail(filePath, ts, `clip_${hash}`);
  return res.thumbUrl;
});

ipcMain.handle("media:extract-audio", async (event, filePath) => {
  if (typeof filePath !== "string" || !isVideo.test(filePath) || !fs.existsSync(filePath)) {
    throw new Error("Arquivo de vídeo inválido ou indisponível.");
  }
  const { stdout } = await run("ffprobe", [
    "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_type",
    "-of", "json", filePath,
  ]);
  if (!JSON.parse(stdout).streams.length) {
    throw new Error(`O vídeo ${path.basename(filePath)} não contém faixa de áudio.`);
  }

  const selection = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
    title: "Extrair áudio do vídeo",
    defaultPath: path.join(path.dirname(filePath), `${path.parse(filePath).name}-audio.wav`),
    filters: [{ name: "Áudio WAV sem compressão", extensions: ["wav"] }],
  });
  if (selection.canceled || !selection.filePath) return { canceled: true };

  const temporaryPath = path.join(
    path.dirname(selection.filePath),
    `.${path.basename(selection.filePath)}.clipforge-${process.pid}-${Date.now()}.tmp.wav`,
  );
  try {
    await run("ffmpeg", [
      "-y", "-hide_banner", "-i", filePath, "-map", "0:a:0", "-vn",
      "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le", temporaryPath,
    ]);
    if (fs.existsSync(selection.filePath)) fs.copyFileSync(temporaryPath, selection.filePath);
    else fs.renameSync(temporaryPath, selection.filePath);
  } catch (error) {
    if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
    throw error;
  }
  if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
  return { canceled: false, filePath: selection.filePath };
});

ipcMain.handle("media:scenes", async (_event, payload) => {
  const filePath = typeof payload === "string" ? payload : payload?.filePath;
  const options = typeof payload === "object" && payload ? payload : {};
  if (typeof filePath !== "string" || !isVideo.test(filePath) || !fs.existsSync(filePath)) {
    throw new Error("Arquivo de vídeo inválido ou indisponível.");
  }

  let duration = Number(options.duration);
  if (!Number.isFinite(duration) || duration <= 0) {
    const { stdout } = await run("ffprobe", [
      "-v", "error", "-show_entries", "format=duration", "-of", "json", filePath,
    ]);
    duration = Number(JSON.parse(stdout).format.duration);
  }

  const analysis = await detectSmartScenes(filePath, duration, options);

  // Generate thumbnails for detected shots (in parallel batches of 4)
  const store = getVault();
  for (let i = 0; i < analysis.shots.length; i += 4) {
    const batch = analysis.shots.slice(i, i + 4);
    await Promise.all(
      batch.map(async (shot) => {
        try {
          const hash = crypto
            .createHash("sha1")
            .update(`${filePath}|${shot.start}|${shot.end}`)
            .digest("hex")
            .slice(0, 12);
          const res = await store.generateThumbnail(filePath, shot.thumbTime, `scene_${hash}`);
          shot.thumbUrl = res.thumbUrl;
        } catch {
          shot.thumbUrl = null;
        }
      }),
    );
  }

  return analysis;
});

ipcMain.handle("media:continuity", async (_event, payload) => {
  const clips = Array.isArray(payload) ? payload : payload?.clips;
  const preset = !Array.isArray(payload) && payload?.preset ? payload.preset : "ai_auto";
  if (!Array.isArray(clips) || clips.length < 2) {
    throw new Error("Adicione pelo menos dois clipes para a análise de união IA.");
  }
  for (const clip of clips) {
    if (
      !clip ||
      typeof clip.path !== "string" ||
      !isVideo.test(clip.path) ||
      !fs.existsSync(clip.path) ||
      !Number.isFinite(clip.start) ||
      !Number.isFinite(clip.duration) ||
      clip.start < 0 ||
      clip.duration <= 0
    ) {
      throw new Error("Confira os arquivos e os pontos de entrada dos clipes.");
    }
  }
  return analyzeAndOptimizeSequence(clips, preset);
});

ipcMain.handle("media:optimize-order", async (_event, clips) => {
  if (!Array.isArray(clips) || clips.length < 3) {
    throw new Error("Adicione pelo menos três clipes para otimizar a ordem do fluxo.");
  }
  for (const clip of clips) {
    if (!clip || typeof clip.path !== "string" || !isVideo.test(clip.path) || !fs.existsSync(clip.path)) {
      throw new Error("Um dos vídeos não está mais disponível.");
    }
  }
  return optimizeClipOrder(clips);
});

ipcMain.handle("media:beats", async (_event, filePath) => {
  if (typeof filePath !== "string" || !isAudio.test(filePath) || !fs.existsSync(filePath)) {
    throw new Error("Arquivo de áudio inválido ou indisponível.");
  }
  return detectMusicalBeats(filePath);
});

ipcMain.handle("media:lip-sync", async (_event, payload) => {
  const clips = Array.isArray(payload?.clips) ? payload.clips : [];
  const musicPath = payload?.musicPath;
  if (!clips.length) {
    throw new Error("Adicione pelo menos um vídeo para a visão labial IA.");
  }
  if (typeof musicPath !== "string" || !isAudio.test(musicPath) || !fs.existsSync(musicPath)) {
    throw new Error("Adicione uma música primeiro para alinhar a posição por leitura labial.");
  }
  for (const clip of clips) {
    if (!clip || typeof clip.path !== "string" || !isVideo.test(clip.path) || !fs.existsSync(clip.path)) {
      throw new Error("Um dos vídeos da sequência não está disponível.");
    }
  }
  return analyzeLipSyncMusicPosition(
    clips,
    musicPath,
    payload?.neuralLip || null,
    Array.isArray(payload?.transitions) ? payload.transitions : [],
  );
});

// ======================== VIRAL CLIPPER, CAPTIONS, JUMP-CUT & METADATA ========================

ipcMain.handle("viral:detect", async (_event, payload) => {
  const filePath = typeof payload === "string" ? payload : payload?.filePath;
  const options = typeof payload === "object" && payload ? payload : {};
  if (typeof filePath !== "string" || !isVideo.test(filePath) || !fs.existsSync(filePath)) {
    throw new Error("Arquivo de vídeo inválido ou indisponível.");
  }
  let duration = Number(options.duration);
  if (!Number.isFinite(duration) || duration <= 0) {
    const { stdout } = await run("ffprobe", [
      "-v", "error", "-show_entries", "format=duration", "-of", "json", filePath,
    ]);
    duration = Number(JSON.parse(stdout).format.duration);
  }
  const analysis = await detectViralClips(filePath, duration, options);
  const store = getVault();
  for (let i = 0; i < analysis.clips.length; i += 4) {
    const batch = analysis.clips.slice(i, i + 4);
    await Promise.all(
      batch.map(async (vc) => {
        try {
          const hash = crypto.createHash("sha1").update(`viral|${filePath}|${vc.start}|${vc.end}`).digest("hex").slice(0, 12);
          const res = await store.generateThumbnail(filePath, vc.thumbTime, `viral_${hash}`);
          vc.thumbUrl = res.thumbUrl;
        } catch {
          vc.thumbUrl = null;
        }
      }),
    );
  }
  return analysis;
});

ipcMain.handle("viral:jumpcut", async (_event, payload) => {
  const filePath = payload?.filePath;
  if (typeof filePath !== "string" || !isVideo.test(filePath) || !fs.existsSync(filePath)) {
    throw new Error("Arquivo de vídeo inválido ou indisponível.");
  }
  return detectAutoJumpCuts(
    filePath,
    Math.max(0, Number(payload?.start) || 0),
    Math.max(0.5, Number(payload?.duration) || 10),
    payload?.options || {},
  );
});

ipcMain.handle("viral:extract-pcm", async (_event, payload) => {
  const filePath = payload?.filePath;
  if (typeof filePath !== "string" || (!isVideo.test(filePath) && !isAudio.test(filePath)) || !fs.existsSync(filePath)) {
    throw new Error("Arquivo de mídia inválido para transcrição.");
  }
  const res = await extractAudioPcm16k(
    filePath,
    Math.max(0, Number(payload?.start) || 0),
    Math.max(0.5, Number(payload?.duration) || 60),
  );
  return {
    sampleRate: res.sampleRate,
    duration: res.duration,
    samples: res.samples,
  };
});

ipcMain.handle("viral:sync-text", async (_event, payload) => {
  const text = String(payload?.text || "").trim();
  if (!text) throw new Error("Digite ou cole o texto/letra para sincronizar.");
  const filePath = payload?.filePath && fs.existsSync(payload.filePath) ? payload.filePath : null;
  const words = await autoSyncTextToAudio(
    text,
    filePath,
    Math.max(0, Number(payload?.start) || 0),
    Math.max(1, Number(payload?.duration) || 15),
  );
  return { words };
});

ipcMain.handle("viral:metadata", async (_event, payload) => {
  return generateSocialMetadata(payload || {});
});

ipcMain.handle("captions:export-srt", async (event, payload) => {
  const words = Array.isArray(payload?.words) ? payload.words : [];
  if (!words.length) throw new Error("Gere ou adicione legendas primeiro.");
  const owner = BrowserWindow.fromWebContents(event.sender);
  const baseName = sanitizeFileSegment(payload?.name || "legendas-clipforge");
  const sel = await dialog.showSaveDialog(owner, {
    title: "Exportar arquivo de legendas (.srt)",
    defaultPath: path.join(app.getPath("videos"), `${baseName}.srt`),
    filters: [{ name: "Legendas SRT", extensions: ["srt"] }],
  });
  if (sel.canceled || !sel.filePath) return { canceled: true };
  const srt = generateSrtSubtitles(words, Number(payload?.wordsPerLine) || 4);
  fs.writeFileSync(sel.filePath, srt, "utf8");
  return { canceled: false, filePath: sel.filePath };
});

function buildSmartReframeCropExpr(clip, dims) {
  const track = Array.isArray(clip?.reframeTrack) ? clip.reframeTrack : [];
  const fxDefault = clamp(Number(clip?.focusX ?? 0.5), 0.1, 0.9);
  const fyDefault = clamp(Number(clip?.focusY ?? 0.44), 0.15, 0.85);

  let xExpr = `clip(iw*${fxDefault.toFixed(3)}-ow/2,0,iw-ow)`;
  if (track.length >= 2) {
    // Downsample to at most 14 smooth keyframes so FFmpeg crop expression stays crisp and fast
    const step = Math.max(1, Math.ceil(track.length / 14));
    const pts = [];
    for (let i = 0; i < track.length; i += step) pts.push(track[i]);
    const last = track[track.length - 1];
    if (pts[pts.length - 1] !== last) pts.push(last);

    let cxExpr = pts[pts.length - 1].cx.toFixed(3);
    for (let i = pts.length - 2; i >= 0; i--) {
      const a = pts[i];
      const b = pts[i + 1];
      const dt = Math.max(0.05, b.t - a.t);
      const slope = (b.cx - a.cx) / dt;
      const segExpr = `(${a.cx.toFixed(3)}+${slope.toFixed(4)}*(t-${a.t.toFixed(2)}))`;
      cxExpr = `if(lt(t,${b.t.toFixed(2)}),${segExpr},${cxExpr})`;
    }
    xExpr = `clip(iw*(${cxExpr})-ow/2,0,iw-ow)`;
  }
  const yExpr = `clip(ih*${fyDefault.toFixed(3)}-oh/2,0,ih-oh)`;
  return `crop=${dims.width}:${dims.height}:x='${xExpr}':y='${yExpr}'`;
}

ipcMain.handle("viral:batch-export", async (event, payload) => {
  const viralClips = Array.isArray(payload?.clips) ? payload.clips : [];
  if (!viralClips.length) throw new Error("Selecione pelo menos um clipe viral para exportar em lote.");
  const owner = BrowserWindow.fromWebContents(event.sender);
  const folderPick = await dialog.showOpenDialog(owner, {
    title: "Escolha a pasta para exportar os Clipes Virais prontos para postar",
    properties: ["openDirectory", "createDirectory"],
  });
  if (folderPick.canceled || !folderPick.filePaths.length) return { canceled: true };

  const outDir = folderPick.filePaths[0];
  const profile = payload?.profile || "1080p_vertical";
  const dims = resolveExportDimensions(viralClips, profile);
  const outFps = Number(payload?.fps) === 60 ? 60 : 30;
  const framing = payload?.framing || "smart_reframe";
  const captionCfg = payload?.captions || null;
  const exported = [];

  for (let i = 0; i < viralClips.length; i++) {
    const vc = viralClips[i];
    if (!vc || !vc.sourcePath || !fs.existsSync(vc.sourcePath)) continue;
    const rankStr = String(vc.rank || i + 1).padStart(2, "0");
    const scoreStr = String(vc.viralityScore || 85);
    const base = sanitizeFileSegment(`${payload?.prefix || "viral"}_${rankStr}_score${scoreStr}`);
    const outMp4 = path.join(outDir, `${base}.mp4`);
    let tempAss = null;

    try {
      const dur = Math.max(0.5, Number(vc.duration) || 15);
      const cropChain = framing === "blur"
        ? null
        : framing === "smart_reframe"
          ? buildSmartReframeCropExpr(vc, dims)
          : `crop=${dims.width}:${dims.height}`;

      const filters = [];
      if (framing === "blur") {
        filters.push(`[0:v:0]trim=duration=${dur.toFixed(3)},setpts=PTS-STARTPTS,fps=${outFps},setsar=1,split=2[bgraw][fgraw]`);
        filters.push(`[bgraw]scale=${dims.width}:${dims.height}:force_original_aspect_ratio=increase,crop=${dims.width}:${dims.height},gblur=sigma=24,eq=brightness=-0.12[bg]`);
        filters.push(`[fgraw]scale=${dims.width}:${dims.height}:force_original_aspect_ratio=decrease[fg]`);
        filters.push(`[bg][fg]overlay=(W-w)/2:(H-h)/2:shortest=1,format=yuv420p[vbase]`);
      } else {
        filters.push(
          `[0:v:0]trim=duration=${dur.toFixed(3)},setpts=PTS-STARTPTS,fps=${outFps},scale=${dims.width}:${dims.height}:force_original_aspect_ratio=increase:flags=lanczos,${cropChain},setsar=1,format=yuv420p[vbase]`,
        );
      }

      // Slice global captions into this viral clip's window if enabled
      let clipWords = Array.isArray(vc.words) ? vc.words : [];
      if (!clipWords.length && captionCfg && captionCfg.enabled && Array.isArray(captionCfg.words)) {
        const wStart = Number(vc.start) || 0;
        const wEnd = wStart + dur;
        clipWords = captionCfg.words
          .filter((w) => w.end > wStart && w.start < wEnd)
          .map((w) => ({
            word: w.word,
            start: Math.max(0, Number((w.start - wStart).toFixed(3))),
            end: Math.min(dur, Number((w.end - wStart).toFixed(3))),
          }));
      }

      if (captionCfg && captionCfg.enabled && clipWords.length) {
        tempAss = path.join(outDir, `.${base}-${process.pid}-${Date.now()}.tmp.ass`);
        const assText = generateAssSubtitles(clipWords, { ...captionCfg, width: dims.width, height: dims.height });
        fs.writeFileSync(tempAss, assText, "utf8");
        filters.push(`[vbase]ass=filename='${escapeAssFilterPath(tempAss)}'[vout]`);
        fs.writeFileSync(path.join(outDir, `${base}.srt`), generateSrtSubtitles(clipWords, captionCfg.wordsPerLine || 3), "utf8");
      } else {
        filters.push("[vbase]null[vout]");
      }

      const args = [
        "-y", "-hide_banner", "-loglevel", "error",
        "-ss", Math.max(0, Number(vc.start) || 0).toFixed(3),
        "-t", (dur + 0.12).toFixed(3),
        "-i", vc.sourcePath,
        "-filter_complex", filters.join(";"),
        "-map", "[vout]",
      ];
      if (vc.hasAudio !== false) {
        args.push("-map", "0:a:0?", "-af", `atrim=duration=${dur.toFixed(3)},asetpts=PTS-STARTPTS,dynaudnorm=f=150:g=13:p=0.92:m=6`, "-c:a", "aac", "-b:a", "192k", "-ar", "44100");
      } else {
        args.push("-an");
      }
      args.push("-c:v", "libx264", "-preset", "fast", "-crf", "19", "-t", dur.toFixed(3), "-movflags", "+faststart", outMp4);

      await run("ffmpeg", args);
      if (vc.metadata && vc.metadata.postKitText) {
        fs.writeFileSync(path.join(outDir, `${base}-post.txt`), vc.metadata.postKitText, "utf8");
      }
      exported.push(outMp4);
      if (event.sender && !event.sender.isDestroyed()) {
        event.sender.send("media:export-progress", Math.round(((i + 1) / viralClips.length) * 100));
      }
    } finally {
      if (tempAss && fs.existsSync(tempAss)) {
        try { fs.unlinkSync(tempAss); } catch {}
      }
    }
  }

  return { canceled: false, outDir, count: exported.length, files: exported };
});

// ======================== VOICE AI STUDIO (FISH AUDIO STYLE: TTS, EMOTIONS, VOICE CLONING) ========================

ipcMain.handle("voice:catalog", async () => {
  return {
    voices: VOICE_LIBRARY,
    emotions: EMOTION_TAGS,
    clones: getVoiceStore().listClones(),
  };
});

ipcMain.handle("voice:pick-sample", async (event) => {
  const owner = BrowserWindow.fromWebContents(event.sender);
  const res = await dialog.showOpenDialog(owner, {
    title: "Escolha uma amostra de voz de 5–30s (Áudio ou Vídeo)",
    properties: ["openFile"],
    filters: [
      { name: "Áudio ou Vídeo", extensions: ["mp3", "wav", "m4a", "aac", "ogg", "flac", "mp4", "mov", "mkv", "webm"] },
    ],
  });
  return res.canceled ? null : res.filePaths[0];
});

ipcMain.handle("voice:clone-create", async (_event, payload) => {
  return getVoiceStore().createClone(payload || {});
});

ipcMain.handle("voice:clone-delete", async (_event, id) => {
  return getVoiceStore().deleteClone(id);
});

ipcMain.handle("voice:synthesize", async (_event, payload) => {
  return getVoiceStore().synthesize(payload || {});
});

ipcMain.handle("voice:save-file", async (event, payload) => {
  const srcPath = payload?.filePath;
  if (!srcPath || !fs.existsSync(srcPath)) {
    throw new Error("Gere um áudio de voz IA primeiro.");
  }
  const owner = BrowserWindow.fromWebContents(event.sender);
  const baseName = sanitizeFileSegment(payload?.name || "narracao-clipforge");
  const sel = await dialog.showSaveDialog(owner, {
    title: "Salvar narração / voz IA",
    defaultPath: path.join(app.getPath("music"), `${baseName}.mp3`),
    filters: [
      { name: "Áudio MP3 (192kbps)", extensions: ["mp3"] },
      { name: "Áudio WAV sem compressão", extensions: ["wav"] },
    ],
  });
  if (sel.canceled || !sel.filePath) return { canceled: true };
  if (/\.wav$/i.test(sel.filePath)) {
    await run("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", srcPath, "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", sel.filePath]);
  } else {
    fs.copyFileSync(srcPath, sel.filePath);
  }
  return { canceled: false, filePath: sel.filePath };
});

// ======================== SHOT VAULT (REUSABLE SEPARATED MOVIES) ========================

ipcMain.handle("vault:list", async () => {
  return getVault().listItems();
});

ipcMain.handle("vault:save-shots", async (_event, payload) => {
  const shots = Array.isArray(payload) ? payload : payload?.shots || [];
  const options = !Array.isArray(payload) && payload ? payload : {};
  return getVault().saveShots(shots, options);
});

ipcMain.handle("vault:materialize", async (event, { id, choosePath }) => {
  let customPath = null;
  if (choosePath) {
    const owner = BrowserWindow.fromWebContents(event.sender);
    const items = getVault().listItems();
    const target = items.find((i) => i.id === id);
    const defaultName = `${sanitizeFileSegment(target ? target.title : "take")}.mp4`;
    const sel = await dialog.showSaveDialog(owner, {
      title: "Exportar cena separada (MP4)",
      defaultPath: path.join(app.getPath("videos"), defaultName),
      filters: [{ name: "Vídeo MP4", extensions: ["mp4"] }],
    });
    if (sel.canceled || !sel.filePath) return { canceled: true };
    customPath = sel.filePath;
  }
  const result = await getVault().materializeItem(id, customPath);
  return { canceled: false, ...result };
});

ipcMain.handle("vault:export-folder", async (event, { shots, prefix }) => {
  if (!Array.isArray(shots) || !shots.length) {
    throw new Error("Nenhuma cena selecionada para exportar.");
  }
  const owner = BrowserWindow.fromWebContents(event.sender);
  const folderPick = await dialog.showOpenDialog(owner, {
    title: "Escolha a pasta para salvar os takes separados (MP4)",
    properties: ["openDirectory", "createDirectory"],
  });
  if (folderPick.canceled || !folderPick.filePaths.length) return { canceled: true };

  const outDir = folderPick.filePaths[0];
  const store = getVault();
  const basePrefix = sanitizeFileSegment(prefix || "clipforge-cena");
  const exported = [];

  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    if (!shot || !shot.sourcePath || !fs.existsSync(shot.sourcePath)) continue;
    const num = String(i + 1).padStart(2, "0");
    const group = sanitizeFileSegment(shot.sceneGroup || "take");
    const outPath = path.join(outDir, `${basePrefix}_${num}_${group}.mp4`);
    await store.extractStandaloneTake({
      sourcePath: shot.sourcePath,
      start: shot.start,
      duration: shot.duration,
      hasAudio: shot.hasAudio !== false,
      outputPath: outPath,
    });
    exported.push(outPath);
    if (event.sender && !event.sender.isDestroyed()) {
      event.sender.send("media:export-progress", Math.round(((i + 1) / shots.length) * 100));
    }
  }

  return { canceled: false, outDir, count: exported.length, files: exported };
});

ipcMain.handle("vault:update", async (_event, { id, patch }) => {
  return getVault().updateItem(id, patch || {});
});

ipcMain.handle("vault:delete", async (_event, id) => {
  return getVault().deleteItem(id);
});

ipcMain.handle("vault:open-folder", async () => {
  const dir = getVault().takesDir;
  fs.mkdirSync(dir, { recursive: true });
  await shell.openPath(dir);
  return dir;
});

// ======================== PROJECT SAVE / LOAD ========================

ipcMain.handle("project:save", async (event, projectData) => {
  const owner = BrowserWindow.fromWebContents(event.sender);
  const sel = await dialog.showSaveDialog(owner, {
    title: "Salvar projeto ClipForge",
    defaultPath: path.join(app.getPath("documents"), `${sanitizeFileSegment(projectData?.name || "projeto-clipforge")}.clipforge.json`),
    filters: [{ name: "Projeto ClipForge", extensions: ["json"] }],
  });
  if (sel.canceled || !sel.filePath) return { canceled: true };
  fs.writeFileSync(sel.filePath, JSON.stringify({ version: 2, savedAt: Date.now(), ...projectData }, null, 2), "utf8");
  return { canceled: false, filePath: sel.filePath };
});

ipcMain.handle("project:load", async (event) => {
  const owner = BrowserWindow.fromWebContents(event.sender);
  const sel = await dialog.showOpenDialog(owner, {
    title: "Abrir projeto ClipForge",
    properties: ["openFile"],
    filters: [{ name: "Projeto ClipForge", extensions: ["json"] }],
  });
  if (sel.canceled || !sel.filePaths.length) return { canceled: true };
  const raw = JSON.parse(fs.readFileSync(sel.filePaths[0], "utf8"));
  return { canceled: false, filePath: sel.filePaths[0], project: raw };
});

// ======================== PRO-GRADE MULTI-TRANSITION EXPORT ========================

ipcMain.handle("media:export", async (event, project) => {
  if (!project || !Array.isArray(project.clips) || project.clips.length === 0) {
    throw new Error("Adicione pelo menos um vídeo à sequência.");
  }
  for (const clip of project.clips) {
    if (!clip || typeof clip.path !== "string" || !isVideo.test(clip.path) || !fs.existsSync(clip.path)) {
      throw new Error("Um dos vídeos da sequência não está mais disponível.");
    }
    if (!Number.isFinite(clip.start) || !Number.isFinite(clip.duration) || clip.start < 0 || clip.duration <= 0.2) {
      throw new Error("Confira os pontos de entrada e duração dos clipes.");
    }
  }
  if (project.music && (!isAudio.test(project.music) || !fs.existsSync(project.music))) {
    throw new Error("A faixa de música não está mais disponível.");
  }

  const owner = BrowserWindow.fromWebContents(event.sender);
  const baseName = sanitizeFileSegment(project.name || "clipforge-expert");
  const selection = await dialog.showSaveDialog(owner, {
    title: "Exportar vídeo final",
    defaultPath: path.join(app.getPath("videos"), `${baseName}.mp4`),
    filters: [{ name: "Vídeo MP4 (H.264)", extensions: ["mp4"] }],
  });
  if (selection.canceled || !selection.filePath) return { canceled: true };

  const dims = resolveExportDimensions(project.clips, project.profile || "auto");
  const outFps = Number(project.fps) === 60 ? 60 : 30;
  const framing = project.framing || "cover"; // smart_reframe | cover | blur | fit
  const colorMatch = project.colorMatch !== false;
  const audioNormalize = project.audioNormalize !== false;
  const audioDenoise = Boolean(project.audioDenoise);

  // Per-clip speed & effective output duration
  const speeds = project.clips.map((c) => clampSpeed(c.speed));
  const effDurations = project.clips.map((c) => getEffectiveClipDuration(c));

  // Normalize per-junction transitions (using effective speed-adjusted durations)
  const fallbackDur = clamp(Number(project.transition) || 0, 0, 0.8);
  const fallbackType = VALID_XFADE.has(project.transitionType) ? project.transitionType : "dissolve";

  const junctions = [];
  for (let i = 0; i < project.clips.length - 1; i++) {
    const rawJ = Array.isArray(project.transitions) ? project.transitions[i] : null;
    const prevEff = effDurations[i];
    const nextEff = effDurations[i + 1];
    const maxSafe = Math.min(0.85, prevEff * 0.38, nextEff * 0.38);

    let type = rawJ && rawJ.type ? rawJ.type : fallbackDur > 0 ? fallbackType : "cut";
    let dur = rawJ && Number.isFinite(Number(rawJ.duration)) ? Number(rawJ.duration) : fallbackDur;
    dur = clamp(dur, 0, maxSafe);
    if (type === "cut" || dur < 0.08 || !VALID_XFADE.has(type)) {
      type = "cut";
      dur = 0;
    }
    junctions.push({ type, duration: Number(dur.toFixed(3)) });
  }

  // Build fast-seek FFmpeg inputs (avoids decoding full source files from t=0!)
  const args = ["-y", "-hide_banner"];
  for (const clip of project.clips) {
    args.push(
      "-ss", Math.max(0, clip.start).toFixed(3),
      "-t", (clip.duration + 0.14).toFixed(3),
      "-i", clip.path,
    );
  }
  let nextInputIdx = project.clips.length;
  const musicIndex = project.music ? nextInputIdx++ : -1;
  if (project.music) args.push("-stream_loop", "-1", "-i", project.music);
  const hasVoiceover = Boolean(
    project.voiceover && typeof project.voiceover.path === "string" && fs.existsSync(project.voiceover.path),
  );
  const voiceIndex = hasVoiceover ? nextInputIdx++ : -1;
  if (hasVoiceover) args.push("-i", project.voiceover.path);

  const wmCfg = project.overlays && project.overlays.watermark ? project.overlays.watermark : null;
  const hasWatermark = Boolean(
    wmCfg && wmCfg.enabled && typeof wmCfg.path === "string" && isImage.test(wmCfg.path) && fs.existsSync(wmCfg.path),
  );
  const wmIndex = hasWatermark ? nextInputIdx++ : -1;
  if (hasWatermark) args.push("-i", wmCfg.path);

  // Active B-Roll video layers (fullscreen cutaways or Picture-in-Picture keeping main audio continuous)
  const validBrolls = Array.isArray(project.brolls)
    ? project.brolls
      .filter((b) => b && typeof b.path === "string" && isVideo.test(b.path) && fs.existsSync(b.path) && Number(b.duration) >= 0.4)
      .slice(0, 12)
      .map((b) => {
        const inputIdx = nextInputIdx++;
        const srcStart = Math.max(0, Number(b.sourceStart) || 0);
        const dur = Math.max(0.4, Number(b.duration) || 2.5);
        args.push("-ss", srcStart.toFixed(3), "-t", (dur + 0.15).toFixed(3), "-i", b.path);
        return { ...b, inputIdx, sourceStart: srcStart, duration: dur };
      })
    : [];

  const keepOriginalAudio = project.keepOriginalAudio !== false;
  const hasOriginalAudio = keepOriginalAudio && project.clips.some((clip) => clip.hasAudio);

  const filters = [];
  for (let i = 0; i < project.clips.length; i++) {
    const clip = project.clips[i];
    const durStr = clip.duration.toFixed(3);
    const speed = speeds[i];
    const effDur = effDurations[i];
    const effDurStr = effDur.toFixed(3);
    const ptsExpr = Math.abs(speed - 1.0) >= 0.01 ? `(PTS-STARTPTS)/${speed.toFixed(4)}` : "PTS-STARTPTS";

    // Build framing filter (Smart Face-Track Reframe / Cover / Blur Backdrop / Fit)
    let framingFilter;
    if (framing === "blur") {
      filters.push(
        `[${i}:v:0]trim=duration=${durStr},setpts=${ptsExpr},fps=${outFps},setsar=1,split=2[bgraw${i}][fgraw${i}]`,
      );
      filters.push(
        `[bgraw${i}]scale=${dims.width}:${dims.height}:force_original_aspect_ratio=increase,crop=${dims.width}:${dims.height},gblur=sigma=24,eq=brightness=-0.12[bg${i}]`,
      );
      filters.push(
        `[fgraw${i}]scale=${dims.width}:${dims.height}:force_original_aspect_ratio=decrease[fg${i}]`,
      );
      framingFilter = `[bg${i}][fg${i}]overlay=(W-w)/2:(H-h)/2:shortest=1,setsar=1`;
    } else if (framing === "fit") {
      framingFilter =
        `[${i}:v:0]trim=duration=${durStr},setpts=${ptsExpr},fps=${outFps},` +
        `scale=${dims.width}:${dims.height}:force_original_aspect_ratio=decrease:flags=lanczos,` +
        `pad=${dims.width}:${dims.height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`;
    } else if (framing === "smart_reframe") {
      // Smart Auto-Reframe: smoothly tracks speaker face center cx(t) across 9:16 / 4:5 / 1:1
      const smartCrop = buildSmartReframeCropExpr(clip, dims);
      framingFilter =
        `[${i}:v:0]trim=duration=${durStr},setpts=${ptsExpr},fps=${outFps},` +
        `scale=${dims.width}:${dims.height}:force_original_aspect_ratio=increase:flags=lanczos,` +
        `${smartCrop},setsar=1`;
    } else {
      // Default: Cover (cinematic full-frame fill without black bars)
      framingFilter =
        `[${i}:v:0]trim=duration=${durStr},setpts=${ptsExpr},fps=${outFps},` +
        `scale=${dims.width}:${dims.height}:force_original_aspect_ratio=increase:flags=lanczos,` +
        `crop=${dims.width}:${dims.height},setsar=1`;
    }

    // Optional AI Color & Exposure Harmonization
    let colorChain = "";
    if (colorMatch && clip.colorAdjust) {
      const b = clamp(Number(clip.colorAdjust.brightness) || 0, -0.14, 0.14).toFixed(3);
      const c = clamp(Number(clip.colorAdjust.contrast) || 1, 0.85, 1.15).toFixed(3);
      const s = clamp(Number(clip.colorAdjust.saturation) || 1, 0.8, 1.25).toFixed(3);
      colorChain += `,eq=brightness=${b}:contrast=${c}:saturation=${s}`;
      const w = clamp(Number(clip.colorAdjust.warmth) || 0, -0.08, 0.08);
      if (Math.abs(w) >= 0.015) {
        colorChain += `,colorbalance=rm=${w.toFixed(3)}:bm=${(-w).toFixed(3)}`;
      }
    }

    // Creative Color Grading (LUT Presets + Fine Sliders) & Dynamic Retention Zoom
    const gradeChain = buildColorGradeFilters(clip.grade);
    const zoomChain = buildDynamicZoomFilter(clip.zoomMode, dims, effDur);

    filters.push(`${framingFilter}${colorChain}${gradeChain}${zoomChain},format=yuv420p,settb=AVTB[v${i}]`);

    // Audio preparation per clip (with speed atempo + optional AI De-Noise + normalize)
    if (hasOriginalAudio) {
      if (clip.hasAudio) {
        const prevIsCut = i === 0 || junctions[i - 1].duration === 0;
        const nextIsCut = i === project.clips.length - 1 || junctions[i].duration === 0;
        const atempo = buildAtempoChain(speed);
        let aChain =
          `[${i}:a:0]atrim=duration=${durStr},asetpts=PTS-STARTPTS` +
          (atempo ? `,${atempo}` : "") +
          `,aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo`;
        if (audioDenoise) {
          aChain += buildDenoiseAudioFilter();
        }
        if (audioNormalize) {
          aChain += ",dynaudnorm=f=150:g=13:p=0.92:m=6";
        }
        if (prevIsCut) {
          aChain += ",afade=t=in:d=0.018";
        }
        if (nextIsCut && effDur > 0.12) {
          aChain += `,afade=t=out:st=${Math.max(0, effDur - 0.025).toFixed(3)}:d=0.025`;
        }
        aChain += `,atrim=duration=${effDurStr},asetpts=PTS-STARTPTS`;
        filters.push(`${aChain}[orig${i}]`);
      } else {
        filters.push(`anullsrc=r=44100:cl=stereo,atrim=duration=${effDurStr},asetpts=PTS-STARTPTS[orig${i}]`);
      }
    }
  }

  // Chain video transitions (heterogeneous per-junction xfade + hard cuts!)
  let lastVideo = "v0";
  let elapsed = effDurations[0];
  for (let i = 1; i < project.clips.length; i++) {
    const label = i === project.clips.length - 1 ? "vout" : `vx${i}`;
    const junc = junctions[i - 1];
    if (junc.duration > 0 && junc.type !== "cut") {
      const offset = Math.max(0.01, elapsed - junc.duration).toFixed(3);
      filters.push(
        `[${lastVideo}][v${i}]xfade=transition=${junc.type}:duration=${junc.duration.toFixed(3)}:offset=${offset},settb=AVTB[${label}]`,
      );
      elapsed += effDurations[i] - junc.duration;
    } else {
      filters.push(`[${lastVideo}][v${i}]concat=n=2:v=1:a=0,settb=AVTB[${label}]`);
      elapsed += effDurations[i];
    }
    lastVideo = label;
  }
  if (project.clips.length === 1) filters.push("[v0]null[vout]");

  const outputDuration = Math.max(0.4, elapsed);

  // Chain original audio aligned 1:1 with video transitions
  if (hasOriginalAudio) {
    let lastAudio = "orig0";
    for (let i = 1; i < project.clips.length; i++) {
      const label = i === project.clips.length - 1 ? "aorig" : `ax${i}`;
      const junc = junctions[i - 1];
      if (junc.duration > 0 && junc.type !== "cut") {
        filters.push(`[${lastAudio}][orig${i}]acrossfade=d=${junc.duration.toFixed(3)}:c1=tri:c2=tri[${label}]`);
      } else {
        filters.push(`[${lastAudio}][orig${i}]concat=n=2:v=0:a=1[${label}]`);
      }
      lastAudio = label;
    }
    if (project.clips.length === 1) filters.push("[orig0]anull[aorig]");
  }

  // Mix original audio, music (with lip-sync offset/delay) and AI Voiceover with true dynamic sidechain ducking!
  const mixInputs = [];
  const useSidechainDuck = hasVoiceover && project.voiceover.duckOthers !== false;
  let origPad = null;
  let musicPad = null;

  if (hasOriginalAudio) {
    const origBaseVol = clamp(Number(project.originalVolume ?? 0.65), 0.05, 1.25);
    filters.push(`[aorig]volume=${origBaseVol.toFixed(2)}[aorig_v]`);
    origPad = "[aorig_v]";
  }
  if (musicIndex >= 0) {
    const musicBaseVol = clamp(Number(project.musicVolume ?? 0.72), 0.05, 1.25);
    const musicOffset = Math.max(0, Number(project.musicOffset) || 0);
    const musicDelay = clamp(Number(project.musicDelay) || 0, 0, Math.max(0, outputDuration - 0.3));
    const musicPlayDur = Math.max(0.25, outputDuration - musicDelay);
    const fadeOutDur = Math.min(1.4, musicPlayDur * 0.25);
    const fadeOutStart = Math.max(musicDelay, outputDuration - fadeOutDur).toFixed(3);
    const delayMs = Math.round(musicDelay * 1000);
    const delayFilter = delayMs > 0 ? `,adelay=${delayMs}|${delayMs}` : "";
    filters.push(
      `[${musicIndex}:a:0]atrim=start=${musicOffset.toFixed(3)}:duration=${musicPlayDur.toFixed(3)},asetpts=PTS-STARTPTS,` +
      `aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo${delayFilter},` +
      `afade=t=in:st=${musicDelay.toFixed(3)}:d=0.20,afade=t=out:st=${fadeOutStart}:d=${fadeOutDur.toFixed(3)},volume=${musicBaseVol.toFixed(2)},` +
      `apad,atrim=duration=${outputDuration.toFixed(3)}[music]`,
    );
    musicPad = "[music]";
  }
  if (voiceIndex >= 0) {
    const voVol = clamp(Number(project.voiceover.volume ?? 1.0), 0.1, 1.5).toFixed(2);
    const voDelay = clamp(Number(project.voiceover.delay) || 0, 0, Math.max(0, outputDuration - 0.2));
    const voDelayMs = Math.round(voDelay * 1000);
    const voDelayF = voDelayMs > 0 ? `,adelay=${voDelayMs}|${voDelayMs}` : "";
    filters.push(
      `[${voiceIndex}:a:0]asetpts=PTS-STARTPTS,aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo${voDelayF},` +
      `volume=${voVol},apad,atrim=duration=${outputDuration.toFixed(3)}[vo_track]`,
    );

    const duckTargets = (origPad ? 1 : 0) + (musicPad ? 1 : 0);
    if (useSidechainDuck && duckTargets > 0) {
      const splitLabels = ["[vo_mix]"];
      for (let k = 0; k < duckTargets; k++) splitLabels.push(`[vo_sc${k}]`);
      filters.push(`[vo_track]asplit=${duckTargets + 1}${splitLabels.join("")}`);
      let scIdx = 0;
      if (origPad) {
        filters.push(`${origPad}[vo_sc${scIdx++}]sidechaincompress=threshold=0.035:ratio=4.5:attack=25:release=340:makeup=1[aorig_duck]`);
        origPad = "[aorig_duck]";
      }
      if (musicPad) {
        filters.push(`${musicPad}[vo_sc${scIdx++}]sidechaincompress=threshold=0.028:ratio=6.0:attack=20:release=420:makeup=1[music_duck]`);
        musicPad = "[music_duck]";
      }
      mixInputs.push("[vo_mix]");
    } else {
      mixInputs.push("[vo_track]");
    }
  }
  if (origPad) mixInputs.unshift(origPad);
  if (musicPad) mixInputs.push(musicPad);

  if (mixInputs.length === 1) {
    filters.push(`${mixInputs[0]}alimiter=limit=0.95[aout]`);
  } else if (mixInputs.length > 1) {
    filters.push(`${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=first:normalize=0,alimiter=limit=0.95[aout]`);
  }

  // Optional B-Roll Cutaways / PiP, Logo / Watermark Overlay, Hook Banner (ASS) & Animated Captions (ASS)
  let tempAssPath = null;
  let tempHookAssPath = null;
  let finalVideoLabel = "[vout]";

  for (let bIdx = 0; bIdx < validBrolls.length; bIdx++) {
    const br = validBrolls[bIdx];
    const nextLbl = `[vbr${bIdx}]`;
    const stages = buildBrollFilterStage(br, br.inputIdx, finalVideoLabel, nextLbl, dims, outFps, bIdx);
    filters.push(...stages);
    finalVideoLabel = nextLbl;
  }

  if (hasWatermark && wmIndex >= 0) {
    const wmW = Math.max(32, Math.round(dims.width * clamp(Number(wmCfg.scale) || 0.16, 0.05, 0.45)));
    const wmAlpha = clamp(Number(wmCfg.opacity) || 0.85, 0.1, 1.0).toFixed(2);
    const wmPos = buildWatermarkPositionExpr(wmCfg.position || "top-right", dims);
    filters.push(`[${wmIndex}:v]format=rgba,scale=${wmW}:-1,colorchannelmixer=aa=${wmAlpha}[wm_img]`);
    filters.push(`${finalVideoLabel}[wm_img]overlay=${wmPos}[vwm]`);
    finalVideoLabel = "[vwm]";
  }

  const hookAssContent = project.overlays && project.overlays.hook
    ? generateHookBannerAss(project.overlays.hook, dims, outputDuration)
    : null;
  if (hookAssContent) {
    tempHookAssPath = path.join(
      path.dirname(selection.filePath),
      `.${path.basename(selection.filePath)}.clipforge-hook-${process.pid}-${Date.now()}.tmp.ass`,
    );
    fs.writeFileSync(tempHookAssPath, hookAssContent, "utf8");
    filters.push(`${finalVideoLabel}ass=filename='${escapeAssFilterPath(tempHookAssPath)}'[vhook]`);
    finalVideoLabel = "[vhook]";
  }

  if (project.captions && project.captions.enabled && Array.isArray(project.captions.words) && project.captions.words.length) {
    tempAssPath = path.join(
      path.dirname(selection.filePath),
      `.${path.basename(selection.filePath)}.clipforge-${process.pid}-${Date.now()}.tmp.ass`,
    );
    const assContent = generateAssSubtitles(project.captions.words, {
      ...project.captions,
      width: dims.width,
      height: dims.height,
    });
    fs.writeFileSync(tempAssPath, assContent, "utf8");
    filters.push(`${finalVideoLabel}ass=filename='${escapeAssFilterPath(tempAssPath)}'[vcap]`);
    finalVideoLabel = "[vcap]";
  }

  // Optional Cinematic Fade-In from Black & Fade-Out to Black
  if (project.cinemaFades && outputDuration >= 1.5) {
    const fadeInD = Math.min(0.45, outputDuration * 0.18).toFixed(3);
    const fadeOutD = Math.min(0.6, outputDuration * 0.22).toFixed(3);
    const fadeOutSt = Math.max(0.2, outputDuration - Number(fadeOutD)).toFixed(3);
    filters.push(`${finalVideoLabel}fade=t=in:st=0:d=${fadeInD},fade=t=out:st=${fadeOutSt}:d=${fadeOutD}[vfade]`);
    finalVideoLabel = "[vfade]";
  }

  const temporaryPath = path.join(
    path.dirname(selection.filePath),
    `.${path.basename(selection.filePath)}.clipforge-${process.pid}-${Date.now()}.tmp.mp4`,
  );

  // Choose GPU hardware encoder when enabled & available, falling back safely to libx264
  const gpuCaps = project.gpuAccel !== false ? await detectHardwareEncoder() : { available: false, codec: "libx264", label: "CPU x264" };
  const chosenCodec = gpuCaps.available ? gpuCaps.codec : "libx264";
  const outputArgs = ["-filter_complex", filters.join(";"), "-map", finalVideoLabel];
  if (mixInputs.length > 0) {
    outputArgs.push("-map", "[aout]", "-c:a", "aac", "-b:a", "192k", "-ar", "44100");
  } else {
    outputArgs.push("-an");
  }
  const outputTail = [
    "-t", outputDuration.toFixed(3), "-movflags", "+faststart",
    "-progress", "pipe:1", "-nostats", temporaryPath,
  ];

  activeExportCanceled = false;
  const encoders = chosenCodec === "libx264"
    ? [{ codec: "libx264", label: gpuCaps.label }]
    : [
      { codec: chosenCodec, label: gpuCaps.label },
      { codec: "libx264", label: "CPU x264 (fallback)" },
    ];
  let exportError = null;
  let encoderLabel = gpuCaps.label;
  let outputValidated = false;
  for (const [index, encoder] of encoders.entries()) {
    if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
    const child = spawn("ffmpeg", [
      ...args,
      ...outputArgs,
      ...buildVideoEncoderArgs(encoder.codec, project.quality || "balanced"),
      ...outputTail,
    ], { windowsHide: true });
    activeExportChild = child;
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 30000) stderr = stderr.slice(-30000);
    });
    child.stdout.on("data", (chunk) => {
      const match = chunk.toString().match(/out_time_ms=(\d+)/);
      if (match && event.sender && !event.sender.isDestroyed()) {
        const pct = Math.min(99, Math.round(Number(match[1]) / (outputDuration * 10000)));
        event.sender.send("media:export-progress", pct);
      }
    });

    try {
      const code = await new Promise((resolve, reject) => {
        child.on("error", reject);
        child.on("close", resolve);
      });
      if (activeExportChild === child) activeExportChild = null;
      if (activeExportCanceled) break;
      if (code !== 0) throw new Error(stderr.trim().slice(-1600) || `FFmpeg terminou com código ${code}.`);
      await validateMp4Output(temporaryPath);
      encoderLabel = encoder.label;
      outputValidated = true;
      break;
    } catch (error) {
      if (activeExportChild === child) activeExportChild = null;
      exportError = error;
      if (activeExportCanceled || index === encoders.length - 1) break;
    }
  }

  if (tempAssPath && fs.existsSync(tempAssPath)) {
    try { fs.unlinkSync(tempAssPath); } catch {}
  }
  if (tempHookAssPath && fs.existsSync(tempHookAssPath)) {
    try { fs.unlinkSync(tempHookAssPath); } catch {}
  }

  if (activeExportCanceled) {
    activeExportCanceled = false;
    if (fs.existsSync(temporaryPath)) {
      try { fs.unlinkSync(temporaryPath); } catch {}
    }
    return { canceled: true, aborted: true };
  }

  if (!outputValidated) {
    if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
    if (!exportError) throw new Error("A exportação não gerou um arquivo MP4 válido.");
    const retryMessage = encoders.length > 1
      ? " mesmo após tentar a codificação por CPU"
      : "";
    throw new Error(`O MP4 não passou na verificação de integridade${retryMessage}: ${exportError.message}`);
  }
  if (fs.existsSync(selection.filePath)) fs.copyFileSync(temporaryPath, selection.filePath);
  else fs.renameSync(temporaryPath, selection.filePath);
  if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);

  // Export sidecar .srt & Social Post Kit (.txt) alongside video when available
  try {
    const outBase = selection.filePath.replace(/\.mp4$/i, "");
    if (project.captions && project.captions.enabled && Array.isArray(project.captions.words) && project.captions.words.length) {
      fs.writeFileSync(`${outBase}.srt`, generateSrtSubtitles(project.captions.words, project.captions.wordsPerLine || 4), "utf8");
    }
    if (project.socialPostKit && typeof project.socialPostKit === "string" && project.socialPostKit.trim()) {
      fs.writeFileSync(`${outBase}-post.txt`, project.socialPostKit, "utf8");
    }
  } catch {}

  // Optionally archive all timeline cuts into the Persistent Reusable Shot Vault!
  let archivedCount = 0;
  if (project.archiveShotsToVault) {
    try {
      const saved = await getVault().saveShots(
        project.clips.map((clip, idx) => ({
          title: clip.title || `${clip.sceneGroup || `Cena ${idx + 1}`} · ${path.parse(clip.path).name}`,
          sourceVideoName: path.basename(clip.path),
          sourcePath: clip.path,
          start: clip.start,
          duration: clip.duration,
          sourceDuration: clip.sourceDuration || clip.start + clip.duration,
          width: clip.width || dims.width,
          height: clip.height || dims.height,
          fps: clip.fps || outFps,
          hasAudio: clip.hasAudio !== false,
          sceneGroup: clip.sceneGroup || `Cena ${idx + 1}`,
          motionLabel: clip.motionLabel || "estático",
          lighting: clip.lighting || "Neutro",
          qualityScore: clip.qualityScore || 80,
          projectOrigin: path.parse(selection.filePath).name,
        })),
        { materialize: Boolean(project.materializeVaultShots), projectOrigin: path.parse(selection.filePath).name },
      );
      archivedCount = saved.length;
    } catch {
      archivedCount = 0;
    }
  }

  return {
    canceled: false,
    filePath: selection.filePath,
    outputDuration: Number(outputDuration.toFixed(2)),
    dimensions: dims,
    archivedCount,
    encoderLabel,
  };
});

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
