import { FFmpeg } from "@ffmpeg/ffmpeg";
import { toBlobURL } from "@ffmpeg/util";
import "./styles.css";

const $ = (selector) => document.querySelector(selector);
const state = {
  clips: [],
  music: null,
  musicEnabled: false,
  keepOriginalAudio: true,
  transition: 0.35,
  selectedClipId: null,
  ffmpeg: null,
  previewUrl: null,
  database: null,
  ffmpegLogs: [],
  exportBlob: null,
  deferredInstall: null,
  toastTimer: null,
};
const elements = {
  dropArea: $(".drop-area"),
  videoInput: $("#video-input"),
  musicInput: $("#music-input"),
  list: $("#clip-list"),
  count: $("#clip-count"),
  preview: $("#video-preview"),
  previewEmpty: $("#preview-empty"),
  previewTime: $("#preview-time"),
  trimControls: $("#trim-controls"),
  clipStart: $("#clip-start"),
  clipEnd: $("#clip-end"),
  musicEnabled: $("#music-enabled"),
  musicState: $("#music-state"),
  originalAudio: $("#original-audio"),
  transition: $("#transition"),
  exportButton: $("#export-button"),
  saveExportButton: $("#save-export-button"),
  progressWrap: $("#progress-wrap"),
  progress: $("#export-progress"),
  progressLabel: $("#progress-label"),
  status: $("#status"),
  analysisResult: $("#analysis-result"),
  toast: $("#toast"),
};

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add("visible");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => elements.toast.classList.remove("visible"), 4200);
}

function formatTime(seconds) {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

function selectedClip() {
  return state.clips.find((clip) => clip.id === state.selectedClipId) || null;
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("clipforge-mobile", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("projects");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Não foi possível abrir o armazenamento local."));
  });
}

function saveProject() {
  if (!state.database) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const transaction = state.database.transaction("projects", "readwrite");
    transaction.objectStore("projects").put({
      clips: state.clips.map(({ id, name, file, duration, start, end }) =>
        ({ id, name, file, duration, start, end })),
      music: state.music,
      musicEnabled: state.musicEnabled,
      keepOriginalAudio: state.keepOriginalAudio,
      transition: state.transition,
      selectedClipId: state.selectedClipId,
    }, "current");
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("Não foi possível salvar o projeto local."));
    transaction.onabort = () => reject(transaction.error || new Error("O armazenamento local recusou o projeto."));
  });
}

function loadProject() {
  return new Promise((resolve, reject) => {
    const transaction = state.database.transaction("projects", "readonly");
    const request = transaction.objectStore("projects").get("current");
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("Não foi possível recuperar o projeto local."));
  });
}

