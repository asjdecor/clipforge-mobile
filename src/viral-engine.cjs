/**
 * ClipForge Viral Clipper, Virality Scoring (0-100), Auto Jump-Cut & Social Metadata Engine
 * 100% local on Windows via FFmpeg audio/visual analysis + Whisper PCM extraction.
 */

const path = require("node:path");
const { run, runBuffer } = require("./ai-engine.cjs");

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Extract 16kHz mono Float32 PCM samples from video or audio file for local Whisper AI transcription.
 * Returns { sampleRate: 16000, duration, samples: Float32Array }
 */
async function extractAudioPcm16k(filePath, start = 0, duration = 60) {
  const dur = Math.max(0.5, Math.min(300, Number(duration) || 60));
  const args = ["-hide_banner", "-loglevel", "error"];
  if (start > 0.02) args.push("-ss", Number(start).toFixed(3));
  args.push(
    "-t", dur.toFixed(3),
    "-i", filePath,
    "-vn",
    "-ac", "1",
    "-ar", "16000",
    "-f", "f32le",
    "pipe:1",
  );
  const buf = await runBuffer("ffmpeg", args, 48 * 1024 * 1024);
  const sampleCount = Math.floor(buf.byteLength / 4);
  const samples = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    samples[i] = buf.readFloatLE(i * 4);
  }
  return {
    sampleRate: 16000,
    duration: Number((sampleCount / 16000).toFixed(3)),
    samples,
  };
}

/**
 * Detect silence intervals using FFmpeg silencedetect
 * Returns [{ start, end, duration }] relative to clip start
 */
async function detectSilences(filePath, start = 0, duration = 600, options = {}) {
  const noiseDb = Number(options.noiseDb ?? -32);
  const minSilence = Number(options.minSilence ?? 0.55);
  const args = ["-hide_banner"];
  if (start > 0.02) args.push("-ss", Number(start).toFixed(3));
  if (duration > 0) args.push("-t", Number(duration).toFixed(3));
  args.push(
    "-i", filePath,
    "-vn",
    "-af", `silencedetect=noise=${noiseDb}dB:d=${minSilence.toFixed(2)}`,
    "-f", "null",
    "-",
  );
  const { stderr } = await run("ffmpeg", args);
  const silences = [];
  let curStart = null;
  for (const line of stderr.split(/\r?\n/)) {
    const sMatch = line.match(/silence_start:\s*([0-9.]+)/);
    if (sMatch) {
      curStart = Number(sMatch[1]);
      continue;
    }
    const eMatch = line.match(/silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/);
    if (eMatch && curStart !== null) {
      silences.push({
        start: Number(curStart.toFixed(3)),
        end: Number(Number(eMatch[1]).toFixed(3)),
        duration: Number(Number(eMatch[2]).toFixed(3)),
      });
      curStart = null;
    }
  }
  if (curStart !== null && duration > curStart) {
    silences.push({
      start: Number(curStart.toFixed(3)),
      end: Number(duration.toFixed(3)),
      duration: Number((duration - curStart).toFixed(3)),
    });
  }
  return silences;
}

/**
 * Extract 10Hz vocal-band (280–3400Hz) RMS energy envelope for fast viral highlight & text alignment
 */
async function extractSpeechEnvelope10Hz(filePath, start = 0, duration = 600) {
  const sampleRate = 8000;
  const fps = 10;
  const samplesPerBin = sampleRate / fps;
  const args = ["-hide_banner", "-loglevel", "error"];
  if (start > 0.02) args.push("-ss", Number(start).toFixed(3));
  if (duration > 0) args.push("-t", Number(duration).toFixed(3));
  args.push(
    "-i", filePath,
    "-vn",
    "-ac", "1",
    "-ar", String(sampleRate),
    "-af", "highpass=f=280,lowpass=f=3400",
    "-f", "s16le",
    "pipe:1",
  );
  let buf;
  try {
    buf = await runBuffer("ffmpeg", args, 48 * 1024 * 1024);
  } catch {
    return { fps, env: new Float32Array(0), duration: 0 };
  }
  const totalSamples = Math.floor(buf.byteLength / 2);
  const numBins = Math.floor(totalSamples / samplesPerBin);
  const env = new Float32Array(numBins);
  let maxVal = 1e-6;
  for (let b = 0; b < numBins; b++) {
    let sumSq = 0;
    const base = b * samplesPerBin;
    for (let k = 0; k < samplesPerBin; k++) {
      const s = buf.readInt16LE((base + k) * 2) / 32768;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / samplesPerBin);
    env[b] = rms;
    if (rms > maxVal) maxVal = rms;
  }
  for (let b = 0; b < numBins; b++) {
    env[b] = env[b] / maxVal;
  }
  return { fps, env, duration: numBins / fps };
}

