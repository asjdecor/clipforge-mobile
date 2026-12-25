/**
 * ClipForge Expert AI — Color Grading, Speed/Zoom, Audio De-Noise & Overlays Engine
 * 100% local FFmpeg filter builders + ASS Hook Banner renderer.
 */

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

const COLOR_PRESETS = {
  none: {
    id: "none",
    label: "Natural",
    brightness: 0,
    contrast: 1.0,
    saturation: 1.0,
    warmth: 0,
    sharpness: 0,
    vignette: 0,
    bw: false,
    tealOrange: false,
    coolTint: false,
  },
  cinema_teal: {
    id: "cinema_teal",
    label: "Cinema Teal & Orange",
    brightness: -0.02,
    contrast: 1.12,
    saturation: 1.08,
    warmth: 0.05,
    sharpness: 0.35,
    vignette: 0.32,
    bw: false,
    tealOrange: true,
    coolTint: false,
  },
  golden_hour: {
    id: "golden_hour",
    label: "Ouro Quente",
    brightness: 0.03,
    contrast: 1.07,
    saturation: 1.18,
    warmth: 0.12,
    sharpness: 0.2,
    vignette: 0.22,
    bw: false,
    tealOrange: false,
    coolTint: false,
  },
  vivid_viral: {
    id: "vivid_viral",
    label: "Vívido Reels",
    brightness: 0.02,
    contrast: 1.16,
    saturation: 1.28,
    warmth: 0.02,
    sharpness: 0.55,
    vignette: 0.12,
    bw: false,
    tealOrange: false,
    coolTint: false,
  },
  noir_bw: {
    id: "noir_bw",
    label: "Noir P&B",
    brightness: -0.02,
    contrast: 1.26,
    saturation: 0.0,
    warmth: 0,
    sharpness: 0.4,
    vignette: 0.45,
    bw: true,
    tealOrange: false,
    coolTint: false,
  },
  cyber_cool: {
    id: "cyber_cool",
    label: "Frio Cyberpunk",
    brightness: -0.02,
    contrast: 1.18,
    saturation: 1.15,
    warmth: -0.11,
    sharpness: 0.45,
    vignette: 0.28,
    bw: false,
    tealOrange: false,
    coolTint: true,
  },
  vintage_35mm: {
    id: "vintage_35mm",
    label: "Filme 35mm",
    brightness: 0.03,
    contrast: 0.94,
    saturation: 0.86,
    warmth: 0.08,
    sharpness: 0.1,
    vignette: 0.36,
    bw: false,
    tealOrange: false,
    coolTint: false,
  },
  drama_moody: {
    id: "drama_moody",
    label: "Drama Moody",
    brightness: -0.05,
    contrast: 1.22,
    saturation: 0.82,
    warmth: -0.03,
    sharpness: 0.3,
    vignette: 0.42,
    bw: false,
    tealOrange: true,
    coolTint: false,
  },
};

function clampSpeed(rawSpeed) {
  const s = Number(rawSpeed);
  if (!Number.isFinite(s) || s <= 0) return 1.0;
  return Number(clamp(s, 0.25, 4.0).toFixed(2));
}

function getEffectiveClipDuration(clip) {
  const rawDur = Math.max(0.2, Number(clip?.duration) || 0.2);
  const speed = clampSpeed(clip?.speed);
  return Number((rawDur / speed).toFixed(3));
}

/**
 * Builds an FFmpeg atempo filter chain supporting any speed in [0.25, 4.0].
 */
function buildAtempoChain(rawSpeed) {
  let speed = clampSpeed(rawSpeed);
  if (Math.abs(speed - 1.0) < 0.01) return "";
  const parts = [];
  while (speed > 2.0) {
    parts.push("atempo=2.0");
    speed /= 2.0;
  }
  while (speed < 0.5) {
    parts.push("atempo=0.5");
    speed /= 0.5;
  }
  parts.push(`atempo=${speed.toFixed(4)}`);
  return parts.join(",");
}

/**
 * Builds FFmpeg color grading filters combining preset + fine user adjustments.
 */