function render() {
  elements.list.replaceChildren();
  state.clips.forEach((clip, index) => {
    const row = document.createElement("li");
    row.className = `clip-card${clip.id === state.selectedClipId ? " selected" : ""}`;

    const select = document.createElement("button");
    select.className = "clip-select";
    select.type = "button";
    select.textContent = clip.name;
    select.title = "Selecionar clipe para pré-visualizar";
    select.addEventListener("click", () => {
      state.selectedClipId = clip.id;
      render();
    });

    const clipDuration = document.createElement("span");
    clipDuration.className = "clip-duration";
    clipDuration.textContent = `${Math.max(0, clip.end - clip.start).toFixed(1)} s`;

    const reorder = document.createElement("div");
    reorder.className = "clip-reorder";
    for (const [label, offset] of [["↑", -1], ["↓", 1]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.setAttribute("aria-label", `${offset < 0 ? "Mover" : "Mover"} ${clip.name} ${offset < 0 ? "para cima" : "para baixo"}`);
      button.disabled = index + offset < 0 || index + offset >= state.clips.length;
      button.addEventListener("click", async () => {
        const next = index + offset;
        [state.clips[index], state.clips[next]] = [state.clips[next], state.clips[index]];
        await persistAndRender();
      });
      reorder.append(button);
    }

    const remove = document.createElement("button");
    remove.className = "remove-clip";
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remover ${clip.name}`);
    remove.addEventListener("click", async () => {
      state.clips = state.clips.filter((item) => item.id !== clip.id);
      if (state.selectedClipId === clip.id) state.selectedClipId = state.clips[0]?.id || null;
      await persistAndRender();
    });
    row.append(select, clipDuration, reorder, remove);
    elements.list.append(row);
  });

  elements.count.textContent = `${state.clips.length} ${state.clips.length === 1 ? "clipe" : "clipes"}`;
  const clip = selectedClip();
  elements.preview.hidden = !clip;
  elements.previewEmpty.hidden = Boolean(clip);
  elements.trimControls.hidden = !clip;
  if (clip) {
    if (elements.preview.dataset.clipId !== clip.id) {
      if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
      state.previewUrl = URL.createObjectURL(clip.file);
      elements.preview.src = state.previewUrl;
      elements.preview.dataset.clipId = clip.id;
      elements.preview.load();
    }
    elements.clipStart.value = clip.start.toFixed(1);
    elements.clipStart.max = Math.max(0, clip.end - 0.1).toFixed(1);
    elements.clipEnd.value = clip.end.toFixed(1);
    elements.clipEnd.max = clip.duration.toFixed(1);
    elements.previewTime.textContent = `${formatTime(clip.start)}–${formatTime(clip.end)}`;
  } else {
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.previewUrl = null;
    elements.preview.removeAttribute("src");
    delete elements.preview.dataset.clipId;
    elements.previewTime.textContent = "00:00";
  }

  elements.musicEnabled.disabled = !state.music;
  elements.musicEnabled.checked = state.musicEnabled;
  elements.musicState.textContent = state.musicEnabled ? "Trilha ON" : "Trilha OFF";
  elements.originalAudio.checked = state.keepOriginalAudio;
  elements.transition.value = String(state.transition);
  elements.exportButton.disabled = !state.clips.length;
}

async function persistAndRender() {
  render();
  try {
    await saveProject();
  } catch (error) {
    showToast(`Projeto editado, mas não foi possível salvá-lo no aparelho: ${error.message}`);
  }
}

async function readVideo(file) {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.src = url;
    const duration = await new Promise((resolve, reject) => {
      video.onloadedmetadata = () => resolve(video.duration);
      video.onerror = () => reject(new Error(`O navegador não conseguiu abrir "${file.name}".`));
    });
    const resolvedDuration = Number.isFinite(duration) && duration > 0
      ? duration
      : await probeVideoDuration(file);
    if (!Number.isFinite(resolvedDuration) || resolvedDuration <= 0) {
      throw new Error(`Não foi possível identificar a duração de "${file.name}". Tente exportá-lo como MP4.`);
    }
    return {
      id: crypto.randomUUID(),
      name: file.name,
      file,
      duration: resolvedDuration,
      start: 0,
      end: resolvedDuration,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function probeVideoDuration(file) {
  const ffmpeg = await getFFmpeg();
  const extension = file.name.match(/\.([^.]+)$/)?.[1]?.toLowerCase() || "mp4";
  const inputName = `probe.${extension.replace(/[^a-z0-9]/g, "")}`;
  const logLines = [];
  const listener = ({ message }) => logLines.push(message);
  ffmpeg.on("log", listener);
  try {
    await ffmpeg.writeFile(inputName, new Uint8Array(await file.arrayBuffer()));
    try {
      await ffmpeg.exec(["-hide_banner", "-i", inputName, "-map", "0:v:0", "-f", "null", "-"]);
    } catch {
      // The final output timestamp can still provide a duration for containers without metadata.
    }
    const log = logLines.join("\n");
    const matches = [...log.matchAll(/(?:Duration:|time=)\s*(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
    const match = matches[matches.length - 1];
    if (!match) return NaN;
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  } finally {
    ffmpeg.off("log", listener);
    try {
      await ffmpeg.deleteFile(inputName);
    } catch {
      // No file remains when writing or probing failed.
    }
  }
}

async function addVideoFiles(files) {
  for (const file of files) {
    if (!file.type.startsWith("video/") && !/\.(mp4|mov|m4v|mkv|avi|webm)$/i.test(file.name)) {
      showToast(`"${file.name}" não parece ser um vídeo.`);
      continue;
    }
    elements.status.textContent = `Lendo ${file.name}…`;
    try {
      state.clips.push(await readVideo(file));
    } catch (error) {
      showToast(error.message);
    }
  }
  if (!state.selectedClipId && state.clips.length) state.selectedClipId = state.clips[0].id;
  elements.videoInput.value = "";
  await persistAndRender();
  elements.status.textContent = state.clips.length
    ? "Vídeos disponíveis para edição. O projeto é salvo neste aparelho."
    : "Aguardando vídeos.";
}

async function getFFmpeg() {
  if (state.ffmpeg) return state.ffmpeg;
  const ffmpeg = new FFmpeg();
  ffmpeg.on("log", ({ message }) => {
    state.ffmpegLogs.push(message);
    if (state.ffmpegLogs.length > 120) state.ffmpegLogs.splice(0, state.ffmpegLogs.length - 120);
  });
  ffmpeg.on("progress", ({ progress }) => {
    elements.progress.value = Math.max(0, Math.min(1, progress));
    elements.progressLabel.textContent = `Exportando… ${Math.round(progress * 100)}%`;
  });
  ffmpeg.on("log", ({ message }) => {
    if (message.includes("Loading ffmpeg-core")) elements.status.textContent = "Carregando o motor local de vídeo…";
  });
  elements.status.textContent = "Carregando o motor local de vídeo (pode levar alguns minutos na primeira vez)…";
  const base = `${import.meta.env.BASE_URL}ffmpeg/`;
  const coreURL = await toBlobURL(`${base}ffmpeg-core.js`, "text/javascript");
  await ffmpeg.load({
    coreURL,
    wasmURL: `${base}ffmpeg-core.wasm`,
  });
  state.ffmpeg = ffmpeg;
  return ffmpeg;
}

function ffmpegDuration(clips, dissolve) {
  return clips.reduce((sum, clip) => sum + clip.end - clip.start, 0) -
    dissolve * Math.max(0, clips.length - 1);
}

async function saveExport() {
  if (!state.exportBlob) {
    showToast("Exporte o vídeo antes de salvá-lo.");
    return;
  }

  const fileName = "clipforge-mobile.mp4";
  try {
    if (typeof window.showSaveFilePicker === "function") {
      const handle = await window.showSaveFilePicker({
        suggestedName: fileName,
        types: [{ description: "Vídeo MP4", accept: { "video/mp4": [".mp4"] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(state.exportBlob);
      await writable.close();
      elements.status.textContent = `Vídeo salvo como ${handle.name}.`;
      return;
    }

    const file = new File([state.exportBlob], fileName, { type: "video/mp4" });
    if (typeof navigator.share === "function" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: "Vídeo editado no ClipForge" });
      elements.status.textContent = "Compartilhamento aberto. Escolha onde salvar o vídeo.";
      return;
    }

    const url = URL.createObjectURL(state.exportBlob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.hidden = true;
    document.body.append(link);
    link.click();
    setTimeout(() => {
      link.remove();
      URL.revokeObjectURL(url);
    }, 60_000);
    elements.status.textContent = "Download iniciado. Verifique a pasta Downloads do aparelho.";
  } catch (error) {
    if (error.name === "AbortError") {
      elements.status.textContent = "Salvamento cancelado. O vídeo continua pronto para salvar.";
      return;
    }
    showToast(`Não foi possível salvar o MP4: ${error.message}`);
    elements.status.textContent = "O vídeo continua pronto. Tente salvar ou compartilhar novamente.";
  }
}

async function exportVideo() {
  if (!state.clips.length) return;
  const button = elements.exportButton;
  state.exportBlob = null;
  elements.saveExportButton.hidden = true;
  button.disabled = true;
  elements.progressWrap.hidden = false;
  elements.progress.value = 0;
  elements.progressLabel.textContent = "Preparando exportação…";
  const files = [];
  try {
    const ffmpeg = await getFFmpeg();
    const clips = state.clips;
    let musicIndex = -1;
    for (let index = 0; index < clips.length; index++) {
      const clip = clips[index];
      const ext = clip.name.match(/\.([^.]+)$/)?.[1]?.toLowerCase() || "mp4";
      const name = `clip-${index}.${ext.replace(/[^a-z0-9]/g, "")}`;
      await ffmpeg.writeFile(name, new Uint8Array(await clip.file.arrayBuffer()));
      files.push(name);
    }
    if (state.music && state.musicEnabled) {
      const ext = state.music.name.match(/\.([^.]+)$/)?.[1]?.toLowerCase() || "mp3";
      const name = `music.${ext.replace(/[^a-z0-9]/g, "")}`;
      await ffmpeg.writeFile(name, new Uint8Array(await state.music.arrayBuffer()));
      files.push(name);
      musicIndex = clips.length;
    }

    const logLines = [];
    const inspectListener = ({ message }) => logLines.push(message);
    ffmpeg.on("log", inspectListener);
    const hasOriginalAudio = [];
    if (state.keepOriginalAudio) {
      for (let index = 0; index < clips.length; index++) {
        logLines.length = 0;
        try {
          await ffmpeg.exec(["-hide_banner", "-i", files[index], "-map", "0:a:0", "-t", "0.01", "-f", "null", "-"]);
        } catch {
          // A silent video has no audio stream; inspect the FFmpeg log below.
        }
        hasOriginalAudio[index] = logLines.some((line) => /Stream #0:\d+.*Audio:/i.test(line));
      }
    }
    ffmpeg.off("log", inspectListener);

    const requestedTransition = Number(state.transition) || 0;
    const includeOriginalAudio = state.keepOriginalAudio && hasOriginalAudio.some(Boolean);
    const transition = clips.length > 1
      ? Math.min(requestedTransition, ...clips.map((clip) => Math.max(0, (clip.end - clip.start) / 2)))
      : 0;
    const outputDuration = ffmpegDuration(clips, transition);
    const args = ["-y", "-hide_banner"];
    for (const name of files.slice(0, clips.length)) args.push("-i", name);
    if (musicIndex >= 0) args.push("-stream_loop", "-1", "-i", files[musicIndex]);

    const filters = [];
    clips.forEach((clip, index) => {
      filters.push(
        `[${index}:v:0]trim=start=${clip.start.toFixed(3)}:duration=${(clip.end - clip.start).toFixed(3)},` +
        "setpts=PTS-STARTPTS,scale=1280:720:force_original_aspect_ratio=decrease," +
        "pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30,format=yuv420p[v" + index + "]",
      );
      if (includeOriginalAudio) {
        if (hasOriginalAudio[index]) {
          filters.push(
            `[${index}:a:0]atrim=start=${clip.start.toFixed(3)}:duration=${(clip.end - clip.start).toFixed(3)},` +
            `asetpts=PTS-STARTPTS,aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[a${index}]`,
          );
        } else {
          filters.push(
            `anullsrc=r=44100:cl=stereo,atrim=duration=${(clip.end - clip.start).toFixed(3)}[a${index}]`,
          );
        }
      }
    });

    let lastVideo = "v0";
    let elapsed = clips[0].end - clips[0].start;
    for (let index = 1; index < clips.length; index++) {
      const label = index === clips.length - 1 ? "vout" : `vx${index}`;
      if (transition > 0) {
        filters.push(
          `[${lastVideo}][v${index}]xfade=transition=fade:duration=${transition}:offset=${(elapsed - transition).toFixed(3)}[${label}]`,
        );
      } else {
        filters.push(`[${lastVideo}][v${index}]concat=n=2:v=1:a=0[${label}]`);
      }
      lastVideo = label;
      elapsed += clips[index].end - clips[index].start - transition;
    }
    if (clips.length === 1) filters.push("[v0]null[vout]");

    const hasOriginal = includeOriginalAudio;
    if (hasOriginal) {
      let lastAudio = "a0";
      for (let index = 1; index < clips.length; index++) {
        const label = index === clips.length - 1 ? "aorig" : `ax${index}`;
        if (transition > 0) {
          filters.push(`[${lastAudio}][a${index}]acrossfade=d=${transition}:c1=tri:c2=tri[${label}]`);
        } else {
          filters.push(`[${lastAudio}][a${index}]concat=n=2:v=0:a=1[${label}]`);
        }
        lastAudio = label;
      }
      if (clips.length === 1) filters.push("[a0]anull[aorig]");
    }
    if (musicIndex >= 0) {
      filters.push(`[${musicIndex}:a:0]atrim=duration=${outputDuration.toFixed(3)},asetpts=PTS-STARTPTS,aresample=44100[music]`);
      filters.push(hasOriginal
        ? "[aorig][music]amix=inputs=2:duration=first:weights='0.25 0.75'[aout]"
        : "[music]anull[aout]");
    } else if (hasOriginal) {
      filters.push("[aorig]anull[aout]");
    }

    args.push("-filter_complex", filters.join(";"), "-map", "[vout]");
    if (musicIndex >= 0 || hasOriginal) args.push("-map", "[aout]", "-c:a", "aac", "-b:a", "192k");
    else args.push("-an");
    args.push(
      "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23",
      "-t", outputDuration.toFixed(3), "-movflags", "+faststart", "output.mp4",
    );
    elements.status.textContent = "Renderizando no aparelho. Mantenha a página aberta.";
    const result = await ffmpeg.exec(args);
    if (result !== 0) {
      throw new Error(
        state.ffmpegLogs.slice(-18).join("\n").slice(-1400) ||
        "O renderizador terminou sem informar a causa. Confira os formatos e tente trechos menores.",
      );
    }
    const output = await ffmpeg.readFile("output.mp4");
    state.exportBlob = new Blob([output], { type: "video/mp4" });
    elements.saveExportButton.hidden = false;
    elements.progress.value = 1;
    elements.progressLabel.textContent = "Exportação concluída.";
    elements.status.textContent = "Vídeo pronto. Toque em “Salvar / Compartilhar MP4” para concluir.";
  } catch (error) {
    showToast(`Não foi possível exportar: ${error.message}`);
    elements.status.textContent = "A exportação falhou. Os vídeos continuam salvos no projeto local.";
  } finally {
    button.disabled = !state.clips.length;
    for (const file of files) {
      try {
        await state.ffmpeg?.deleteFile(file);
      } catch {
        // Temporary files may not exist if a previous processing step failed.
      }
    }
    try {
      await state.ffmpeg?.deleteFile("output.mp4");
    } catch {
      // The output is absent when rendering fails before writing it.
    }
  }
}

async function compareCuts() {
  if (state.clips.length < 2) {
    showToast("Adicione ao menos dois clipes para comparar as emendas.");
    return;
  }
  const similarities = [];
  for (let index = 0; index < state.clips.length - 1; index++) {
    const left = state.clips[index];
    const right = state.clips[index + 1];
    const frames = [];
    for (const [clip, time] of [[left, Math.max(0, left.end - 0.2)], [right, right.start + 0.2]]) {
      const video = document.createElement("video");
      video.muted = true;
      video.preload = "auto";
      video.src = URL.createObjectURL(clip.file);
      try {
        await new Promise((resolve, reject) => {
          video.onloadedmetadata = resolve;
          video.onerror = () => reject(new Error(`Não foi possível analisar ${clip.name}.`));
        });
        const seeked = new Promise((resolve) => { video.onseeked = resolve; });
        video.currentTime = Math.min(time, Math.max(0, video.duration - 0.05));
        await seeked;
        const canvas = document.createElement("canvas");
        canvas.width = 48;
        canvas.height = 27;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        frames.push(context.getImageData(0, 0, canvas.width, canvas.height).data);
      } finally {
        URL.revokeObjectURL(video.src);
        video.removeAttribute("src");
        video.load();
      }
    }
    let difference = 0;
    for (let pixel = 0; pixel < frames[0].length; pixel += 4) {
      difference += Math.abs(frames[0][pixel] - frames[1][pixel]);
      difference += Math.abs(frames[0][pixel + 1] - frames[1][pixel + 1]);
      difference += Math.abs(frames[0][pixel + 2] - frames[1][pixel + 2]);
    }
    const maxDifference = (frames[0].length / 4) * 3 * 255;
    similarities.push(Math.round(100 * (1 - difference / maxDifference)));
  }
  elements.analysisResult.textContent =
    `Similaridade visual aproximada nas emendas: ${similarities.map((score, index) => `${index + 1}→${index + 2}: ${score}%`).join(" · ")}. Compara quadros próximos ao corte; não estima fluxo de movimento.`;
}

async function analyzeMusicBeats() {
  if (!state.music) {
    showToast("Escolha uma trilha sonora antes de analisar o ritmo.");
    return;
  }
  try {
    const audioContext = new AudioContext();
    const decoded = await audioContext.decodeAudioData(await state.music.arrayBuffer());
    const channel = decoded.getChannelData(0);
    const windowSize = Math.max(256, Math.floor(decoded.sampleRate * 0.05));
    const energy = [];
    for (let start = 0; start < channel.length; start += windowSize) {
      let sum = 0;
      const end = Math.min(channel.length, start + windowSize);
      for (let index = start; index < end; index++) sum += channel[index] ** 2;
      energy.push(Math.sqrt(sum / (end - start)));
    }
    const flux = energy.map((value, index) => Math.max(0, value - (energy[index - 1] || 0)));
    const mean = flux.reduce((sum, value) => sum + value, 0) / Math.max(1, flux.length);
    const beats = [];
    for (let index = 2; index < flux.length - 1; index++) {
      if (flux[index] > mean * 1.7 && flux[index] > flux[index - 1] && flux[index] >= flux[index + 1]) {
        const beat = index * 0.05;
        if (!beats.length || beat - beats[beats.length - 1] > 0.25) beats.push(beat);
      }
    }
    await audioContext.close();
    if (beats.length < 2) {
      elements.analysisResult.textContent = "Não foram encontrados pulsos claros. Análise de energia aproximada; ajuste os cortes manualmente.";
      return;
    }
    const intervals = beats.slice(1).map((beat, index) => beat - beats[index])
      .filter((interval) => interval >= 0.3 && interval <= 1.2)
      .sort((a, b) => a - b);
    const bpm = intervals.length ? Math.round(60 / intervals[Math.floor(intervals.length / 2)]) : null;
    elements.analysisResult.textContent =
      `${beats.length} pulsos aproximados${bpm ? ` · estimativa de ${bpm} BPM` : ""}. A análise usa energia de áudio e não reconhece a estrutura musical.`;
  } catch (error) {
    showToast(`Não foi possível analisar o áudio no navegador: ${error.message}`);
  }
}

elements.videoInput.addEventListener("change", () => addVideoFiles(Array.from(elements.videoInput.files || [])));
elements.dropArea.addEventListener("dragenter", (event) => {
  event.preventDefault();
  elements.dropArea.classList.add("dragging");
});
elements.dropArea.addEventListener("dragover", (event) => {
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  elements.dropArea.classList.add("dragging");
});
elements.dropArea.addEventListener("dragleave", (event) => {
  if (!elements.dropArea.contains(event.relatedTarget)) elements.dropArea.classList.remove("dragging");
});
elements.dropArea.addEventListener("drop", (event) => {
  event.preventDefault();
  elements.dropArea.classList.remove("dragging");
  addVideoFiles(Array.from(event.dataTransfer?.files || []));
});
elements.musicInput.addEventListener("change", async () => {
  const [file] = elements.musicInput.files || [];
  if (!file) return;
  state.music = file;
  state.musicEnabled = true;
  await persistAndRender();
  elements.status.textContent = `Trilha selecionada: ${file.name}. Você pode desligá-la antes de exportar.`;
});
elements.musicEnabled.addEventListener("change", async () => {
  state.musicEnabled = elements.musicEnabled.checked && Boolean(state.music);
  await persistAndRender();
});
elements.originalAudio.addEventListener("change", async () => {
  state.keepOriginalAudio = elements.originalAudio.checked;
  await persistAndRender();
});
elements.transition.addEventListener("change", async () => {
  state.transition = Number(elements.transition.value) || 0;
  await persistAndRender();
});
elements.clipStart.addEventListener("change", async () => {
  const clip = selectedClip();
  if (!clip) return;
  clip.start = Math.max(0, Math.min(Number(elements.clipStart.value) || 0, clip.end - 0.1));
  elements.preview.currentTime = clip.start;
  await persistAndRender();
});
elements.clipEnd.addEventListener("change", async () => {
  const clip = selectedClip();
  if (!clip) return;
  clip.end = Math.max(clip.start + 0.1, Math.min(Number(elements.clipEnd.value) || clip.duration, clip.duration));
  await persistAndRender();
});
$("#export-button").addEventListener("click", exportVideo);
elements.saveExportButton.addEventListener("click", saveExport);
$("#analyze-motion").addEventListener("click", () => {
  compareCuts().catch((error) => showToast(`Não foi possível comparar as emendas: ${error.message}`));
});
$("#analyze-beats").addEventListener("click", analyzeMusicBeats);
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  state.deferredInstall = event;
  $("#install-button").hidden = false;
});
$("#install-button").addEventListener("click", async () => {
  if (!state.deferredInstall) return;
  await state.deferredInstall.prompt();
  state.deferredInstall = null;
  $("#install-button").hidden = true;
});
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((error) => {
    showToast(`Não foi possível ativar o modo instalável: ${error.message}`);
  });
  navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data?.type === "CACHE_FAILURE") {
      showToast("O espaço do aparelho não permitiu guardar todos os recursos para uso offline.");
    }
  });
}

async function initialize() {
  try {
    state.database = await openDatabase();
    const project = await loadProject();
    if (project) {
      state.clips = project.clips || [];
      state.music = project.music || null;
      state.musicEnabled = Boolean(project.musicEnabled && project.music);
      state.keepOriginalAudio = project.keepOriginalAudio !== false;
      state.transition = Number(project.transition) || 0;
      state.selectedClipId = project.selectedClipId || state.clips[0]?.id || null;
    }
    render();
    elements.status.textContent = "Pronto. O projeto e os arquivos ficam neste aparelho.";
  } catch (error) {
    elements.status.textContent = "O navegador não disponibilizou armazenamento local persistente.";
    showToast(error.message);
    render();
  }
}

initialize();