/**
 * Quick scene cut timestamps via FFmpeg scdet (lightweight 160px pass)
 */
async function detectQuickCutTimestamps(filePath, duration) {
  const args = [
    "-hide_banner",
    "-i", filePath,
    "-t", String(Math.min(1800, duration || 600)),
    "-vf", "fps=4,scale=160:-2,scdet=t=12",
    "-an",
    "-f", "null",
    "-",
  ];
  try {
    const { stderr } = await run("ffmpeg", args);
    const cuts = [];
    for (const line of stderr.split(/\r?\n/)) {
      const m = line.match(/lavfi\.scd\.time:\s*([0-9.]+)/);
      if (m) {
        const t = Number(m[1]);
        if (Number.isFinite(t) && t > 0.3 && t < duration - 0.3) cuts.push(Number(t.toFixed(2)));
      }
    }
    return cuts;
  } catch {
    return [];
  }
}

/**
 * Auto Jump-Cut: removes dead pauses & silences from a clip, returning snappy active speech segments
 */
async function detectAutoJumpCuts(filePath, start = 0, duration = 60, options = {}) {
  const pad = clamp(Number(options.padSec ?? 0.09), 0.03, 0.25);
  const minSeg = clamp(Number(options.minSegSec ?? 0.45), 0.25, 2.0);
  const silences = await detectSilences(filePath, start, duration, {
    noiseDb: options.noiseDb ?? -32,
    minSilence: options.minSilence ?? 0.6,
  });

  if (!silences.length) {
    return {
      segments: [{ start: Number(start.toFixed(2)), duration: Number(duration.toFixed(2)) }],
      removedSeconds: 0,
      silenceCount: 0,
    };
  }

  const segments = [];
  let cursor = 0;
  for (const sil of silences) {
    const segEnd = Math.min(duration, sil.start + pad);
    if (segEnd - cursor >= minSeg) {
      segments.push({
        start: Number((start + cursor).toFixed(2)),
        duration: Number((segEnd - cursor).toFixed(2)),
      });
    }
    cursor = Math.max(cursor, sil.end - pad);
  }
  if (duration - cursor >= minSeg) {
    segments.push({
      start: Number((start + cursor).toFixed(2)),
      duration: Number((duration - cursor).toFixed(2)),
    });
  }

  if (!segments.length) {
    return {
      segments: [{ start: Number(start.toFixed(2)), duration: Number(duration.toFixed(2)) }],
      removedSeconds: 0,
      silenceCount: silences.length,
    };
  }

  const keptTotal = segments.reduce((acc, s) => acc + s.duration, 0);
  return {
    segments,
    removedSeconds: Number(Math.max(0, duration - keptTotal).toFixed(2)),
    silenceCount: silences.length,
  };
}

/**
 * Generate ready-to-post Social Metadata (Title, Hook, Description, Hashtags) for Shorts, Reels & TikTok
 */