function buildColorGradeFilters(grade) {
  if (!grade || typeof grade !== "object") return "";
  const preset = COLOR_PRESETS[grade.preset] || COLOR_PRESETS.none;
  const isCustom =
    (grade.preset && grade.preset !== "none") ||
    Math.abs(Number(grade.brightness) || 0) >= 0.005 ||
    Math.abs((Number(grade.contrast) || 1) - 1) >= 0.01 ||
    Math.abs((Number(grade.saturation) || 1) - 1) >= 0.01 ||
    Math.abs(Number(grade.warmth) || 0) >= 0.01 ||
    (Number(grade.sharpness) || 0) >= 0.05 ||
    (Number(grade.vignette) || 0) >= 0.05;

  if (!isCustom) return "";

  const brightness = clamp((Number(grade.brightness) || 0) + preset.brightness, -0.35, 0.35);
  const contrast = clamp((Number(grade.contrast) || 1) * preset.contrast, 0.55, 1.65);
  const saturation = preset.bw
    ? 0
    : clamp((Number(grade.saturation) || 1) * preset.saturation, 0, 2.0);
  const warmth = clamp((Number(grade.warmth) || 0) + preset.warmth, -0.3, 0.3);
  const sharpness = clamp((Number(grade.sharpness) || 0) + preset.sharpness, 0, 1.8);
  const vignette = clamp((Number(grade.vignette) || 0) + preset.vignette, 0, 1.0);

  const chain = [];
  if (Math.abs(brightness) >= 0.005 || Math.abs(contrast - 1) >= 0.01 || Math.abs(saturation - 1) >= 0.01) {
    chain.push(`eq=brightness=${brightness.toFixed(3)}:contrast=${contrast.toFixed(3)}:saturation=${saturation.toFixed(3)}`);
  }

  if (preset.tealOrange) {
    const rs = (-0.08 + warmth * 0.3).toFixed(3);
    const bs = (0.10 - warmth * 0.3).toFixed(3);
    const rh = clamp(0.10 + warmth * 0.6, -0.35, 0.35).toFixed(3);
    const bh = clamp(-0.08 - warmth * 0.5, -0.35, 0.35).toFixed(3);
    chain.push(`colorbalance=rs=${rs}:bs=${bs}:rh=${rh}:bh=${bh}`);
  } else if (preset.coolTint) {
    const rm = clamp(-0.08 + warmth, -0.35, 0.35).toFixed(3);
    const bm = clamp(0.14 - warmth, -0.35, 0.35).toFixed(3);
    chain.push(`colorbalance=rm=${rm}:bm=${bm}:gh=0.04`);
  } else if (Math.abs(warmth) >= 0.015) {
    const w = warmth.toFixed(3);
    const nw = (-warmth).toFixed(3);
    chain.push(`colorbalance=rm=${w}:rh=${(warmth * 0.65).toFixed(3)}:bm=${nw}:bs=${(-warmth * 0.5).toFixed(3)}`);
  }

  if (sharpness >= 0.06) {
    const amount = clamp(sharpness * 0.9, 0.05, 1.6).toFixed(2);
    chain.push(`unsharp=5:5:${amount}:5:5:0.0`);
  }

  if (vignette >= 0.06) {
    // FFmpeg vignette angle in radians (~0.25 subtle to ~0.75 dramatic)
    const angle = clamp(0.18 + vignette * 0.62, 0.18, 0.82).toFixed(3);
    chain.push(`vignette=angle=${angle}`);
  }

  return chain.length ? `,${chain.join(",")}` : "";
}

/**
 * Builds an FFmpeg dynamic retention zoom filter (Ken Burns / Punch-In) operating on
 * already-framed dims.width x dims.height video.
 */
function buildDynamicZoomFilter(zoomMode, dims, effectiveDur) {
  const mode = String(zoomMode || "none");
  if (mode === "none" || !dims?.width || !dims?.height) return "";
  const dur = Math.max(0.4, Number(effectiveDur) || 1.0).toFixed(3);
  const w = dims.width;
  const h = dims.height;

  if (mode === "zoom_in") {
    return (
      `,scale=w='trunc(iw*(1+0.12*min(1,t/${dur}))/2)*2':h='trunc(ih*(1+0.12*min(1,t/${dur}))/2)*2':eval=frame:flags=bilinear` +
      `,crop=${w}:${h}:(iw-${w})/2:(ih-${h})/2`
    );
  }
  if (mode === "zoom_out") {
    return (
      `,scale=w='trunc(iw*(1.12-0.12*min(1,t/${dur}))/2)*2':h='trunc(ih*(1.12-0.12*min(1,t/${dur}))/2)*2':eval=frame:flags=bilinear` +
      `,crop=${w}:${h}:(iw-${w})/2:(ih-${h})/2`
    );
  }
  if (mode === "punch_in") {
    // Viral creator punch-in during middle 40% of the clip (1.0x -> 1.13x -> 1.0x)
    return (
      `,scale=w='trunc(iw*(1+0.13*between(t,${(Number(dur) * 0.28).toFixed(3)},${(Number(dur) * 0.72).toFixed(3)}))/2)*2'` +
      `:h='trunc(ih*(1+0.13*between(t,${(Number(dur) * 0.28).toFixed(3)},${(Number(dur) * 0.72).toFixed(3)}))/2)*2':eval=frame:flags=bilinear` +
      `,crop=${w}:${h}:(iw-${w})/2:(ih-${h})/2`
    );
  }
  return "";
}

