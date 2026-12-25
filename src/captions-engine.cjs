/**
 * ClipForge Animated Captions & ASS/SRT Renderer Engine
 * Generates creator-grade word-by-word animated captions (Hormozi, MrBeast, Neon, Cinema, Karaokê)
 * for both live browser preview and FFmpeg libass burn-in across 9:16, 4:5, 1:1, and 16:9 exports.
 */

const CAPTION_PRESETS = {
  hormozi: {
    id: "hormozi",
    name: "Hormozi Impact",
    font: "Arial Black",
    uppercase: true,
    baseColor: "#FFFFFF",
    activeColor: "#FFE600",
    outlineColor: "#000000",
    shadowColor: "#000000",
    outlineWidth: 7,
    shadowDepth: 4,
    bold: true,
    popScale: 114,
    wordsPerLine: 3,
    backPill: false,
  },
  mrbeast: {
    id: "mrbeast",
    name: "MrBeast Pop",
    font: "Impact",
    uppercase: true,
    baseColor: "#FFFFFF",
    activeColor: "#00FF66",
    outlineColor: "#000000",
    shadowColor: "#000000",
    outlineWidth: 8,
    shadowDepth: 5,
    bold: true,
    popScale: 118,
    wordsPerLine: 2,
    backPill: false,
  },
  neon: {
    id: "neon",
    name: "Neon Cyber",
    font: "Segoe UI",
    uppercase: true,
    baseColor: "#E8F9FF",
    activeColor: "#4ADEFF",
    outlineColor: "#08141E",
    shadowColor: "#0088AA",
    outlineWidth: 5,
    shadowDepth: 3,
    bold: true,
    popScale: 110,
    wordsPerLine: 3,
    backPill: false,
  },
  cinema: {
    id: "cinema",
    name: "Cinema Minimal",
    font: "Segoe UI",
    uppercase: false,
    baseColor: "#F2F1EC",
    activeColor: "#D8FF6B",
    outlineColor: "#101216",
    shadowColor: "#000000",
    outlineWidth: 2,
    shadowDepth: 2,
    bold: true,
    popScale: 104,
    wordsPerLine: 5,
    backPill: true,
  },
  karaoke: {
    id: "karaoke",
    name: "Karaokê Ouro",
    font: "Segoe UI",
    uppercase: false,
    baseColor: "#E8E4DA",
    activeColor: "#FFD15C",
    outlineColor: "#140F08",
    shadowColor: "#000000",
    outlineWidth: 5,
    shadowDepth: 3,
    bold: true,
    popScale: 109,
    wordsPerLine: 4,
    backPill: false,
  },
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Convert #RRGGBB hex to ASS &H00BBGGRR& color tag (with optional alpha 00=opaque..FF=transparent)
 */
function hexToAssColor(hex, alphaHex = "00") {
  const clean = String(hex || "#FFFFFF").replace("#", "").trim();
  const full = clean.length === 3
    ? clean.split("").map((c) => c + c).join("")
    : clean.padEnd(6, "F").slice(0, 6);
  const r = full.slice(0, 2).toUpperCase();
  const g = full.slice(2, 4).toUpperCase();
  const b = full.slice(4, 6).toUpperCase();
  return `&H${alphaHex.toUpperCase()}${b}${g}${r}&`;
}

function formatAssTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const whole = Math.floor(rem);
  const cs = Math.min(99, Math.round((rem - whole) * 100));
  return `${h}:${String(m).padStart(2, "0")}:${String(whole).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function formatSrtTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const whole = Math.floor(rem);
  const ms = Math.min(999, Math.round((rem - whole) * 1000));
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(whole).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

function escapeAssText(text) {
  return String(text || "")
    .replace(/\\/g, "\\\\")
    .replace(/\{/g, "\\{")
    .replace(/\}/g, "\\}")
    .replace(/\r?\n/g, " ")
    .trim();
}

/**
 * Normalize raw caption words [{ word, start, end }] cleanly sorted & non-overlapping
 */
function normalizeWords(rawWords) {
  if (!Array.isArray(rawWords)) return [];
  const cleaned = [];
  for (const item of rawWords) {
    if (!item) continue;
    const text = String(item.word ?? item.text ?? "").trim();
    if (!text) continue;
    const start = Math.max(0, Number(item.start) || 0);
    const rawEnd = Number(item.end);
    const end = Number.isFinite(rawEnd) && rawEnd > start + 0.04 ? rawEnd : start + 0.35;
    cleaned.push({ word: text, start: Number(start.toFixed(3)), end: Number(end.toFixed(3)) });
  }
  cleaned.sort((a, b) => a.start - b.start);
  for (let i = 0; i < cleaned.length - 1; i++) {
    if (cleaned[i].end > cleaned[i + 1].start) {
      cleaned[i].end = Math.max(cleaned[i].start + 0.05, Number(cleaned[i + 1].start.toFixed(3)));
    }
  }
  return cleaned;
}

/**
 * Group word timestamps into punchy short-form caption cards (respecting pauses & punctuation)
 */
function buildCaptionGroups(rawWords, maxWordsPerGroup = 3) {
  const words = normalizeWords(rawWords);
  if (!words.length) return [];
  const limit = clamp(Number(maxWordsPerGroup) || 3, 1, 7);
  const groups = [];
  let cur = [];

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = cur.length ? cur[cur.length - 1] : null;
    const gap = prev ? w.start - prev.end : 0;
    const prevEndsSentence = prev && /[.!?…,:;]$/.test(prev.word);
    const curChars = cur.reduce((acc, item) => acc + item.word.length + 1, 0);

    if (cur.length >= limit || (cur.length > 0 && (gap > 0.55 || prevEndsSentence || curChars + w.word.length > 26))) {
      groups.push({
        start: cur[0].start,
        end: cur[cur.length - 1].end,
        words: cur,
        text: cur.map((x) => x.word).join(" "),
      });
      cur = [];
    }
    cur.push(w);
  }
  if (cur.length) {
    groups.push({
      start: cur[0].start,
      end: cur[cur.length - 1].end,
      words: cur,
      text: cur.map((x) => x.word).join(" "),
    });
  }
  return groups;
}

/**
 * Generate full ASS subtitle document with word-by-word animated highlight + pop effect
 */
function generateAssSubtitles(rawWords, options = {}) {
  const preset = CAPTION_PRESETS[options.preset] || CAPTION_PRESETS.hormozi;
  const width = Number(options.width) || 1080;
  const height = Number(options.height) || 1920;
  const isVertical = height > width * 1.1;
  const wordsPerLine = Number(options.wordsPerLine) || preset.wordsPerLine || 3;
  const uppercase = options.uppercase !== undefined ? Boolean(options.uppercase) : preset.uppercase;
  const position = options.position || "reels_safe"; // top | middle | reels_safe | bottom
  const sizeScale = options.fontSize === "small" ? 0.82 : options.fontSize === "large" ? 1.2 : 1.0;

  // Responsive font size matched to output canvas height
  const baseFontPx = isVertical ? Math.round(height * 0.046) : Math.round(height * 0.068);
  const fontSize = Math.max(26, Math.round(baseFontPx * sizeScale));
  const outline = Math.max(2, Math.round(preset.outlineWidth * (fontSize / 72)));
  const shadow = Math.max(1, Math.round(preset.shadowDepth * (fontSize / 72)));

  // Alignment & vertical margin (ASS numpad: 8=top-center, 5=mid-center, 2=bottom-center)
  let alignment = 2;
  let marginV = Math.round(height * (isVertical ? 0.23 : 0.10)); // reels_safe avoids TikTok/Reels bottom UI
  if (position === "top") {
    alignment = 8;
    marginV = Math.round(height * (isVertical ? 0.14 : 0.08));
  } else if (position === "middle") {
    alignment = 5;
    marginV = 0;
  } else if (position === "bottom") {
    alignment = 2;
    marginV = Math.round(height * (isVertical ? 0.10 : 0.07));
  }
  const marginLR = Math.round(width * 0.07);

  const activeHex = options.accentColor || preset.activeColor;
  const primaryAss = hexToAssColor(preset.baseColor, "00");
  const activeAss = hexToAssColor(activeHex, "00");
  const outlineAss = hexToAssColor(preset.outlineColor, "00");
  const backAss = preset.backPill ? hexToAssColor("#0A0C10", "55") : hexToAssColor(preset.shadowColor, "40");
  const borderStyle = preset.backPill ? 3 : 1;

  const groups = buildCaptionGroups(rawWords, wordsPerLine);
  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: ViralCap,${preset.font},${fontSize},${primaryAss},${activeAss},${outlineAss},${backAss},${preset.bold ? -1 : 0},0,0,0,100,100,0,0,${borderStyle},${outline},${shadow},${alignment},${marginLR},${marginLR},${marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events = [];
  const pop = preset.popScale || 110;

  for (const group of groups) {
    for (let wi = 0; wi < group.words.length; wi++) {
      const activeWord = group.words[wi];
      const nextWord = group.words[wi + 1];
      const evStart = activeWord.start;
      const evEnd = nextWord
        ? Math.max(activeWord.start + 0.06, nextWord.start)
        : Math.max(activeWord.end, activeWord.start + 0.14);

      const lineParts = group.words.map((w, idx) => {
        const txt = escapeAssText(uppercase ? w.word.toUpperCase() : w.word);
        if (idx === wi) {
          return `{\\c${activeAss}\\fscx${pop}\\fscy${pop}\\t(0,110,\\fscx100\\fscy100)}${txt}{\\r}`;
        }
        return txt;
      });

      // Subtle card pop-in on the very first word of each group
      const prefix = wi === 0 ? `{\\fscx92\\fscy92\\t(0,80,\\fscx100\\fscy100)}` : "";
      events.push(
        `Dialogue: 0,${formatAssTime(evStart)},${formatAssTime(evEnd)},ViralCap,,0,0,0,,${prefix}${lineParts.join(" ")}`,
      );
    }
  }

  return `${header.join("\n")}\n${events.join("\n")}\n`;
}

function generateSrtSubtitles(rawWords, wordsPerLine = 4) {
  const groups = buildCaptionGroups(rawWords, wordsPerLine);
  return groups
    .map((g, idx) => `${idx + 1}\n${formatSrtTime(g.start)} --> ${formatSrtTime(g.end)}\n${g.text}\n`)
    .join("\n");
}

/**
 * Safely escape a local file path for FFmpeg's libass `ass=filename='...'` filter on Windows
 */
function escapeAssFilterPath(filePath) {
  return String(filePath || "")
    .replace(/\\/g, "/")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'");
}

module.exports = {
  CAPTION_PRESETS,
  normalizeWords,
  buildCaptionGroups,
  generateAssSubtitles,
  generateSrtSubtitles,
  escapeAssFilterPath,
};