function generateSocialMetadata(options = {}) {
  const sourceName = path.parse(options.sourceName || "video").name
    .replace(/[_-]+/g, " ")
    .replace(/\b[0-9a-f]{6,}\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const transcript = String(options.transcript || "").trim();
  const score = Number(options.score) || 82;
  const duration = Number(options.duration) || 30;
  const rank = Number(options.rank) || 1;
  const platform = options.platform || "all";
  const breakdown = options.breakdown || { hook: 20, pacing: 20, emotion: 20, retention: 20 };

  // Extract punchy first clause from transcript as hook if available
  const cleanTranscript = transcript.replace(/\s+/g, " ").trim();
  const sentences = cleanTranscript
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8);

  const firstHook = sentences[0]
    ? sentences[0].slice(0, 72).replace(/[,;:\s]+$/, "")
    : breakdown.emotion >= 20
      ? `Esse momento de ${sourceName || "destaque"} arrepia até o final`
      : `O trecho mais impactante de ${sourceName || "hoje"} (${Math.round(duration)}s)`;

  const title = sentences[0]
    ? `${firstHook}${firstHook.length >= 68 ? "…" : ""}`
    : `${sourceName ? sourceName.charAt(0).toUpperCase() + sourceName.slice(1) : "Clipe Viral"} · Corte #${rank}`;

  const hookLine = breakdown.hook >= 20
    ? `🔥 Gancho imediato nos primeiros 3s: "${firstHook}"`
    : `⚡ Assista até o final — o ápice acontece no segundo ${Math.max(4, Math.round(duration * 0.65))}s!`;

  // Extract keywords from transcript & filename for smart hashtags
  const stopWords = new Set([
    "para", "como", "mais", "isso", "esse", "essa", "voce", "você", "muito", "quando", "onde",
    "porque", "sobre", "tudo", "aqui", "agora", "entao", "então", "media", "generation", "video", "clip",
  ]);
  const kwSource = `${sourceName} ${cleanTranscript.slice(0, 260)}`.toLowerCase();
  const rawTokens = kwSource.match(/[a-zà-ú0-9]{4,}/gi) || [];
  const freq = new Map();
  for (const tok of rawTokens) {
    const clean = tok.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (stopWords.has(clean) || /^\d+$/.test(clean)) continue;
    freq.set(clean, (freq.get(clean) || 0) + 1);
  }
  const topKw = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([w]) => `#${w}`);

  const baseTags = platform === "shorts"
    ? ["#shorts", "#youtubeshorts", "#viral"]
    : platform === "reels"
      ? ["#reels", "#reelsinstagram", "#viral"]
      : platform === "tiktok"
        ? ["#tiktok", "#fyp", "#foryou"]
        : ["#shorts", "#reels", "#tiktok", "#viral"];

  const hashtags = [...new Set([...topKw, ...baseTags])].slice(0, 8);

  const description = [
    hookLine,
    "",
    cleanTranscript
      ? `"${cleanTranscript.slice(0, 180)}${cleanTranscript.length > 180 ? "…" : ""}"`
      : "Corte vertical otimizado com reenquadramento inteligente e ritmo de alta retenção.",
    "",
    "Salve para assistir depois e compartilhe com quem precisa ver isso!",
    "",
    hashtags.join(" "),
  ].join("\n");

  const tips = [];
  if (duration <= 35) tips.push("Duração ideal para loop de alta retenção em Reels e TikTok.");
  else tips.push("Ótimo para YouTube Shorts e Reels narrativos (35–60s).");
  if (score >= 82) tips.push("Priorize publicar este corte primeiro (Alto Potencial Viral).");
  if (breakdown.emotion >= 19) tips.push("Use legenda estilo Hormozi/Karaokê para destacar os picos vocais.");

  return {
    title,
    hook: hookLine,
    description,
    hashtags,
    tips,
    postKitText: `TÍTULO VIRAL:\n${title}\n\nGANCHO (3s):\n${hookLine}\n\nDESCRIÇÃO / LEGENDA:\n${description}\n\nPONTUAÇÃO DE VIRALIDADE: ${score}/100 (Gancho ${breakdown.hook}/25 · Ritmo ${breakdown.pacing}/25 · Emoção ${breakdown.emotion}/25 · Retenção ${breakdown.retention}/25)\n`,
  };
}

/**
 * Viral Clipper AI: transforms any long (or short) video into ranked short-form clips
 * with explainable Virality Score (0-100), pause-aligned boundaries, and ready-to-post metadata!
 */