/**
 * Real spectral noise reduction + vocal clarity filter for FFmpeg audio chains.
 */
function buildDenoiseAudioFilter() {
  return ",highpass=f=82,afftdn=nf=-24:tn=1,acompressor=threshold=-20dB:ratio=2.8:attack=5:release=60";
}

function hexToAssColor(hex, alphaHex = "00") {
  const clean = String(hex || "#FFFFFF").replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return `&H${alphaHex}FFFFFF`;
  const r = clean.slice(0, 2).toUpperCase();
  const g = clean.slice(2, 4).toUpperCase();
  const b = clean.slice(4, 6).toUpperCase();
  return `&H${alphaHex}${b}${g}${r}`;
}

function formatAssTime(sec) {
  const safe = Math.max(0, Number(sec) || 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.min(99, Math.floor((safe - Math.floor(safe)) * 100));
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function escapeAssText(str) {
  return String(str || "")
    .replace(/\\/g, "\\\\")
    .replace(/\{/g, "(")
    .replace(/\}/g, ")")
    .replace(/\r?\n/g, "\\N");
}

/**
 * Generates an ASS overlay script for the Hook Banner / Title Overlay so Portuguese accents,
 * boxes, borders, and smooth fades render crisply on Windows FFmpeg libass.
 */
function generateHookBannerAss(hookOverlay, dims, totalDuration) {
  if (!hookOverlay || !hookOverlay.enabled || !String(hookOverlay.text || "").trim()) {
    return null;
  }
  const width = dims?.width || 1080;
  const height = dims?.height || 1920;
  const isVertical = height > width;
  const baseFont = Math.round((isVertical ? width : height) * 0.052);
  const fontSize = clamp(baseFont, 28, 76);

  const stylePreset = hookOverlay.style || "viral_box";
  const textAss = hexToAssColor(hookOverlay.textColor || "#FFFFFF", "00");
  const bgAss = hexToAssColor(hookOverlay.bgColor || "#0F1117", stylePreset === "clean_bold" ? "FF" : "24");

  let borderStyle = 3; // opaque box
  let outline = Math.max(8, Math.round(fontSize * 0.24));
  let shadow = 0;
  let outlineColor = bgAss;
  let backColor = bgAss;
  let primaryColor = textAss;

  if (stylePreset === "neon_badge") {
    borderStyle = 3;
    outline = Math.max(10, Math.round(fontSize * 0.26));
    outlineColor = hexToAssColor(hookOverlay.bgColor || "#D9FA68", "10");
    backColor = outlineColor;
    primaryColor = hexToAssColor(hookOverlay.textColor || "#0B0D12", "00");
  } else if (stylePreset === "cinema_bar") {
    borderStyle = 3;
    outline = Math.max(12, Math.round(fontSize * 0.3));
    outlineColor = "&H38000000";
    backColor = "&H38000000";
  } else if (stylePreset === "clean_bold") {
    borderStyle = 1;
    outline = Math.max(4, Math.round(fontSize * 0.1));
    shadow = 3;
    outlineColor = "&H00000000";
    backColor = "&H78000000";
  }

  let alignment = 8; // top-center
  let marginV = Math.round(height * (isVertical ? 0.14 : 0.08));
  if (hookOverlay.position === "center") {
    alignment = 5;
    marginV = 20;
  } else if (hookOverlay.position === "bottom") {
    alignment = 2;
    marginV = Math.round(height * (isVertical ? 0.22 : 0.10));
  } else if (hookOverlay.position === "upper_third") {
    alignment = 8;
    marginV = Math.round(height * (isVertical ? 0.24 : 0.16));
  }

  const marginH = Math.round(width * 0.08);
  const startSec = clamp(Number(hookOverlay.start) || 0, 0, Math.max(0, totalDuration - 0.2));
  const rawDur = hookOverlay.fullVideo ? totalDuration : Math.max(0.8, Number(hookOverlay.duration) || 3.5);
  const endSec = clamp(startSec + rawDur, startSec + 0.5, totalDuration);

  const lines = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 1",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Hook,Arial,${fontSize},${primaryColor},&H00FFFFFF,${outlineColor},${backColor},-1,0,0,0,100,100,0.5,0,${borderStyle},${outline},${shadow},${alignment},${marginH},${marginH},${marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    `Dialogue: 5,${formatAssTime(startSec)},${formatAssTime(endSec)},Hook,,0,0,0,,{\\fad(180,220)}${escapeAssText(hookOverlay.text.trim())}`,
    "",
  ];
  return lines.join("\n");
}

/**
 * Computes FFmpeg watermark scale & overlay coordinates.
 */
function buildWatermarkPositionExpr(position, dims) {
  const padX = Math.max(18, Math.round((dims?.width || 1080) * 0.032));
  const padY = Math.max(18, Math.round((dims?.height || 1920) * 0.032));
  switch (position) {
    case "top-left":
      return `${padX}:${padY}`;
    case "bottom-left":
      return `${padX}:H-h-${padY}`;
    case "bottom-right":
      return `W-w-${padX}:H-h-${padY}`;
    case "center":
      return `(W-w)/2:(H-h)/2`;
    case "top-right":
    default:
      return `W-w-${padX}:${padY}`;
  }
}

/**
 * Builds FFmpeg filter graph snippet for a timed B-Roll overlay (fullscreen cutaway or PiP)
 * that plays over the main sequence without interrupting the main audio/voiceover.
 */
function buildBrollFilterStage(broll, inputIndex, inVideoLabel, outVideoLabel, dims, outFps, stageIdx) {
  const start = Math.max(0, Number(broll.start) || 0);
  const dur = Math.max(0.4, Number(broll.duration) || 2.5);
  const end = start + dur;
  const mode = String(broll.mode || "fullscreen");
  const tag = `br_${stageIdx}`;

  let prep;
  let posExpr;
  if (mode === "fullscreen") {
    prep =
      `[${inputIndex}:v:0]trim=duration=${dur.toFixed(3)},setpts=PTS-STARTPTS+${start.toFixed(3)}/TB,` +
      `fps=${outFps},scale=${dims.width}:${dims.height}:force_original_aspect_ratio=increase:flags=lanczos,` +
      `crop=${dims.width}:${dims.height},setsar=1,format=yuva420p,settb=AVTB[${tag}]`;
    posExpr = "0:0";
  } else {
    const pipW = Math.max(160, Math.round((dims.width * 0.36) / 2) * 2);
    const pipH = Math.max(120, Math.round((dims.height * 0.28) / 2) * 2);
    const padX = Math.max(20, Math.round(dims.width * 0.035));
    const padY = Math.max(20, Math.round(dims.height * 0.04));
    prep =
      `[${inputIndex}:v:0]trim=duration=${dur.toFixed(3)},setpts=PTS-STARTPTS+${start.toFixed(3)}/TB,` +
      `fps=${outFps},scale=${pipW}:${pipH}:force_original_aspect_ratio=increase:flags=lanczos,` +
      `crop=${pipW}:${pipH},pad=iw+6:ih+6:3:3:color=white@0.85,setsar=1,format=yuva420p,settb=AVTB[${tag}]`;
    if (mode === "pip_tl") posExpr = `${padX}:${padY}`;
    else if (mode === "pip_bl") posExpr = `${padX}:H-h-${padY}`;
    else if (mode === "pip_br") posExpr = `W-w-${padX}:H-h-${padY}`;
    else posExpr = `W-w-${padX}:${padY}`;
  }

  const ov =
    `${inVideoLabel}[${tag}]overlay=${posExpr}:enable='between(t,${start.toFixed(3)},${end.toFixed(3)})':eof_action=pass,settb=AVTB${outVideoLabel}`;
  return [prep, ov];
}

module.exports = {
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
};