async function detectViralClips(filePath, duration, options = {}) {
  const totalDur = Math.max(1, Number(duration) || 10);
  const targetDur = clamp(Number(options.targetDuration) || (totalDur <= 25 ? Math.min(totalDur, 15) : 30), 6, 90);
  const maxClips = clamp(Number(options.maxClips) || 6, 1, 10);
  const sourceName = path.basename(filePath);

  const [envRes, silences, cutTimes] = await Promise.all([
    extractSpeechEnvelope10Hz(filePath, 0, Math.min(1800, totalDur)),
    detectSilences(filePath, 0, Math.min(1800, totalDur), { noiseDb: -31, minSilence: 0.38 }).catch(() => []),
    detectQuickCutTimestamps(filePath, totalDur),
  ]);

  const { fps, env } = envRes;
  const hasAudioSignal = env.length >= 10;

  // Build natural boundary points (speech resumes right after silence, or ends right at silence start)
  const startAnchors = [0];
  const endAnchors = [totalDur];
  for (const s of silences) {
    if (s.end > 0.3 && s.end < totalDur - 3) startAnchors.push(Math.max(0, s.end - 0.08));
    if (s.start > 3 && s.start < totalDur - 0.2) endAnchors.push(Math.min(totalDur, s.start + 0.12));
  }
  for (const c of cutTimes) {
    startAnchors.push(c);
    endAnchors.push(c);
  }
  startAnchors.sort((a, b) => a - b);
  endAnchors.sort((a, b) => a - b);

  const snapNear = (val, anchors, maxDelta) => {
    let best = val;
    let bestDiff = maxDelta;
    for (const a of anchors) {
      const diff = Math.abs(a - val);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = a;
      }
    }
    return best;
  };

  // Evaluate candidate windows across the video
  const minClipDur = Math.min(totalDur, Math.max(5, Math.round(targetDur * 0.65)));
  const maxClipDur = Math.min(totalDur, Math.max(minClipDur + 1, Math.round(targetDur * 1.25)));
  const stepSec = Math.max(1.5, Math.min(4.0, targetDur * 0.18));

  const rawCandidates = [];

  if (totalDur <= minClipDur + 2.5) {
    // Video itself is already short-form: score whole video + best sub-highlight
    rawCandidates.push({ start: 0, end: totalDur });
    if (totalDur >= 10) {
      const subLen = Math.max(6, Math.round(totalDur * 0.72));
      rawCandidates.push({ start: 0, end: subLen });
      rawCandidates.push({ start: Number((totalDur - subLen).toFixed(2)), end: totalDur });
    }
  } else {
    for (let st = 0; st <= totalDur - minClipDur; st += stepSec) {
      const snappedStart = snapNear(st, startAnchors, 1.8);
      const idealEnd = Math.min(totalDur, snappedStart + targetDur);
      let snappedEnd = snapNear(idealEnd, endAnchors, 3.0);
      if (snappedEnd - snappedStart < minClipDur) snappedEnd = Math.min(totalDur, snappedStart + targetDur);
      if (snappedEnd - snappedStart > maxClipDur) snappedEnd = Math.min(totalDur, snappedStart + maxClipDur);
      if (snappedEnd - snappedStart >= Math.min(5, totalDur)) {
        rawCandidates.push({
          start: Number(clamp(snappedStart, 0, totalDur - 3).toFixed(2)),
          end: Number(clamp(snappedEnd, 3, totalDur).toFixed(2)),
        });
      }
    }
  }

  // Compute global audio stats for relative normalization
  let globalMean = 0.25;
  if (hasAudioSignal) {
    let s = 0;
    for (let i = 0; i < env.length; i++) s += env[i];
    globalMean = Math.max(0.05, s / env.length);
  }

  const scored = rawCandidates.map((cand) => {
    const dur = Math.max(1, cand.end - cand.start);
    const i0 = Math.floor(cand.start * fps);
    const i1 = Math.min(env.length, Math.ceil(cand.end * fps));
    const hookEndIdx = Math.min(i1, i0 + Math.round(3.0 * fps));

    let hookMean = 0.5;
    let clipMean = 0.5;
    let clipPeak = 0.7;
    let activeBins = 0;
    let energyVar = 0;

    if (hasAudioSignal && i1 > i0 + 4) {
      let hSum = 0;
      const hLen = Math.max(1, hookEndIdx - i0);
      for (let i = i0; i < hookEndIdx; i++) hSum += env[i];
      hookMean = hSum / hLen;

      let cSum = 0;
      let mx = 0;
      const cLen = i1 - i0;
      for (let i = i0; i < i1; i++) {
        const v = env[i];
        cSum += v;
        if (v > mx) mx = v;
        if (v > globalMean * 0.42) activeBins++;
      }
      clipMean = cSum / cLen;
      clipPeak = mx;
      let vSum = 0;
      for (let i = i0; i < i1; i++) vSum += (env[i] - clipMean) ** 2;
      energyVar = Math.sqrt(vSum / cLen);
    }

    const activeRatio = hasAudioSignal && i1 > i0 ? activeBins / (i1 - i0) : 0.78;
    const cutsInside = cutTimes.filter((t) => t > cand.start + 0.5 && t < cand.end - 0.5).length;
    const cutRate = cutsInside / Math.max(1, dur / 10); // cuts per 10s
    const longSilencesInside = silences.filter(
      (s) => s.start >= cand.start + 0.5 && s.end <= cand.end - 0.5 && s.duration >= 1.1,
    ).length;

    // 1. Hook score (0-25): immediate strong voice/visual entry in first 3s
    const hookRatio = clamp(hookMean / Math.max(0.12, globalMean * 1.15), 0, 1.4);
    const hookCutBonus = cutTimes.some((t) => t >= cand.start + 0.8 && t <= cand.start + 3.5) ? 3 : 0;
    const hookScore = Math.round(clamp(10 + hookRatio * 10 + hookCutBonus - (hookMean < 0.08 ? 6 : 0), 6, 25));

    // 2. Pacing score (0-25): visual dynamics + dense speaking + no dead silences
    const pacingScore = Math.round(
      clamp(11 + activeRatio * 9 + Math.min(5, cutRate * 2.5) - longSilencesInside * 3.5, 6, 25),
    );

    // 3. Emotion / Vocal Peak score (0-25): expressive dynamic range + high peak intensity
    const emotionScore = Math.round(
      clamp(9 + clipPeak * 9 + clamp(energyVar * 26, 0, 7), 6, 25),
    );

    // 4. Retention & Clean Boundary score (0-25): natural start/end pauses + ideal short-form length
    const cleanStart = cand.start < 0.25 || startAnchors.some((a) => Math.abs(a - cand.start) <= 0.35);
    const cleanEnd = Math.abs(cand.end - totalDur) < 0.25 || endAnchors.some((a) => Math.abs(a - cand.end) <= 0.35);
    const durFit = 1 - Math.min(1, Math.abs(dur - targetDur) / Math.max(8, targetDur));
    const retentionScore = Math.round(
      clamp(11 + durFit * 6 + (cleanStart ? 4 : 0) + (cleanEnd ? 4 : 0) - longSilencesInside * 2, 7, 25),
    );

    const viralityScore = clamp(hookScore + pacingScore + emotionScore + retentionScore, 35, 99);

    const reasons = [];
    if (hookScore >= 20) reasons.push("Gancho imediato forte nos 3s iniciais");
    if (emotionScore >= 20) reasons.push("Pico vocal/emocional marcante");
    if (pacingScore >= 20) reasons.push("Ritmo acelerado e alta densidade");
    if (cleanStart && cleanEnd) reasons.push("Corte limpo em pausas naturais");
    if (cutsInside >= 1) reasons.push(`${cutsInside} troca(s) dinâmica(s) de câmera`);
    if (!reasons.length) reasons.push("Trecho equilibrado pronto para Reels/Shorts");

    return {
      start: cand.start,
      end: cand.end,
      duration: Number(dur.toFixed(2)),
      thumbTime: Number((cand.start + Math.min(2.5, dur * 0.35)).toFixed(2)),
      viralityScore,
      tier: viralityScore >= 85 ? "ALTO POTENCIAL" : viralityScore >= 72 ? "MUITO BOM" : "BOM CORTE",
      breakdown: {
        hook: hookScore,
        pacing: pacingScore,
        emotion: emotionScore,
        retention: retentionScore,
      },
      reason: reasons.slice(0, 3).join(" · "),
      cutsInside,
    };
  });

  // Sort by virality score descending and pick non-overlapping highlights (allow max 25% overlap)
  scored.sort((a, b) => b.viralityScore - a.viralityScore);
  const selected = [];
  for (const cand of scored) {
    if (selected.length >= maxClips) break;
    const overlaps = selected.some((kept) => {
      const ov = Math.min(kept.end, cand.end) - Math.max(kept.start, cand.start);
      return ov > Math.min(kept.duration, cand.duration) * 0.25;
    });
    if (!overlaps) selected.push(cand);
  }

  // Enrich with rank and Social Metadata
  const clips = selected.map((c, idx) => {
    const meta = generateSocialMetadata({
      sourceName,
      score: c.viralityScore,
      duration: c.duration,
      rank: idx + 1,
      breakdown: c.breakdown,
    });
    return {
      id: `viral_${idx + 1}_${Math.round(c.start * 10)}`,
      rank: idx + 1,
      ...c,
      metadata: meta,
    };
  });

  return {
    sourcePath: filePath,
    sourceName,
    totalDuration: Number(totalDur.toFixed(2)),
    targetDuration: targetDur,
    silencesFound: silences.length,
    cutsFound: cutTimes.length,
    clips,
  };
}

/**
 * Offline Text/Lyrics-to-Audio Word Timestamp Aligner:
 * Aligns any user-provided script or song lyrics cleanly to real active vocal regions!
 */
async function autoSyncTextToAudio(rawText, audioPath, start = 0, duration = 30) {
  const words = String(rawText || "")
    .replace(/\r?\n/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return [];

  const dur = Math.max(1, Number(duration) || 10);
  let activeSpans = [{ start: 0.15, end: Math.max(0.5, dur - 0.15) }];

  if (audioPath) {
    try {
      const { fps, env } = await extractSpeechEnvelope10Hz(audioPath, start, dur);
      if (env.length >= 6) {
        const sorted = Array.from(env).sort((a, b) => a - b);
        const thresh = Math.max(0.14, sorted[Math.floor(sorted.length * 0.35)] * 1.15);
        const spans = [];
        let inSpan = false;
        let spanStart = 0;
        for (let i = 0; i < env.length; i++) {
          if (env[i] >= thresh && !inSpan) {
            inSpan = true;
            spanStart = i / fps;
          } else if (env[i] < thresh * 0.75 && inSpan) {
            const spanEnd = i / fps;
            if (spanEnd - spanStart >= 0.25) spans.push({ start: spanStart, end: spanEnd });
            inSpan = false;
          }
        }
        if (inSpan) {
          const spanEnd = env.length / fps;
          if (spanEnd - spanStart >= 0.25) spans.push({ start: spanStart, end: spanEnd });
        }
        if (spans.length) activeSpans = spans;
      }
    } catch {
      // keep fallback span
    }
  }

  // Distribute words proportionally by syllable/character weight across active vocal spans
  const weights = words.map((w) => Math.max(2, w.replace(/[^a-zà-ú0-9]/gi, "").length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const totalActiveDur = activeSpans.reduce((a, s) => a + (s.end - s.start), 0);

  const timed = [];
  let accumTime = 0;
  const mapActiveOffsetToTimeline = (offsetSec) => {
    let rem = offsetSec;
    for (const sp of activeSpans) {
      const len = sp.end - sp.start;
      if (rem <= len + 1e-6) return sp.start + Math.max(0, rem);
      rem -= len;
    }
    return activeSpans[activeSpans.length - 1].end;
  };

  for (let i = 0; i < words.length; i++) {
    const wDur = (weights[i] / totalWeight) * totalActiveDur;
    const wStart = mapActiveOffsetToTimeline(accumTime);
    accumTime += wDur;
    const wEnd = mapActiveOffsetToTimeline(accumTime);
    timed.push({
      word: words[i],
      start: Number(wStart.toFixed(3)),
      end: Number(Math.max(wStart + 0.08, wEnd).toFixed(3)),
    });
  }
  return timed;
}

module.exports = {
  extractAudioPcm16k,
  detectSilences,
  detectAutoJumpCuts,
  detectViralClips,
  autoSyncTextToAudio,
  generateSocialMetadata,
};
