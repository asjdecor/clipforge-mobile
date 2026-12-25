const { spawn } = require("node:child_process");
const path = require("node:path");

const FRAME_W = 160;
const FRAME_H = 90;
const FRAME_BYTES = FRAME_W * FRAME_H * 3;

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
      if (stdout.length > 200000) stdout = stdout.slice(-200000);
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 200000) stderr = stderr.slice(-200000);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(stderr.trim().slice(-1500) || `${command} terminou com codigo ${code}`));
    });
  });
}

function runBuffer(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true });
    const chunks = [];
    let stderr = "";
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 40000) stderr = stderr.slice(-40000);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new Error(stderr.trim().slice(-1200) || `${command} terminou com codigo ${code}`));
    });
  });
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  let h = 0;
  if (delta > 1e-5) {
    if (max === rn) h = ((gn - bn) / delta) % 6;
    else if (max === gn) h = (bn - rn) / delta + 2;
    else h = (rn - gn) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max > 1e-5 ? delta / max : 0;
  return [h, s, max];
}

function frameLuminance(frame, x, y) {
  const offset = (y * FRAME_W + x) * 3;
  return (77 * frame[offset] + 150 * frame[offset + 1] + 29 * frame[offset + 2]) >> 8;
}

/**
 * Computes rich computer-vision descriptors from a single 160x90 RGB24 frame:
 * - HSV color histogram (48 HS bins + 8 V bins = 56 dims) -> scene & lighting identity
 * - Spatial 4x3 YCbCr grid (36 dims) -> camera framing & composition
 * - Edge orientation histogram (8 dims) + sharpness/blur score (Laplacian variance)
 * - Photometric statistics (luma, contrast, RGB means, warmth, saturation, black-frame flag)
 */
function extractFrameFeatures(frame) {
  const hsBins = new Float32Array(48); // 12 hue x 4 sat
  const vBins = new Float32Array(8);
  const gridCols = 4;
  const gridRows = 3;
  const grid = new Float32Array(gridCols * gridRows * 3);
  const gridCounts = new Float32Array(gridCols * gridRows);

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumY = 0;
  let sumY2 = 0;
  let sumSat = 0;
  let darkPixels = 0;
  let count = 0;

  // Sample every 2nd pixel for high speed (80x45 = 3600 pixels)
  for (let y = 0; y < FRAME_H; y += 2) {
    const gr = Math.min(gridRows - 1, Math.floor((y * gridRows) / FRAME_H));
    for (let x = 0; x < FRAME_W; x += 2) {
      const idx = (y * FRAME_W + x) * 3;
      const r = frame[idx];
      const g = frame[idx + 1];
      const b = frame[idx + 2];

      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

      sumR += r;
      sumG += g;
      sumB += b;
      sumY += luma;
      sumY2 += luma * luma;
      if (luma < 16) darkPixels++;
      count++;

      const [h, s, v] = rgbToHsv(r, g, b);
      sumSat += s;
      const hBin = Math.min(11, Math.floor(h / 30));
      const sBin = Math.min(3, Math.floor(s * 4));
      const vBin = Math.min(7, Math.floor(v * 8));
      hsBins[hBin * 4 + sBin] += 1;
      vBins[vBin] += 1;

      const gc = Math.min(gridCols - 1, Math.floor((x * gridCols) / FRAME_W));
      const cell = gr * gridCols + gc;
      grid[cell * 3] += luma;
      grid[cell * 3 + 1] += cb;
      grid[cell * 3 + 2] += cr;
      gridCounts[cell] += 1;
    }
  }

  for (let i = 0; i < hsBins.length; i++) hsBins[i] /= count;
  for (let i = 0; i < vBins.length; i++) vBins[i] /= count;
  for (let c = 0; c < gridCounts.length; c++) {
    const n = gridCounts[c] || 1;
    grid[c * 3] = grid[c * 3] / n / 255;
    grid[c * 3 + 1] = grid[c * 3 + 1] / n / 255;
    grid[c * 3 + 2] = grid[c * 3 + 2] / n / 255;
  }

  // Sobel edge orientation histogram (8 bins) + Laplacian sharpness
  const edgeHist = new Float32Array(8);
  let edgeTotal = 0;
  let lapSum = 0;
  let lapSum2 = 0;
  let lapCount = 0;

  for (let y = 2; y < FRAME_H - 2; y += 2) {
    for (let x = 2; x < FRAME_W - 2; x += 2) {
      const c = frameLuminance(frame, x, y);
      const l = frameLuminance(frame, x - 1, y);
      const r = frameLuminance(frame, x + 1, y);
      const u = frameLuminance(frame, x, y - 1);
      const d = frameLuminance(frame, x, y + 1);

      const gx = r - l;
      const gy = d - u;
      const mag = Math.hypot(gx, gy);
      if (mag > 12) {
        let angle = Math.atan2(gy, gx);
        if (angle < 0) angle += Math.PI;
        const bin = Math.min(7, Math.floor((angle / Math.PI) * 8));
        edgeHist[bin] += mag;
        edgeTotal += mag;
      }

      const lap = l + r + u + d - 4 * c;
      lapSum += lap;
      lapSum2 += lap * lap;
      lapCount++;
    }
  }

  if (edgeTotal > 0) {
    for (let i = 0; i < edgeHist.length; i++) edgeHist[i] /= edgeTotal;
  }

  const lapMean = lapCount ? lapSum / lapCount : 0;
  const lapVar = lapCount ? Math.max(0, lapSum2 / lapCount - lapMean * lapMean) : 0;
  const sharpness = clamp(Math.sqrt(lapVar) / 38, 0, 1);

  const meanY = sumY / count;
  const stdY = Math.sqrt(Math.max(0, sumY2 / count - meanY * meanY));
  const meanR = sumR / count;
  const meanG = sumG / count;
  const meanB = sumB / count;
  const meanSat = sumSat / count;
  const darkRatio = darkPixels / count;
  const isBlank = darkRatio > 0.92 || stdY < 6.5;

  return {
    hsBins,
    vBins,
    grid,
    edgeHist,
    sharpness,
    edgeDensity: clamp(edgeTotal / (lapCount * 85 || 1), 0, 1),
    isBlank,
    stats: {
      luma: meanY / 255,
      contrast: stdY / 128,
      r: meanR / 255,
      g: meanG / 255,
      b: meanB / 255,
      saturation: meanSat,
      warmth: (meanR - meanB) / 255,
    },
  };
}

function bhattacharyyaSimilarity(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += Math.sqrt(Math.max(0, a[i] * b[i]));
  }
  return clamp(sum, 0, 1);
}

function spatialSimilarity(gridA, gridB) {
  let diff = 0;
  for (let i = 0; i < gridA.length; i++) {
    diff += Math.abs(gridA[i] - gridB[i]);
  }
  const meanDiff = diff / gridA.length;
  return clamp(1 - meanDiff * 3.1, 0, 1);
}

function cosineSimilarity(a, b) {
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA < 1e-8 || magB < 1e-8) return 0.5;
  return clamp(dot / (Math.sqrt(magA) * Math.sqrt(magB)), 0, 1);
}

function compareFrameFeatures(a, b) {
  const colorHS = bhattacharyyaSimilarity(a.hsBins, b.hsBins);
  const colorV = bhattacharyyaSimilarity(a.vBins, b.vBins);
  const colorSim = 0.72 * colorHS + 0.28 * colorV;
  const spatialSim = spatialSimilarity(a.grid, b.grid);
  const edgeSim = cosineSimilarity(a.edgeHist, b.edgeHist);
  const lumaDiff = Math.abs(a.stats.luma - b.stats.luma);
  const warmthDiff = Math.abs(a.stats.warmth - b.stats.warmth);
  const overall = clamp(0.45 * colorSim + 0.38 * spatialSim + 0.17 * edgeSim, 0, 1);
  return {
    colorSim,
    spatialSim,
    edgeSim,
    lumaDiff,
    warmthDiff,
    overall,
  };
}

function averageFeatures(featureList) {
  if (!featureList.length) return null;
  const n = featureList.length;
  const hsBins = new Float32Array(48);
  const vBins = new Float32Array(8);
  const grid = new Float32Array(36);
  const edgeHist = new Float32Array(8);
  let sharpness = 0;
  let edgeDensity = 0;
  const stats = { luma: 0, contrast: 0, r: 0, g: 0, b: 0, saturation: 0, warmth: 0 };

  for (const f of featureList) {
    for (let i = 0; i < hsBins.length; i++) hsBins[i] += f.hsBins[i] / n;
    for (let i = 0; i < vBins.length; i++) vBins[i] += f.vBins[i] / n;
    for (let i = 0; i < grid.length; i++) grid[i] += f.grid[i] / n;
    for (let i = 0; i < edgeHist.length; i++) edgeHist[i] += f.edgeHist[i] / n;
    sharpness += f.sharpness / n;
    edgeDensity += f.edgeDensity / n;
    stats.luma += f.stats.luma / n;
    stats.contrast += f.stats.contrast / n;
    stats.r += f.stats.r / n;
    stats.g += f.stats.g / n;
    stats.b += f.stats.b / n;
    stats.saturation += f.stats.saturation / n;
    stats.warmth += f.stats.warmth / n;
  }
  return { hsBins, vBins, grid, edgeHist, sharpness, edgeDensity, isBlank: false, stats };
}

/**
 * Estimates optical flow (camera/subject velocity, coherence, and shake) across consecutive frames.
 */
function estimateMotionDetailed(frames) {
  if (!frames || frames.length < 2) {
    return { x: 0, y: 0, magnitude: 0, coherence: 0, shake: 0, matches: 0, zoom: 0 };
  }

  let totalX = 0;
  let totalY = 0;
  let totalWeight = 0;
  let totalZoom = 0;
  let matches = 0;
  const perFrameVecs = [];

  const blockSize = 12;
  const searchRadius = 8;
  const sampleStep = 2;
  const blockStep = 14;
  const centerX = FRAME_W / 2;
  const centerY = FRAME_H / 2;

  for (let frameIndex = 1; frameIndex < frames.length; frameIndex++) {
    const previous = frames[frameIndex - 1];
    const current = frames[frameIndex];
    let fx = 0;
    let fy = 0;
    let fw = 0;

    for (let y = searchRadius; y <= FRAME_H - searchRadius - blockSize; y += blockStep) {
      for (let x = searchRadius; x <= FRAME_W - searchRadius - blockSize; x += blockStep) {
        const samples = [];
        let mean = 0;
        for (let row = 0; row < blockSize; row += sampleStep) {
          for (let col = 0; col < blockSize; col += sampleStep) {
            const val = frameLuminance(previous, x + col, y + row);
            samples.push([col, row, val]);
            mean += val;
          }
        }
        mean /= samples.length;
        let variance = 0;
        for (const s of samples) variance += (s[2] - mean) ** 2;
        variance /= samples.length;
        if (variance < 12) continue;

        let bestError = Infinity;
        let bestX = 0;
        let bestY = 0;
        for (let oy = -searchRadius; oy <= searchRadius; oy += 2) {
          for (let ox = -searchRadius; ox <= searchRadius; ox += 2) {
            let err = 0;
            for (const [col, row, val] of samples) {
              err += Math.abs(val - frameLuminance(current, x + col + ox, y + row + oy));
            }
            err = err / samples.length + 0.3 * (ox * ox + oy * oy);
            if (err < bestError) {
              bestError = err;
              bestX = ox;
              bestY = oy;
            }
          }
        }
        // Refine around best coarse offset (-1..+1)
        const baseX = bestX;
        const baseY = bestY;
        for (let oy = Math.max(-searchRadius, baseY - 1); oy <= Math.min(searchRadius, baseY + 1); oy++) {
          for (let ox = Math.max(-searchRadius, baseX - 1); ox <= Math.min(searchRadius, baseX + 1); ox++) {
            let err = 0;
            for (const [col, row, val] of samples) {
              err += Math.abs(val - frameLuminance(current, x + col + ox, y + row + oy));
            }
            err = err / samples.length + 0.3 * (ox * ox + oy * oy);
            if (err < bestError) {
              bestError = err;
              bestX = ox;
              bestY = oy;
            }
          }
        }

        if (bestError >= 42) continue;
        const weight = Math.sqrt(variance);
        fx += bestX * weight;
        fy += bestY * weight;
        fw += weight;

        // Radial zoom component
        const rx = x + blockSize / 2 - centerX;
        const ry = y + blockSize / 2 - centerY;
        const rLen = Math.hypot(rx, ry);
        if (rLen > 12) {
          totalZoom += ((bestX * rx + bestY * ry) / rLen) * weight;
        }
        matches++;
      }
    }

    if (fw > 0) {
      const mx = fx / fw;
      const my = fy / fw;
      perFrameVecs.push({ x: mx, y: my, mag: Math.hypot(mx, my) });
      totalX += fx;
      totalY += fy;
      totalWeight += fw;
    }
  }

  if (!totalWeight || matches < 2) {
    return { x: 0, y: 0, magnitude: 0, coherence: 0, shake: 0, matches, zoom: 0 };
  }

  const x = totalX / totalWeight;
  const y = totalY / totalWeight;
  const magnitude = Math.hypot(x, y);
  const zoom = totalZoom / totalWeight;

  // Measure direction coherence and shake (frame-to-frame direction jitter)
  let jitter = 0;
  for (let i = 1; i < perFrameVecs.length; i++) {
    jitter += Math.hypot(perFrameVecs[i].x - perFrameVecs[i - 1].x, perFrameVecs[i].y - perFrameVecs[i - 1].y);
  }
  const avgJitter = perFrameVecs.length > 1 ? jitter / (perFrameVecs.length - 1) : 0;
  const shake = clamp(avgJitter / 4.5, 0, 1);
  const coherence = clamp(1 - avgJitter / Math.max(1.5, magnitude * 2 + 1), 0, 1);

  return { x, y, magnitude, coherence, shake, matches, zoom };
}

function motionDirectionLabel(motion) {
  if (!motion || motion.magnitude < 0.7) {
    if (motion && Math.abs(motion.zoom) > 0.7) {
      return motion.zoom > 0 ? "zoom in" : "zoom out";
    }
    return "estático";
  }
  const directions = [
    "pan direita",
    "diagonal baixo-dir",
    "tilt baixo",
    "diagonal baixo-esq",
    "pan esquerda",
    "diagonal cima-esq",
    "tilt cima",
    "diagonal cima-dir",
  ];
  const angle = (Math.atan2(motion.y, motion.x) + 2 * Math.PI) % (2 * Math.PI);
  return directions[Math.round(angle / (Math.PI / 4)) % directions.length];
}

function lightingLabel(stats) {
  if (!stats) return "Neutro";
  const tone = stats.warmth > 0.08 ? "Quente" : stats.warmth < -0.06 ? "Frio" : "Neutro";
  const bright = stats.luma > 0.62 ? "Claro" : stats.luma < 0.32 ? "Escuro" : "Equilibrado";
  return `${bright} · ${tone}`;
}

async function sampleWindowFrames(filePath, startTime, duration, fps = 6, maxFrames = 8) {
  const safeStart = Math.max(0, Number(startTime) || 0);
  const safeDur = Math.max(0.25, Number(duration) || 0.8);
  const raw = await runBuffer("ffmpeg", [
    "-hide_banner", "-loglevel", "error",
    "-ss", safeStart.toFixed(3),
    "-i", filePath,
    "-t", safeDur.toFixed(3),
    "-vf", `fps=${fps},scale=${FRAME_W}:${FRAME_H}:flags=area,format=rgb24`,
    "-an", "-frames:v", String(maxFrames),
    "-f", "rawvideo", "pipe:1",
  ]);
  const frames = [];
  for (let offset = 0; offset + FRAME_BYTES <= raw.length; offset += FRAME_BYTES) {
    frames.push(raw.subarray(offset, offset + FRAME_BYTES));
  }
  return frames;
}

async function sampleSingleFrame(filePath, timestamp) {
  const safeTime = Math.max(0, Number(timestamp) || 0);
  const raw = await runBuffer("ffmpeg", [
    "-hide_banner", "-loglevel", "error",
    "-ss", safeTime.toFixed(3),
    "-i", filePath,
    "-vf", `scale=${FRAME_W}:${FRAME_H}:flags=area,format=rgb24`,
    "-an", "-frames:v", "1",
    "-f", "rawvideo", "pipe:1",
  ]);
  if (raw.length < FRAME_BYTES) return null;
  return raw.subarray(0, FRAME_BYTES);
}

/**
 * Multi-stage AI Scene & Camera Cut Detector:
 * 1. Runs FFmpeg `scdet` (quantitative scene score) to find all candidate visual transitions.
 * 2. Extracts pre-cut & post-cut frames and compares HSV color histogram, spatial layout,
 *    and edge structure to classify each cut as:
 *    - `different_scene`: major color + layout shift (different scene/location/lighting)
 *    - `camera_cut`: same environment/palette, different camera angle/framing
 *    - rejects false positives from fast motion blur or exposure flicker.
 * 3. Segments the video into clean shots and clusters them into Scene Groups ("Cena A", "Cena B"...).
 */
async function detectSmartScenes(filePath, sourceDuration, options = {}) {
  const sensitivity = Number(options.sensitivity) || 10; // FFmpeg scdet threshold (lower = more sensitive, 8-14 sweet spot)
  const minShotDuration = Number(options.minShotDuration) || 0.85;

  const { stderr } = await run("ffmpeg", [
    "-hide_banner",
    "-i", filePath,
    "-vf", `scale=320:-2,scdet=t=${clamp(sensitivity, 5, 25)}:s=1`,
    "-an", "-f", "null", process.platform === "win32" ? "NUL" : "/dev/null",
  ]);

  const rawCandidates = [];
  const regex = /lavfi\.scd\.score:\s*([0-9.]+),\s*lavfi\.scd\.time:\s*([0-9.]+)/g;
  let match;
  while ((match = regex.exec(stderr)) !== null) {
    const score = Number(match[1]);
    const time = Number(match[2]);
    if (Number.isFinite(time) && time > 0.35 && time < sourceDuration - 0.35) {
      rawCandidates.push({ time, scdScore: score });
    }
  }

  // Merge candidates closer than 0.45s (keep the strongest score)
  const merged = [];
  for (const cand of rawCandidates) {
    const last = merged[merged.length - 1];
    if (last && cand.time - last.time < 0.45) {
      if (cand.scdScore > last.scdScore) merged[merged.length - 1] = cand;
    } else {
      merged.push(cand);
    }
  }

  // Cap verification workload for ultra-long videos while keeping highest-confidence cuts
  const toVerify = merged.length > 60
    ? [...merged].sort((a, b) => b.scdScore - a.scdScore).slice(0, 60).sort((a, b) => a.time - b.time)
    : merged;

  const verifiedCuts = [];
  for (const cand of toVerify) {
    const beforeT = Math.max(0.05, cand.time - 0.18);
    const afterT = Math.min(sourceDuration - 0.05, cand.time + 0.18);
    try {
      const [beforeFrame, afterFrame] = await Promise.all([
        sampleSingleFrame(filePath, beforeT),
        sampleSingleFrame(filePath, afterT),
      ]);
      if (!beforeFrame || !afterFrame) continue;
      const beforeFeat = extractFrameFeatures(beforeFrame);
      const afterFeat = extractFrameFeatures(afterFrame);
      const cmp = compareFrameFeatures(beforeFeat, afterFeat);

      // Classify cut type using multi-feature AI rules
      let type = "motion_peak";
      let confidence = clamp(cand.scdScore / 45, 0.2, 1);

      if (beforeFeat.isBlank || afterFeat.isBlank) {
        type = "different_scene";
        confidence = Math.max(confidence, 0.88);
      } else if (cmp.colorSim < 0.62 && cmp.spatialSim < 0.68) {
        type = "different_scene";
        confidence = clamp(1 - cmp.overall + cand.scdScore / 100, 0.65, 0.99);
      } else if (cmp.colorSim >= 0.56 && (cmp.spatialSim < 0.74 || cmp.edgeSim < 0.78 || cand.scdScore >= 18)) {
        type = "camera_cut";
        confidence = clamp((1 - cmp.spatialSim) * 0.7 + (cand.scdScore / 50) * 0.4, 0.55, 0.97);
      } else if (cand.scdScore >= 26 && cmp.overall < 0.78) {
        type = cmp.colorSim < 0.68 ? "different_scene" : "camera_cut";
        confidence = clamp(cand.scdScore / 42, 0.6, 0.95);
      }

      if (type !== "motion_peak") {
        verifiedCuts.push({
          time: Number(cand.time.toFixed(2)),
          type,
          label: type === "different_scene" ? "Mudança de cena" : "Corte de câmera",
          scdScore: Number(cand.scdScore.toFixed(1)),
          colorSim: Math.round(cmp.colorSim * 100),
          spatialSim: Math.round(cmp.spatialSim * 100),
          confidence: Math.round(confidence * 100),
        });
      }
    } catch {
      // Skip unreadable frame
    }
  }

  // Enforce minimum shot duration
  const cleanCuts = [];
  let prevTime = 0;
  for (const cut of verifiedCuts) {
    if (cut.time - prevTime >= minShotDuration && sourceDuration - cut.time >= minShotDuration * 0.75) {
      cleanCuts.push(cut);
      prevTime = cut.time;
    }
  }

  // Build shots from clean cuts
  const boundaries = [0, ...cleanCuts.map((c) => c.time), sourceDuration];
  const shots = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = Number(boundaries[i].toFixed(2));
    const end = Number(boundaries[i + 1].toFixed(2));
    const duration = Number((end - start).toFixed(2));
    if (duration < 0.4) continue;

    // Sample midpoint + motion window for each shot
    const mid = start + duration * 0.5;
    const motionStart = Math.max(start, mid - Math.min(0.45, duration * 0.35));
    const motionDur = Math.min(0.85, Math.max(0.3, duration * 0.65));
    let frames = [];
    try {
      frames = await sampleWindowFrames(filePath, motionStart, motionDur, 6, 5);
    } catch {
      frames = [];
    }
    const feats = frames.map(extractFrameFeatures);
    const avgFeat = averageFeatures(feats);
    const motion = estimateMotionDetailed(frames);

    const cutIn = i > 0 ? cleanCuts[i - 1] : null;
    const cutOut = i < cleanCuts.length ? cleanCuts[i] : null;

    const qualityScore = avgFeat
      ? Math.round(clamp((avgFeat.sharpness * 0.55 + (1 - motion.shake) * 0.3 + (avgFeat.isBlank ? 0 : 0.15)) * 100, 15, 99))
      : 60;

    shots.push({
      index: shots.length,
      start,
      end,
      duration,
      thumbTime: Number(clamp(start + duration * 0.35, start + 0.05, Math.max(start + 0.05, end - 0.05)).toFixed(2)),
      cutTypeIn: cutIn ? cutIn.type : "start",
      cutTypeOut: cutOut ? cutOut.type : "end",
      motionLabel: motionDirectionLabel(motion),
      motion: {
        x: Number(motion.x.toFixed(2)),
        y: Number(motion.y.toFixed(2)),
        magnitude: Number(motion.magnitude.toFixed(2)),
        shake: Number(motion.shake.toFixed(2)),
      },
      lighting: avgFeat ? lightingLabel(avgFeat.stats) : "Neutro",
      sharpness: avgFeat ? Math.round(avgFeat.sharpness * 100) : 50,
      qualityScore,
      isBlank: avgFeat ? avgFeat.isBlank : false,
      colorStats: avgFeat ? avgFeat.stats : null,
      _features: avgFeat,
    });
  }

  // Cluster shots into Scene Groups by HSV + Spatial similarity
  const clusters = [];
  for (const shot of shots) {
    let bestCluster = -1;
    let bestScore = 0;
    if (shot._features) {
      for (let c = 0; c < clusters.length; c++) {
        const cmp = compareFrameFeatures(shot._features, clusters[c].centroid);
        const sceneAffinity = 0.72 * cmp.colorSim + 0.28 * cmp.spatialSim;
        if (sceneAffinity > 0.68 && sceneAffinity > bestScore) {
          bestScore = sceneAffinity;
          bestCluster = c;
        }
      }
    }
    if (bestCluster === -1) {
      bestCluster = clusters.length;
      clusters.push({
        id: bestCluster,
        label: `Cena ${String.fromCharCode(65 + (bestCluster % 26))}${bestCluster >= 26 ? Math.floor(bestCluster / 26) : ""}`,
        centroid: shot._features,
        count: 1,
      });
    } else {
      clusters[bestCluster].count++;
    }
    shot.sceneGroup = clusters[bestCluster].label;
    shot.sceneGroupId = bestCluster;
    delete shot._features;
  }

  return {
    cuts: cleanCuts,
    shots,
    sceneGroups: clusters.map(({ id, label, count }) => ({ id, label, count })),
  };
}

/**
 * Extracts a full boundary signature (tail & head candidate frames, motion vectors, and color profile)
 * for a timeline clip so the AI Seam Optimizer can choose perfect cut points, transitions, and color matching.
 */
async function analyzeClipBoundary(clip) {
  const safeStart = Math.max(0, Number(clip.start) || 0);
  const safeDur = Math.max(0.5, Number(clip.duration) || 1);
  const sourceDur = Number(clip.sourceDuration) || safeStart + safeDur;

  const headDur = Math.min(1.1, safeDur * 0.45);
  const tailDur = Math.min(1.1, safeDur * 0.45);
  const tailStart = Math.max(safeStart, safeStart + safeDur - tailDur);
  const midStart = safeStart + safeDur * 0.45;

  const [headFrames, tailFrames, midFrame] = await Promise.all([
    sampleWindowFrames(clip.path, safeStart, headDur, 6, 6),
    sampleWindowFrames(clip.path, tailStart, tailDur, 6, 6),
    sampleSingleFrame(clip.path, midStart),
  ]);

  const headFeats = headFrames.map(extractFrameFeatures);
  const tailFeats = tailFrames.map(extractFrameFeatures);
  const midFeat = midFrame ? extractFrameFeatures(midFrame) : null;

  const headMotion = estimateMotionDetailed(headFrames);
  const tailMotion = estimateMotionDetailed(tailFrames);

  // Detect internal accidental camera cut very close to start or end (stub frames!)
  let headStubTrim = 0;
  for (let i = 1; i < headFeats.length; i++) {
    const cmp = compareFrameFeatures(headFeats[i - 1], headFeats[i]);
    if (headFeats[i - 1].isBlank || (cmp.overall < 0.56 && i <= 2)) {
      headStubTrim = Number((i / 6).toFixed(2));
    }
  }

  let tailStubTrim = 0;
  for (let i = tailFeats.length - 1; i >= 1; i--) {
    const cmp = compareFrameFeatures(tailFeats[i - 1], tailFeats[i]);
    if (tailFeats[i].isBlank || (cmp.overall < 0.56 && tailFeats.length - i <= 2)) {
      tailStubTrim = Number(((tailFeats.length - i) / 6).toFixed(2));
    }
  }

  const allStatsFeats = [
    ...headFeats.filter((f) => !f.isBlank),
    ...(midFeat && !midFeat.isBlank ? [midFeat] : []),
    ...tailFeats.filter((f) => !f.isBlank),
  ];
  const avgFeat = averageFeatures(allStatsFeats.length ? allStatsFeats : headFeats);

  return {
    headFeats,
    tailFeats,
    headMotion,
    tailMotion,
    headStubTrim,
    tailStubTrim,
    avgFeat,
    sourceDur,
  };
}

function chooseDirectionalWhip(motion) {
  if (!motion || motion.magnitude < 1.1) return null;
  if (Math.abs(motion.x) >= Math.abs(motion.y)) {
    return motion.x > 0 ? "smoothleft" : "smoothright";
  }
  return motion.y > 0 ? "smoothup" : "smoothdown";
}

/**
 * Evaluates a junction (A -> B) and chooses the optimal cinematic transition, seam trim,
 * audio crossfade, and detailed AI explanation.
 */
function evaluateJunction(clipA, infoA, clipB, infoB, preset = "ai_auto") {
  const tailFeats = infoA.tailFeats;
  const headFeats = infoB.headFeats;

  // Search best (exitFrame, entryFrame) pair in tail of A and head of B
  let bestPair = {
    tailIdx: Math.max(0, tailFeats.length - 1),
    headIdx: 0,
    visualScore: 0.5,
    cmp: { colorSim: 0.5, spatialSim: 0.5, edgeSim: 0.5, lumaDiff: 0.1, warmthDiff: 0.05, overall: 0.5 },
  };
  let bestScore = -1;

  const maxTailTrimIdx = Math.min(3, Math.max(0, tailFeats.length - 1));
  const maxHeadTrimIdx = Math.min(3, Math.max(0, headFeats.length - 1));

  for (let tBack = 0; tBack <= maxTailTrimIdx; tBack++) {
    const ti = tailFeats.length - 1 - tBack;
    if (ti < 0) continue;
    const fA = tailFeats[ti];
    for (let hi = 0; hi <= maxHeadTrimIdx; hi++) {
      if (hi >= headFeats.length) continue;
      const fB = headFeats[hi];
      const cmp = compareFrameFeatures(fA, fB);
      const sharpBonus = ((fA.sharpness + fB.sharpness) / 2) * 0.18;
      const blankPenalty = (fA.isBlank ? 0.35 : 0) + (fB.isBlank ? 0.35 : 0);
      const trimPenalty = (tBack + hi) * 0.025;
      const candidateScore = cmp.overall + sharpBonus - blankPenalty - trimPenalty;
      if (candidateScore > bestScore) {
        bestScore = candidateScore;
        bestPair = { tailIdx: ti, headIdx: hi, visualScore: cmp.overall, cmp };
      }
    }
  }

  // Motion continuity score
  const mA = infoA.tailMotion;
  const mB = infoB.headMotion;
  let motionScore = null;
  let motionDirectionAlign = 0;
  const hasStrongMotionA = mA && mA.magnitude >= 0.85 && mA.matches >= 2;
  const hasStrongMotionB = mB && mB.magnitude >= 0.85 && mB.matches >= 2;

  if (hasStrongMotionA && hasStrongMotionB) {
    motionDirectionAlign = clamp(
      (mA.x * mB.x + mA.y * mB.y) / (mA.magnitude * mB.magnitude),
      -1,
      1,
    );
    const magRatio = Math.min(mA.magnitude, mB.magnitude) / Math.max(mA.magnitude, mB.magnitude);
    motionScore = Math.round(100 * (0.78 * ((motionDirectionAlign + 1) / 2) + 0.22 * magRatio));
  } else if (!hasStrongMotionA && !hasStrongMotionB) {
    motionScore = 82; // Both stable/static -> naturally compatible!
    motionDirectionAlign = 0.6;
  }

  const colorPct = Math.round(bestPair.cmp.colorSim * 100);
  const spatialPct = Math.round(bestPair.cmp.spatialSim * 100);
  const visualPct = Math.round(bestPair.cmp.overall * 100);
  const lumaJump = bestPair.cmp.lumaDiff;

  // Relationship classification: Same Scene Flow vs Camera Angle Change vs Different Scene
  let relationship = "different_scene";
  let relationshipLabel = "Cenas diferentes";
  if (colorPct >= 66 && spatialPct >= 64) {
    relationship = "same_scene";
    relationshipLabel = "Mesma cena";
  } else if (colorPct >= 60 && spatialPct < 64) {
    relationship = "camera_angle";
    relationshipLabel = "Troca de câmera (mesma cena)";
  } else {
    relationship = "different_scene";
    relationshipLabel = "Cenas diferentes";
  }

  // Overall AI Continuity Score (0 - 100)
  const effectiveMotion = motionScore !== null ? motionScore : 62;
  const overallScore = Math.round(clamp(0.45 * visualPct + 0.30 * colorPct + 0.25 * effectiveMotion, 5, 99));

  // AI Transition Selection (tailored by relationship, motion, lighting jump, and director preset!)
  let transitionType = "dissolve";
  let transitionDuration = 0.35;
  let audioCrossfade = 0.16;
  let reason = "";

  const whipDir = chooseDirectionalWhip(hasStrongMotionA ? mA : mB);

  if (preset === "dynamic_cut") {
    if (relationship === "same_scene" && motionScore !== null && motionScore >= 76) {
      transitionType = "cut";
      transitionDuration = 0;
      audioCrossfade = 0.08;
      reason = "Match-cut limpo em movimento compatível";
    } else if (relationship === "camera_angle") {
      transitionType = "cut";
      transitionDuration = 0;
      audioCrossfade = 0.10;
      reason = "Corte seco cinematográfico para troca de ângulo de câmera";
    } else if (whipDir && (hasStrongMotionA || hasStrongMotionB)) {
      transitionType = whipDir;
      transitionDuration = 0.22;
      audioCrossfade = 0.14;
      reason = `Whip direcional (${motionDirectionLabel(hasStrongMotionA ? mA : mB)}) conectando cenas`;
    } else {
      transitionType = lumaJump > 0.28 ? "fadeblack" : "hblur";
      transitionDuration = 0.26;
      audioCrossfade = 0.20;
      reason = lumaJump > 0.28 ? "Fusão rápida em preto para salto de luz" : "Desfoque óptico rápido entre cenas";
    }
  } else if (preset === "cinema_flow") {
    if (relationship === "same_scene" && whipDir && motionScore !== null && motionScore >= 72) {
      transitionType = whipDir;
      transitionDuration = 0.26;
      audioCrossfade = 0.18;
      reason = "Fluxo direcional suave seguindo a câmera";
    } else if (relationship === "camera_angle") {
      transitionType = "fadefast";
      transitionDuration = 0.22;
      audioCrossfade = 0.16;
      reason = "Transição ultracurta preservando continuidade de câmera";
    } else if (lumaJump > 0.30) {
      transitionType = "fadeblack";
      transitionDuration = 0.55;
      audioCrossfade = 0.42;
      reason = "Fade cinematográfico em preto para mudança forte de iluminação";
    } else {
      transitionType = "dissolve";
      transitionDuration = 0.50;
      audioCrossfade = 0.36;
      reason = "Dissolução cinematográfica suave entre ambientes";
    }
  } else {
    // Default: "ai_auto" — Expert AI Director
    if (relationship === "same_scene") {
      if (motionScore !== null && motionScore >= 78 && lumaJump < 0.16) {
        transitionType = "cut";
        transitionDuration = 0;
        audioCrossfade = 0.08;
        reason = "Match-cut invisível · mesma cena e fluxo contínuo";
      } else if (whipDir && motionDirectionAlign > 0.35) {
        transitionType = whipDir;
        transitionDuration = 0.20;
        audioCrossfade = 0.14;
        reason = `Continuidade direcional (${motionDirectionLabel(mA)})`;
      } else {
        transitionType = "fadefast";
        transitionDuration = 0.18;
        audioCrossfade = 0.12;
        reason = "Micro-fusão limpa mantendo a mesma cena";
      }
    } else if (relationship === "camera_angle") {
      if (motionScore !== null && motionScore < 45 && hasStrongMotionA && hasStrongMotionB) {
        transitionType = "hblur";
        transitionDuration = 0.20;
        audioCrossfade = 0.14;
        reason = "Troca de câmera com movimentos opostos · suavizada com blur óptico";
      } else {
        transitionType = "cut";
        transitionDuration = 0;
        audioCrossfade = 0.10;
        reason = "Corte seco de câmera · mesmo ambiente com ponte de áudio (J/L-cut)";
      }
    } else {
      // Different scene
      if (lumaJump > 0.28) {
        transitionType = "fadeblack";
        transitionDuration = 0.46;
        audioCrossfade = 0.34;
        reason = "Mudança de cena com salto de luz · fade em preto equilibrado";
      } else if (whipDir && motionScore !== null && motionScore >= 68) {
        transitionType = whipDir;
        transitionDuration = 0.28;
        audioCrossfade = 0.22;
        reason = `Ponte de movimento (${motionDirectionLabel(hasStrongMotionA ? mA : mB)}) entre cenas distintas`;
      } else if (motionScore !== null && motionScore < 48) {
        transitionType = "hblur";
        transitionDuration = 0.34;
        audioCrossfade = 0.26;
        reason = "Cenas e movimentos distintos · ponte com desfoque óptico";
      } else {
        transitionType = "dissolve";
        transitionDuration = 0.40;
        audioCrossfade = 0.30;
        reason = "Mudança de cena · dissolução orgânica com igualação de cor";
      }
    }
  }

  // Clamp transition duration to safe bounds relative to clip durations
  const maxAllowedTrans = Math.min(0.75, clipA.duration * 0.32, clipB.duration * 0.32);
  if (transitionDuration > maxAllowedTrans) {
    transitionDuration = Number(Math.max(0, maxAllowedTrans).toFixed(2));
    if (transitionDuration < 0.12) {
      transitionType = "cut";
      transitionDuration = 0;
    }
  }

  // Compute safe recommended seam trims (removes stub cuts or blank/blurry frames)
  const tailBackFrames = Math.max(0, tailFeats.length - 1 - bestPair.tailIdx);
  const rawTailTrim = Math.max(infoA.tailStubTrim, tailBackFrames > 0 ? Number((tailBackFrames / 6).toFixed(2)) : 0);
  const rawHeadTrim = Math.max(infoB.headStubTrim, bestPair.headIdx > 0 ? Number((bestPair.headIdx / 6).toFixed(2)) : 0);

  const recommendedTailTrim = clipA.duration - rawTailTrim >= 1.0 ? Number(Math.min(0.55, rawTailTrim).toFixed(2)) : 0;
  const recommendedHeadTrim = clipB.duration - rawHeadTrim >= 1.0 ? Number(Math.min(0.55, rawHeadTrim).toFixed(2)) : 0;

  return {
    from: clipA.name || path.basename(clipA.path),
    to: clipB.name || path.basename(clipB.path),
    exitDirection: motionDirectionLabel(mA),
    entryDirection: motionDirectionLabel(mB),
    score: overallScore,
    motionScore,
    colorScore: colorPct,
    spatialScore: spatialPct,
    relationship,
    relationshipLabel,
    label: relationshipLabel,
    transitionType,
    transitionDuration: Number(transitionDuration.toFixed(2)),
    audioCrossfade: Number(audioCrossfade.toFixed(2)),
    reason,
    recommendedTailTrim,
    recommendedHeadTrim,
  };
}

/**
 * Computes subtle, safe FFmpeg color & exposure harmonization parameters for each clip
 * so clips from different cameras or lighting blend smoothly without harsh luminance jumps.
 */
function computeColorHarmonization(infos) {
  const valid = infos.filter((info) => info && info.avgFeat && info.avgFeat.stats);
  if (valid.length < 2) return infos.map(() => null);

  let targetLuma = 0;
  let targetSat = 0;
  let targetWarmth = 0;
  for (const info of valid) {
    targetLuma += info.avgFeat.stats.luma;
    targetSat += info.avgFeat.stats.saturation;
    targetWarmth += info.avgFeat.stats.warmth;
  }
  targetLuma /= valid.length;
  targetSat /= valid.length;
  targetWarmth /= valid.length;

  return infos.map((info) => {
    if (!info || !info.avgFeat || !info.avgFeat.stats) return null;
    const s = info.avgFeat.stats;
    // Gently nudge 45% toward sequence median to harmonize without destroying creative look
    const brightness = clamp((targetLuma - s.luma) * 0.42, -0.11, 0.11);
    const satRatio = s.saturation > 0.05 ? clamp(1 + (targetSat - s.saturation) * 0.55, 0.84, 1.18) : 1;
    const warmthShift = clamp((targetWarmth - s.warmth) * 0.35, -0.07, 0.07);
    const contrast = s.contrast < 0.25 ? 1.05 : s.contrast > 0.65 ? 0.96 : 1.0;

    if (
      Math.abs(brightness) < 0.015 &&
      Math.abs(satRatio - 1) < 0.03 &&
      Math.abs(warmthShift) < 0.015 &&
      Math.abs(contrast - 1) < 0.02
    ) {
      return null;
    }

    return {
      brightness: Number(brightness.toFixed(3)),
      contrast: Number(contrast.toFixed(3)),
      saturation: Number(satRatio.toFixed(3)),
      warmth: Number(warmthShift.toFixed(3)),
    };
  });
}

/**
 * Full AI Continuity & Perfect Join Analysis across a sequence of clips.
 */
async function analyzeAndOptimizeSequence(clips, preset = "ai_auto") {
  const infos = [];
  for (const clip of clips) {
    infos.push(await analyzeClipBoundary(clip));
  }

  const transitions = [];
  for (let i = 0; i < clips.length - 1; i++) {
    transitions.push(evaluateJunction(clips[i], infos[i], clips[i + 1], infos[i + 1], preset));
  }

  const colorAdjustments = computeColorHarmonization(infos);

  return {
    transitions,
    colorAdjustments,
    clipProfiles: infos.map((info, idx) => ({
      index: idx,
      lighting: info.avgFeat ? lightingLabel(info.avgFeat.stats) : "Neutro",
      sharpness: info.avgFeat ? Math.round(info.avgFeat.sharpness * 100) : 50,
      entryMotion: motionDirectionLabel(info.headMotion),
      exitMotion: motionDirectionLabel(info.tailMotion),
      headStubTrim: info.headStubTrim,
      tailStubTrim: info.tailStubTrim,
    })),
  };
}

/**
 * AI Sequence Flow Reorder:
 * Computes pairwise continuity affinity (tail of i -> head of j) for all clips and solves
 * for the highest-continuity path using multi-start greedy + 2-opt refinement.
 */
async function optimizeClipOrder(clips) {
  if (clips.length <= 2) {
    return { order: clips.map((_, i) => i), improved: false, beforeScore: 100, afterScore: 100 };
  }

  const infos = [];
  for (const clip of clips) {
    infos.push(await analyzeClipBoundary(clip));
  }

  const n = clips.length;
  const affinity = Array.from({ length: n }, () => new Float32Array(n));

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const fA = infos[i].tailFeats[infos[i].tailFeats.length - 1];
      const fB = infos[j].headFeats[0];
      let visual = 0.5;
      if (fA && fB) {
        const cmp = compareFrameFeatures(fA, fB);
        visual = 0.55 * cmp.colorSim + 0.30 * cmp.spatialSim + 0.15 * cmp.edgeSim;
      }
      const mA = infos[i].tailMotion;
      const mB = infos[j].headMotion;
      let motion = 0.6;
      if (mA.magnitude >= 0.8 && mB.magnitude >= 0.8) {
        const align = clamp((mA.x * mB.x + mA.y * mB.y) / (mA.magnitude * mB.magnitude), -1, 1);
        motion = (align + 1) / 2;
      } else if (mA.magnitude < 0.8 && mB.magnitude < 0.8) {
        motion = 0.8;
      }
      affinity[i][j] = 0.68 * visual + 0.32 * motion;
    }
  }

  const pathScore = (order) => {
    let total = 0;
    for (let k = 0; k < order.length - 1; k++) total += affinity[order[k]][order[k + 1]];
    return total / (order.length - 1);
  };

  const originalOrder = clips.map((_, i) => i);
  const beforeScore = pathScore(originalOrder);

  // Multi-start greedy nearest-neighbor
  let bestOrder = [...originalOrder];
  let bestScore = beforeScore;

  for (let start = 0; start < n; start++) {
    const visited = new Uint8Array(n);
    const order = [start];
    visited[start] = 1;
    for (let step = 1; step < n; step++) {
      const curr = order[order.length - 1];
      let nextIdx = -1;
      let nextBest = -1;
      for (let cand = 0; cand < n; cand++) {
        if (!visited[cand] && affinity[curr][cand] > nextBest) {
          nextBest = affinity[curr][cand];
          nextIdx = cand;
        }
      }
      order.push(nextIdx);
      visited[nextIdx] = 1;
    }

    // 2-opt local search refinement
    let improvedLocal = true;
    while (improvedLocal) {
      improvedLocal = false;
      for (let i = 0; i < n - 1; i++) {
        for (let j = i + 1; j < n; j++) {
          const candidate = [
            ...order.slice(0, i),
            ...order.slice(i, j + 1).reverse(),
            ...order.slice(j + 1),
          ];
          if (pathScore(candidate) > pathScore(order) + 1e-4) {
            order.splice(0, n, ...candidate);
            improvedLocal = true;
          }
        }
      }
    }

    const s = pathScore(order);
    if (s > bestScore + 1e-4) {
      bestScore = s;
      bestOrder = order;
    }
  }

  return {
    order: bestOrder,
    improved: bestScore > beforeScore + 0.015,
    beforeScore: Math.round(beforeScore * 100),
    afterScore: Math.round(bestScore * 100),
  };
}

/**
 * Enhanced musical beat & onset detector using adaptive local energy flux
 * with stronger peak picking and tempo stability estimation.
 */
async function detectMusicalBeats(filePath) {
  const pcm = await runBuffer("ffmpeg", [
    "-hide_banner", "-loglevel", "error",
    "-i", filePath,
    "-vn", "-ac", "1", "-ar", "11025", "-t", "300", "-f", "s16le", "pipe:1",
  ]);

  const sampleRate = 11025;
  const frameSize = 110; // ~10ms hop
  const rms = [];
  for (let offset = 0; offset + frameSize * 2 <= pcm.length; offset += frameSize * 2) {
    let sum = 0;
    for (let s = 0; s < frameSize; s++) {
      const val = pcm.readInt16LE(offset + s * 2) / 32768;
      sum += val * val;
    }
    rms.push(Math.sqrt(sum / frameSize));
  }
  if (rms.length < 30) return { beats: [], bpm: null, strongBeats: [] };

  // Positive energy flux over a 30ms lookback
  const flux = rms.map((v, i) => Math.max(0, v - (rms[i - 3] || 0)));

  // Adaptive local threshold (rolling 1.2s window = 120 frames)
  const win = 60;
  const beats = [];
  const strongBeats = [];
  const minGap = Math.round((0.26 * sampleRate) / frameSize);
  let lastBeat = -minGap;

  for (let i = 3; i < flux.length - 3; i++) {
    if (i - lastBeat < minGap) continue;
    let localSum = 0;
    let localCount = 0;
    for (let k = Math.max(0, i - win); k < Math.min(flux.length, i + win); k++) {
      localSum += flux[k];
      localCount++;
    }
    const localMean = localCount ? localSum / localCount : 0;
    const threshold = Math.max(0.012, localMean * 1.55);

    if (
      flux[i] >= threshold &&
      flux[i] >= flux[i - 1] &&
      flux[i] > flux[i + 1] &&
      flux[i] >= flux[i - 2] &&
      flux[i] >= flux[i + 2]
    ) {
      const t = Number(((i * frameSize) / sampleRate).toFixed(2));
      beats.push(t);
      if (flux[i] >= localMean * 2.15) strongBeats.push(t);
      lastBeat = i;
    }
  }

  const intervals = beats
    .slice(1)
    .map((b, i) => b - beats[i])
    .filter((d) => d >= 0.3 && d <= 1.2)
    .sort((a, b) => a - b);
  const median = intervals.length ? intervals[Math.floor(intervals.length / 2)] : null;
  let bpm = median ? Math.round(60 / median) : null;
  if (bpm && bpm < 70) bpm *= 2;
  if (bpm && bpm > 175) bpm = Math.round(bpm / 2);

  return { beats, strongBeats, bpm };
}

// ========================================================================
// AI LIP-READING VISION & VOCAL-TO-MOUTH MUSIC POSITIONING ENGINE
// ========================================================================

async function sampleLipFrames(filePath, startTime, duration, fps = 15, maxFrames = 300, srcW = 16, srcH = 9) {
  const safeStart = Math.max(0, Number(startTime) || 0);
  const safeDur = Math.max(0.4, Math.min(24, Number(duration) || 6));
  const aspect = srcW > 0 && srcH > 0 ? srcW / srcH : 16 / 9;
  const w = aspect >= 1 ? 240 : 160;
  const h = Math.max(96, Math.min(288, Math.round(w / aspect / 2) * 2));
  const bytesPerFrame = w * h * 3;

  // Aspect-exact scaling (ZERO black letterbox bars -> 1:1 coordinate lock with video preview!)
  const raw = await runBuffer("ffmpeg", [
    "-hide_banner", "-loglevel", "error",
    "-ss", safeStart.toFixed(3),
    "-i", filePath,
    "-t", safeDur.toFixed(3),
    "-vf", `fps=${fps},scale=${w}:${h}:flags=area,format=rgb24`,
    "-an", "-frames:v", String(maxFrames),
    "-f", "rawvideo", "pipe:1",
  ]);
  const frames = [];
  for (let off = 0; off + bytesPerFrame <= raw.length; off += bytesPerFrame) {
    frames.push(raw.subarray(off, off + bytesPerFrame));
  }
  return { frames, w, h };
}

function lipLuma(frame, w, x, y) {
  const o = (y * w + x) * 3;
  return (77 * frame[o] + 150 * frame[o + 1] + 29 * frame[o + 2]) >> 8;
}

/**
 * Computes fast coarse global translation (dx, dy) between consecutive lip frames
 * so camera shake/pan is subtracted before measuring pure lip articulation.
 */
function estimateCoarseFrameShift(prev, curr, w, h) {
  let bestErr = Infinity;
  let bestDx = 0;
  let bestDy = 0;
  const marginX = Math.min(16, Math.floor(w * 0.1));
  const marginY = Math.min(14, Math.floor(h * 0.1));
  for (let dy = -4; dy <= 4; dy += 2) {
    for (let dx = -4; dx <= 4; dx += 2) {
      let err = 0;
      let n = 0;
      for (let y = marginY; y < h - marginY; y += 12) {
        for (let x = marginX; x < w - marginX; x += 12) {
          err += Math.abs(lipLuma(prev, w, x, y) - lipLuma(curr, w, x + dx, y + dy));
          n++;
        }
      }
      const avg = n ? err / n : 999;
      if (avg < bestErr) {
        bestErr = avg;
        bestDx = dx;
        bestDy = dy;
      }
    }
  }
  return { dx: bestDx, dy: bestDy };
}

/**
 * Close-Up & Portrait Aware Multi-Cue Face & Mouth Localization:
 * - Works in native video aspect ratio (no letterboxing!)
 * - Detects full-head skin envelope across warm golden, dark moody, AND cool daylight lighting
 * - Explicitly isolates the lower-face mouth band (58%–86% of full face height) so blinking eyes
 *   are NEVER mistaken for the mouth!
 */
function detectFaceAndMouthROI(frames, w, h) {
  const N = w * h;
  const fallback = {
    faceFound: false,
    faceBox: { x: 0.30, y: 0.10, w: 0.40, h: 0.62 },
    mouthBox: { x: 0.41, y: 0.48, w: 0.18, h: 0.12 },
    pxMouth: { x: Math.round(w * 0.41), y: Math.round(h * 0.48), w: Math.round(w * 0.18), h: Math.round(h * 0.12) },
  };
  if (!frames || frames.length < 3) return fallback;

  const skinMap = new Float32Array(N);
  const lipChromaMap = new Float32Array(N);
  const motionMap = new Float32Array(N);
  const hEdgeMap = new Float32Array(N);

  const step = Math.max(1, Math.floor(frames.length / 20));
  let sampleCnt = 0;

  for (let f = 0; f < frames.length; f += step) {
    const fr = frames[f];
    for (let y = 2; y < h - 2; y++) {
      const row = y * w;
      for (let x = 2; x < w - 2; x++) {
        const i = row + x;
        const o = i * 3;
        const r = fr[o], g = fr[o + 1], b = fr[o + 2];
        const yVal = 0.299 * r + 0.587 * g + 0.114 * b;
        const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

        // Inclusive skin-tone model (warm candle/cinema lighting, deep tones, cool daylight)
        if (yVal > 22 && yVal < 245 && cb >= 68 && cb <= 136 && cr >= 126 && cr <= 186 && r >= b * 0.96) {
          const cbDist = Math.abs(cb - 102) / 34;
          const crDist = Math.abs(cr - 152) / 30;
          skinMap[i] += Math.max(0, 1 - 0.48 * (cbDist + crDist));
        }

        // Lip chroma & warm-dark mouth parting contrast
        const lipRed = (1.55 * r - g - 0.55 * b) / 255;
        if (lipRed > 0.05 && cr > 134) lipChromaMap[i] += Math.min(1, lipRed * 2.2);

        const gy = Math.abs(lipLuma(fr, w, x, y + 1) - lipLuma(fr, w, x, y - 1));
        hEdgeMap[i] += gy / 255;
      }
    }
    sampleCnt++;
  }

  // Head-motion-compensated temporal activity map
  let diffCnt = 0;
  for (let f = 1; f < frames.length; f += Math.max(1, Math.floor(frames.length / 36))) {
    const prev = frames[f - 1];
    const curr = frames[f];
    const { dx, dy } = estimateCoarseFrameShift(prev, curr, w, h);
    for (let y = 6; y < h - 6; y++) {
      const row = y * w;
      for (let x = 6; x < w - 6; x++) {
        const d = Math.abs(lipLuma(prev, w, x, y) - lipLuma(curr, w, x + dx, y + dy));
        if (d > 4) motionMap[row + x] += Math.min(1, d / 36);
      }
    }
    diffCnt++;
  }

  const invS = 1 / Math.max(1, sampleCnt);
  const invD = 1 / Math.max(1, diffCnt);
  for (let i = 0; i < N; i++) {
    skinMap[i] *= invS;
    lipChromaMap[i] *= invS;
    hEdgeMap[i] *= invS;
    motionMap[i] *= invD;
  }

  const S = w + 1;
  const makeII = (arr) => {
    const ii = new Float64Array(S * (h + 1));
    for (let y = 0; y < h; y++) {
      let run = 0;
      for (let x = 0; x < w; x++) {
        run += arr[y * w + x];
        ii[(y + 1) * S + x + 1] = ii[y * S + x + 1] + run;
      }
    }
    return ii;
  };
  const meanBox = (ii, x0, y0, x1, y1) => {
    const a = clamp(x0, 0, w - 1), b = clamp(y0, 0, h - 1);
    const c = clamp(x1, a, w - 1), d = clamp(y1, b, h - 1);
    const area = Math.max(1, (c - a + 1) * (d - b + 1));
    return (ii[(d + 1) * S + c + 1] - ii[b * S + c + 1] - ii[(d + 1) * S + a] + ii[b * S + a]) / area;
  };

  const iiSkin = makeII(skinMap);
  const iiLip = makeII(lipChromaMap);
  const iiMot = makeII(motionMap);
  const iiEdge = makeII(hEdgeMap);

  // Full range of portrait scales (capped at 62% height so neck/chest isn't swallowed into face box)
  const faceHeights = [
    Math.round(h * 0.28),
    Math.round(h * 0.38),
    Math.round(h * 0.48),
    Math.round(h * 0.58),
  ];

  let bestFace = null;
  let bestFaceScore = -1;

  for (const fh of faceHeights) {
    const fw = Math.round(fh * 0.78);
    if (fw < 24 || fw >= w - 8 || fh >= h - 4) continue;
    for (let y = 2; y <= h - fh - 2; y += 5) {
      for (let x = 6; x <= w - fw - 6; x += 6) {
        // Core face skin density vs outer frame (ensures we embrace the FULL face, not just forehead!)
        const coreSkin = meanBox(iiSkin, x + Math.round(fw * 0.14), y + Math.round(fh * 0.10), x + Math.round(fw * 0.86), y + Math.round(fh * 0.88));
        const lowerSkin = meanBox(iiSkin, x + Math.round(fw * 0.20), y + Math.round(fh * 0.58), x + Math.round(fw * 0.80), y + Math.round(fh * 0.90));
        const upperSkin = meanBox(iiSkin, x + Math.round(fw * 0.20), y + Math.round(fh * 0.12), x + Math.round(fw * 0.80), y + Math.round(fh * 0.42));

        // Require skin coverage in BOTH upper and lower face so box doesn't stop at the nose!
        const fullFaceCoverage = Math.min(upperSkin, lowerSkin);

        // Mouth band sits at 62%–88% of full face height
        const mx0 = x + Math.round(fw * 0.22);
        const mx1 = x + Math.round(fw * 0.78);
        const my0 = y + Math.round(fh * 0.62);
        const my1 = y + Math.round(fh * 0.88);

        const mouthMot = meanBox(iiMot, mx0, my0, mx1, my1);
        const mouthLip = meanBox(iiLip, mx0, my0, mx1, my1);
        const mouthEdge = meanBox(iiEdge, mx0, my0, mx1, my1);

        // Check skin boundary outside top & bottom so full close-up faces beat tiny sub-patches
        const skinBelow = y + fh + 10 < h ? meanBox(iiSkin, x + Math.round(fw * 0.25), y + fh, x + Math.round(fw * 0.75), y + fh + 10) : 0;
        const chinContrast = Math.max(0, coreSkin - skinBelow * 0.65);

        const cx = (x + fw * 0.5) / w;
        const cy = (y + fh * 0.5) / h;
        const centerPrior = Math.exp(-((cx - 0.5) ** 2 / 0.22 + (cy - 0.44) ** 2 / 0.22));
        // Gentle preference for covering full close-up faces when skin density is strong
        const scaleBonus = (fh / h) * (0.28 + coreSkin * 0.95);

        const score =
          coreSkin * 1.15 +
          fullFaceCoverage * 1.35 +
          chinContrast * 0.45 +
          mouthMot * 1.65 +
          mouthLip * 0.90 +
          mouthEdge * 0.45 +
          centerPrior * 0.30 +
          scaleBonus;

        if (score > bestFaceScore) {
          bestFaceScore = score;
          bestFace = { x, y, w: fw, h: fh, skinScore: coreSkin, mouthMot };
        }
      }
    }
  }

  if (!bestFace) return fallback;

  // Fine-tune exact mouth box strictly in the LOWER face (60%–90% of full face height, NEVER eyes!)
  const searchX0 = bestFace.x + Math.round(bestFace.w * 0.16);
  const searchX1 = bestFace.x + Math.round(bestFace.w * 0.84);
  const searchY0 = bestFace.y + Math.round(bestFace.h * 0.58);
  const searchY1 = bestFace.y + Math.round(bestFace.h * 0.92);
  const mw = Math.max(18, Math.round(bestFace.w * 0.48));
  const mh = Math.max(12, Math.round(bestFace.h * 0.22));

  let bestMouth = {
    x: clamp(bestFace.x + Math.round((bestFace.w - mw) / 2), 2, w - mw - 2),
    y: clamp(bestFace.y + Math.round(bestFace.h * 0.68), 2, h - mh - 2),
    w: mw,
    h: mh,
  };
  let bestMouthScore = -1;

  for (let my = searchY0; my <= Math.min(h - mh - 2, searchY1 - mh); my += 2) {
    for (let mx = searchX0; mx <= Math.min(w - mw - 2, searchX1 - mw); mx += 2) {
      const mMot = meanBox(iiMot, mx, my, mx + mw, my + mh);
      const mLip = meanBox(iiLip, mx, my, mx + mw, my + mh);
      const mEdge = meanBox(iiEdge, mx, my, mx + mw, my + mh);
      // Slight anchor toward canonical anatomical mouth center (73% down the face, 50% horizontally)
      const relY = (my + mh * 0.5 - bestFace.y) / bestFace.h;
      const relX = (mx + mw * 0.5 - bestFace.x) / bestFace.w;
      const anatPrior = Math.exp(-((relY - 0.74) ** 2 / 0.03 + (relX - 0.50) ** 2 / 0.08));
      const s = mMot * 2.2 + mLip * 1.15 + mEdge * 0.85 + anatPrior * 0.35;
      if (s > bestMouthScore) {
        bestMouthScore = s;
        bestMouth = { x: mx, y: my, w: mw, h: mh };
      }
    }
  }

  const faceFound = bestFace.skinScore > 0.10 || bestFace.mouthMot > 0.035;
  return {
    faceFound,
    faceBox: {
      x: Number((bestFace.x / w).toFixed(3)),
      y: Number((bestFace.y / h).toFixed(3)),
      w: Number((bestFace.w / w).toFixed(3)),
      h: Number((bestFace.h / h).toFixed(3)),
    },
    mouthBox: {
      x: Number((bestMouth.x / w).toFixed(3)),
      y: Number((bestMouth.y / h).toFixed(3)),
      w: Number((bestMouth.w / w).toFixed(3)),
      h: Number((bestMouth.h / h).toFixed(3)),
    },
    pxMouth: bestMouth,
  };
}

/**
 * Extracts a 15 Hz quantitative Lip-Reading Activity Curve from a single clip's locked Mouth ROI.
 */
function extractLipActivityCurve(frames, w, h, pxMouth, fps = 15) {
  const n = frames.length;
  if (n < 3) {
    return { signal: new Float32Array(0), firstOnset: 0, activeRatio: 0, rawEnergy: 0, peaks: [], segments: [] };
  }

  const aperture = new Float32Array(n);
  const velocity = new Float32Array(n);
  let curX = pxMouth.x;
  let curY = pxMouth.y;
  const mw = pxMouth.w;
  const mh = pxMouth.h;
  let velSum = 0;

  for (let f = 0; f < n; f++) {
    const fr = frames[f];
    let dx = 0;
    let dy = 0;
    if (f > 0) {
      const shift = estimateCoarseFrameShift(frames[f - 1], fr, w, h);
      dx = shift.dx;
      dy = shift.dy;
      curX = clamp(Math.round(curX * 0.8 + (pxMouth.x + dx) * 0.2), 2, w - mw - 2);
      curY = clamp(Math.round(curY * 0.8 + (pxMouth.y + dy) * 0.2), 2, h - mh - 2);
    }

    let vEdgeSum = 0;
    let rimSum = 0, rimCnt = 0;
    let coreSum = 0, coreCnt = 0;
    let yWeighted = 0, y2Weighted = 0, edgeW = 0;

    const cy0 = curY + Math.round(mh * 0.25);
    const cy1 = curY + Math.round(mh * 0.75);
    const cx0 = curX + Math.round(mw * 0.20);
    const cx1 = curX + Math.round(mw * 0.80);

    for (let y = curY + 1; y < curY + mh - 1; y++) {
      const relY = (y - curY) / Math.max(1, mh);
      for (let x = curX + 1; x < curX + mw - 1; x++) {
        const L = lipLuma(fr, w, x, y);
        const gy = Math.abs(lipLuma(fr, w, x, y + 1) - lipLuma(fr, w, x, y - 1));
        vEdgeSum += gy;
        if (gy > 7) {
          yWeighted += relY * gy;
          y2Weighted += relY * relY * gy;
          edgeW += gy;
        }
        if (x >= cx0 && x <= cx1 && y >= cy0 && y <= cy1) {
          coreSum += L; coreCnt++;
        } else {
          rimSum += L; rimCnt++;
        }
      }
    }

    const area = Math.max(1, (mw - 2) * (mh - 2));
    const meanVEdge = vEdgeSum / area;
    const meanRim = rimCnt ? rimSum / rimCnt : 128;
    const meanCore = coreCnt ? coreSum / coreCnt : 128;
    const cavityContrast = Math.abs(meanRim - meanCore);
    const meanY = edgeW > 0 ? yWeighted / edgeW : 0.5;
    const vSpread = edgeW > 0 ? Math.sqrt(Math.max(0, y2Weighted / edgeW - meanY * meanY)) : 0;

    aperture[f] = meanVEdge * 0.45 + cavityContrast * 0.35 + vSpread * 42;

    if (f > 0) {
      const prev = frames[f - 1];
      let mouthDiff = 0, mCnt = 0;
      for (let y = curY; y < curY + mh; y++) {
        for (let x = curX; x < curX + mw; x++) {
          const px = clamp(x - dx, 0, w - 1);
          const py = clamp(y - dy, 0, h - 1);
          mouthDiff += Math.abs(lipLuma(fr, w, x, y) - lipLuma(prev, w, px, py));
          mCnt++;
        }
      }
      let refDiff = 0, rCnt = 0;
      const rx0 = Math.max(2, curX - 10);
      const rx1 = Math.min(w - 3, curX + mw + 10);
      const ry0 = Math.max(2, curY - Math.round(mh * 0.9));
      const ry1 = Math.max(ry0 + 2, curY - 2);
      for (let y = ry0; y < ry1; y += 2) {
        for (let x = rx0; x < rx1; x += 2) {
          const px = clamp(x - dx, 0, w - 1);
          const py = clamp(y - dy, 0, h - 1);
          refDiff += Math.abs(lipLuma(fr, w, x, y) - lipLuma(prev, w, px, py));
          rCnt++;
        }
      }
      const mAvg = mCnt ? mouthDiff / mCnt : 0;
      const rAvg = rCnt ? refDiff / rCnt : 0;
      velocity[f] = Math.max(0, mAvg - rAvg * 0.55);
      velSum += velocity[f];
    }
  }

  const normArr = (arr) => {
    let mean = 0;
    for (let i = 0; i < arr.length; i++) mean += arr[i];
    mean /= arr.length;
    let v = 0;
    for (let i = 0; i < arr.length; i++) v += (arr[i] - mean) ** 2;
    const sd = Math.sqrt(v / arr.length) || 1;
    const out = new Float32Array(arr.length);
    for (let i = 0; i < arr.length; i++) out[i] = clamp((arr[i] - mean) / sd, -2, 3.5);
    return out;
  };

  const apDelta = new Float32Array(n);
  for (let i = 1; i < n; i++) apDelta[i] = Math.abs(aperture[i] - aperture[i - 1]);

  const zVel = normArr(velocity);
  const zApD = normArr(apDelta);
  const zAp = normArr(aperture);

  const rawSig = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    rawSig[i] = Math.max(0, 0.52 * (zVel[i] + 1) + 0.30 * (zApD[i] + 1) + 0.18 * (zAp[i] + 1));
  }

  const signal = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = rawSig[Math.max(0, i - 1)];
    const b = rawSig[i];
    const c = rawSig[Math.min(n - 1, i + 1)];
    signal[i] = 0.25 * a + 0.5 * b + 0.25 * c;
  }

  const sorted = Array.from(signal).sort((a, b) => a - b);
  const p30 = sorted[Math.floor(n * 0.30)] || 0;
  const p75 = sorted[Math.floor(n * 0.75)] || 1;
  const activeThr = p30 + (p75 - p30) * 0.45;

  let activeFrames = 0;
  let firstOnset = 0;
  let foundOnset = false;
  const peaks = [];
  const segments = [];
  let segStart = -1;

  for (let i = 1; i < n - 1; i++) {
    const isAct = signal[i] >= activeThr;
    if (isAct) {
      activeFrames++;
      if (!foundOnset && i >= 1 && signal[Math.min(n - 1, i + 1)] >= activeThr) {
        firstOnset = Number((i / fps).toFixed(2));
        foundOnset = true;
      }
      if (segStart < 0) segStart = i;
    } else if (segStart >= 0) {
      if (i - segStart >= 3) {
        segments.push({ start: Number((segStart / fps).toFixed(2)), end: Number((i / fps).toFixed(2)) });
      }
      segStart = -1;
    }
    if (signal[i] > activeThr * 1.15 && signal[i] >= signal[i - 1] && signal[i] > signal[i + 1]) {
      peaks.push(Number((i / fps).toFixed(2)));
    }
  }
  if (segStart >= 0 && n - segStart >= 3) {
    segments.push({ start: Number((segStart / fps).toFixed(2)), end: Number((n / fps).toFixed(2)) });
  }

  return {
    signal,
    firstOnset,
    activeRatio: Number((activeFrames / n).toFixed(2)),
    rawEnergy: Number((velSum / Math.max(1, n - 1)).toFixed(2)),
    peaks,
    segments,
  };
}

/**
 * Extracts a 15 Hz vocal-band (260Hz–3400Hz) syllable energy & onset envelope from any audio/video file.
 */
async function extractVocalEnvelope(filePath, options = {}) {
  const fps = Number(options.fps) || 15;
  const startTime = Math.max(0, Number(options.startTime) || 0);
  const maxDur = Math.max(1, Number(options.duration) || 360);
  const sampleRate = 11025;
  const hop = Math.round(sampleRate / fps);

  const args = ["-hide_banner", "-loglevel", "error"];
  if (startTime > 0) args.push("-ss", startTime.toFixed(3));
  args.push(
    "-i", filePath,
    "-t", maxDur.toFixed(3),
    "-vn",
    "-af", "pan=mono|c0=0.5*c0+0.5*c1,highpass=f=260,lowpass=f=3400",
    "-ac", "1", "-ar", String(sampleRate),
    "-f", "s16le", "pipe:1",
  );

  const pcm = await runBuffer("ffmpeg", args);
  const frameBytes = hop * 2;
  const frameCount = Math.floor(pcm.length / frameBytes);
  if (frameCount < 4) return { env: new Float32Array(0), flux: new Float32Array(0), rmsMean: 0, duration: 0 };

  const rms = new Float32Array(frameCount);
  let rmsSum = 0;
  for (let f = 0; f < frameCount; f++) {
    const base = f * frameBytes;
    let sum = 0;
    for (let s = 0; s < hop; s++) {
      const v = pcm.readInt16LE(base + s * 2) / 32768;
      sum += v * v;
    }
    const r = Math.sqrt(sum / hop);
    rms[f] = r;
    rmsSum += r;
  }

  const flux = new Float32Array(frameCount);
  for (let f = 1; f < frameCount; f++) {
    flux[f] = Math.max(0, rms[f] - rms[f - 1]);
  }

  const env = new Float32Array(frameCount);
  const rmsMean = rmsSum / frameCount;
  const scale = Math.max(0.004, rmsMean);
  for (let f = 0; f < frameCount; f++) {
    env[f] = rms[f] / scale + (flux[f] / scale) * 1.4;
  }
  const smooth = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    smooth[f] = 0.25 * env[Math.max(0, f - 1)] + 0.5 * env[f] + 0.25 * env[Math.min(frameCount - 1, f + 1)];
  }

  return {
    env: smooth,
    flux,
    rmsMean,
    duration: Number((frameCount / fps).toFixed(2)),
  };
}

function normalizedCorrelation(a, b, offsetB) {
  const n = a.length;
  if (n < 8 || offsetB < 0 || offsetB + n > b.length) return -1;
  let meanA = 0, meanB = 0;
  for (let i = 0; i < n; i++) {
    meanA += a[i];
    meanB += b[offsetB + i];
  }
  meanA /= n;
  meanB /= n;
  let num = 0, denA = 0, denB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[offsetB + i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  return den > 1e-8 ? num / den : 0;
}

function downsampleCurve(arr, bins = 48) {
  if (!arr || !arr.length) return [];
  const out = [];
  let mx = 1e-6;
  for (let i = 0; i < bins; i++) {
    const s = Math.floor((i * arr.length) / bins);
    const e = Math.max(s + 1, Math.floor(((i + 1) * arr.length) / bins));
    let sum = 0;
    for (let k = s; k < e; k++) sum += arr[k];
    const v = sum / (e - s);
    out.push(v);
    if (v > mx) mx = v;
  }
  return out.map((v) => Number(clamp(v / mx, 0, 1).toFixed(2)));
}

/**
 * Expert Per-Clip AI Lip-Reading + Vocal Sync Engine:
 * - Tracks Face & Mouth INDEPENDENTLY per clip/camera cut (never mixes different camera angles!)
 * - Detects singing close-ups vs silent B-roll scenes automatically
 * - Aligns combined per-clip lip-reading curve with the implanted song's vocal spectrum (260–3400Hz)
 * - Only trusts original clip audio when it is a statistically sharp match (ignores unrelated AI clip audio!)
 */
async function analyzeLipSyncMusicPosition(clips, musicPath, neuralLip = null, transitions = []) {
  const useNeural = Boolean(neuralLip && Array.isArray(neuralLip.clips) && neuralLip.clips.length);
  const fps = useNeural ? (Number(neuralLip.fps) || 12) : 15;
  const maxAnalyzeSec = 60;

  // 1. Build Per-Clip Face/Mouth Lip-Reading Curve (Neural 478-pt MediaPipe preferred, CV fallback)
  // Accounts for exact xfade transition overlap between consecutive clips so Clip 2..N match exported timeline!
  const perClip = [];
  const seqLip = [];
  const seqWeights = [];
  let accumulatedSec = 0;

  const getOverlapSec = (idx) => {
    if (idx <= 0 || !Array.isArray(transitions)) return 0;
    const j = transitions[idx - 1];
    if (!j || j.type === "cut") return 0;
    const d = Number(j.duration) || 0;
    return d >= 0.08 ? Math.min(0.85, d) : 0;
  };

  if (useNeural) {
    for (const nc of neuralLip.clips) {
      const sig = Array.isArray(nc.signal) ? nc.signal : [];
      if (!sig.length) continue;
      const isSinging = Boolean(nc.isSinging);
      const faceFound = Boolean(nc.faceFound);
      const clipWeight = isSinging ? 1.0 : faceFound ? 0.28 : 0.12;
      const overlapFrames = Math.min(Math.floor(sig.length * 0.4), Math.round(getOverlapSec(nc.clipIndex) * fps));
      const clipTimelineStart = Math.max(0, accumulatedSec - overlapFrames / fps);
      perClip.push({
        clipIndex: nc.clipIndex,
        faceFound,
        isSinging,
        neural: true,
        faceBox: nc.faceBox,
        mouthBox: nc.mouthBox,
        lipContour: nc.lipContour || null,
        maxJawOpen: nc.maxJawOpen || 0,
        maxMar: nc.maxMar || 0,
        lipOnsetTime: Number((clipTimelineStart + (Number(nc.localLipOnset) || 0)).toFixed(2)),
        localLipOnset: Number(nc.localLipOnset) || 0,
        activeLipRatio: Math.round((Number(nc.activeRatio) || 0) * 100),
      });
      // Blend overlapping transition frames smoothly into the tail of seqLip, then append the rest
      for (let k = 0; k < overlapFrames && seqLip.length - overlapFrames + k >= 0; k++) {
        const dst = seqLip.length - overlapFrames + k;
        const alpha = (k + 1) / (overlapFrames + 1);
        seqLip[dst] = seqLip[dst] * (1 - alpha) + (Number(sig[k]) || 0) * alpha;
        seqWeights[dst] = Math.max(seqWeights[dst], clipWeight);
      }
      for (let i = overlapFrames; i < sig.length; i++) {
        seqLip.push(Number(sig[i]) || 0);
        seqWeights.push(clipWeight);
      }
      accumulatedSec = seqLip.length / fps;
    }
  } else {
    for (let ci = 0; ci < clips.length; ci++) {
      if (accumulatedSec >= maxAnalyzeSec) break;
      const clip = clips[ci];
      const remain = maxAnalyzeSec - accumulatedSec;
      const dur = Math.min(remain, Math.max(0.4, Number(clip.duration) || 1));
      const sampled = await sampleLipFrames(
        clip.path,
        clip.start || 0,
        dur,
        fps,
        Math.ceil(dur * fps),
        clip.width || 16,
        clip.height || 9,
      );
      if (sampled.frames.length < 4) continue;

      const roi = detectFaceAndMouthROI(sampled.frames, sampled.w, sampled.h);
      const lip = extractLipActivityCurve(sampled.frames, sampled.w, sampled.h, roi.pxMouth, fps);
      const isSinging = roi.faceFound && lip.rawEnergy >= 1.1;
      const clipWeight = isSinging ? 1.0 : roi.faceFound ? 0.45 : 0.20;
      const overlapFrames = Math.min(Math.floor(lip.signal.length * 0.4), Math.round(getOverlapSec(ci) * fps));
      const clipTimelineStart = Math.max(0, accumulatedSec - overlapFrames / fps);

      perClip.push({
        clipIndex: ci,
        faceFound: roi.faceFound,
        isSinging,
        neural: false,
        faceBox: roi.faceBox,
        mouthBox: roi.mouthBox,
        lipOnsetTime: Number((clipTimelineStart + lip.firstOnset).toFixed(2)),
        localLipOnset: lip.firstOnset,
        activeLipRatio: Math.round(lip.activeRatio * 100),
        rawEnergy: lip.rawEnergy,
      });

      for (let k = 0; k < overlapFrames && seqLip.length - overlapFrames + k >= 0; k++) {
        const dst = seqLip.length - overlapFrames + k;
        const alpha = (k + 1) / (overlapFrames + 1);
        seqLip[dst] = seqLip[dst] * (1 - alpha) + lip.signal[k] * alpha;
        seqWeights[dst] = Math.max(seqWeights[dst], clipWeight);
      }
      for (let i = overlapFrames; i < lip.signal.length; i++) {
        seqLip.push(lip.signal[i]);
        seqWeights.push(clipWeight);
      }
      accumulatedSec = seqLip.length / fps;
    }
  }

  if (seqLip.length < 8) {
    throw new Error("Vídeo muito curto para leitura labial (precisa de pelo menos 0.6s).");
  }

  const lipArr = Float32Array.from(seqLip);
  const weightArr = Float32Array.from(seqWeights);
  const vidFramesN = lipArr.length;
  const analyzedVideoDur = Number((vidFramesN / fps).toFixed(2));
  const primaryClip = perClip.find((c) => c.isSinging) || perClip[0];

  // 2. Extract 15Hz Vocal-Band Syllable Envelope from the implanted music file
  const song = await extractVocalEnvelope(musicPath, { fps, duration: 360 });
  if (song.env.length < 15) {
    throw new Error("Não foi possível extrair o espectro vocal da música.");
  }

  // 3. Optional Audio-to-Audio check (strictly requires sharp genuine match, ignoring unrelated clip audio)
  let clipAudioEnv = null;
  if (clips[0] && clips[0].hasAudio) {
    try {
      const ca = await extractVocalEnvelope(clips[0].path, {
        fps,
        startTime: clips[0].start || 0,
        duration: Math.min(analyzedVideoDur, clips[0].duration || analyzedVideoDur),
      });
      if (ca.env.length >= 12 && ca.rmsMean > 0.006) {
        clipAudioEnv = ca.env;
      }
    } catch {
      clipAudioEnv = null;
    }
  }

  const songSorted = Array.from(song.env).sort((a, b) => a - b);
  const songMed = songSorted[Math.floor(songSorted.length * 0.5)] || 0.5;
  const songP80 = songSorted[Math.floor(songSorted.length * 0.8)] || 1.2;

  const lipSorted = Array.from(lipArr).sort((a, b) => a - b);
  const lipMed = lipSorted[Math.floor(lipSorted.length * 0.5)] || 0.5;

  const maxOffsetIdx = Math.max(0, song.env.length - Math.min(vidFramesN, Math.floor(song.env.length * 0.85)));
  const scores = new Float32Array(maxOffsetIdx + 1);
  const lipCorrs = new Float32Array(maxOffsetIdx + 1);
  const audioCorrs = new Float32Array(maxOffsetIdx + 1);

  const cmpLen = Math.min(vidFramesN, song.env.length);
  const audioLen = clipAudioEnv ? Math.min(clipAudioEnv.length, cmpLen) : 0;
  const audioSlice = clipAudioEnv ? clipAudioEnv.subarray(0, audioLen) : null;

  // Pre-evaluate audio correlation distribution to verify whether clip audio is truly from this song
  let audioPeakIsGenuine = false;
  let audioMean = 0, audioStd = 1;
  if (audioSlice && audioLen >= 10) {
    let sumA = 0, sumA2 = 0, cntA = 0, mxA = -1;
    for (let off = 0; off <= maxOffsetIdx; off++) {
      if (off + audioLen <= song.env.length) {
        const c = normalizedCorrelation(audioSlice, song.env, off);
        audioCorrs[off] = c;
        sumA += c; sumA2 += c * c; cntA++;
        if (c > mxA) mxA = c;
      }
    }
    audioMean = cntA ? sumA / cntA : 0;
    audioStd = cntA ? Math.sqrt(Math.max(1e-6, sumA2 / cntA - audioMean * audioMean)) : 1;
    // Genuine same-song room audio exhibits a sharp spike (r >= 0.58 and z >= 3.2)
    audioPeakIsGenuine = mxA >= 0.58 && (mxA - audioMean) / audioStd >= 3.2;
  }

  for (let off = 0; off <= maxOffsetIdx; off++) {
    const avail = Math.min(cmpLen, song.env.length - off);
    if (avail < 10) { scores[off] = -2; continue; }

    // Weighted lip-to-vocal correlation (singing close-ups weigh 1.0, silent B-roll weighs 0.2-0.45)
    let wSum = 0, mA = 0, mB = 0;
    for (let i = 0; i < avail; i++) {
      const wt = weightArr[i];
      wSum += wt;
      mA += lipArr[i] * wt;
      mB += song.env[off + i] * wt;
    }
    mA /= wSum; mB /= wSum;
    let num = 0, dA = 0, dB = 0, matchW = 0, vocW = 0;
    for (let i = 0; i < avail; i++) {
      const wt = weightArr[i];
      const da = lipArr[i] - mA, db = song.env[off + i] - mB;
      num += wt * da * db;
      dA += wt * da * da;
      dB += wt * db * db;
      const lipOpen = lipArr[i] > lipMed * 1.05;
      const vocAct = song.env[off + i] > songMed * 0.95;
      if (lipOpen === vocAct) matchW += wt;
      if (lipOpen && song.env[off + i] > songP80 * 0.72) vocW += wt;
    }
    const lCorr = dA > 1e-8 && dB > 1e-8 ? num / Math.sqrt(dA * dB) : 0;
    lipCorrs[off] = lCorr;

    const coOccur = matchW / wSum;
    const vocBonus = vocW / wSum;

    // First singing mouth-opening onset alignment
    let onsetBonus = 0;
    const onsetIdx = Math.round((primaryClip ? primaryClip.lipOnsetTime : 0) * fps);
    if (onsetIdx >= 1 && onsetIdx < avail - 1 && off + onsetIdx < song.env.length) {
      const beforeVoc = song.env[Math.max(0, off + onsetIdx - 2)];
      const atVoc = song.env[off + onsetIdx];
      const afterVoc = song.env[Math.min(song.env.length - 1, off + onsetIdx + 1)];
      if (atVoc > beforeVoc * 1.12 || afterVoc > beforeVoc * 1.15) onsetBonus = 0.14;
    }

    const visionScore = 0.56 * lCorr + 0.30 * (coOccur * 2 - 1) + 0.14 * vocBonus + onsetBonus;
    scores[off] = audioPeakIsGenuine
      ? 0.52 * audioCorrs[off] + 0.48 * visionScore
      : visionScore;
  }

  // Pick top 3 distinct peaks separated by at least 2.5 seconds (handles repeated choruses!)
  const minSep = Math.round(2.5 * fps);
  const candidates = [];
  const used = new Uint8Array(scores.length);

  for (let rank = 0; rank < 3; rank++) {
    let bestIdx = -1;
    let bestVal = -Infinity;
    for (let i = 0; i < scores.length; i++) {
      if (used[i]) continue;
      if (scores[i] > bestVal) { bestVal = scores[i]; bestIdx = i; }
    }
    if (bestIdx < 0) break;

    let refinedIdx = bestIdx;
    if (bestIdx > 0 && bestIdx < scores.length - 1) {
      const y0 = scores[bestIdx - 1], y1 = scores[bestIdx], y2 = scores[bestIdx + 1];
      const denom = y0 - 2 * y1 + y2;
      if (Math.abs(denom) > 1e-6) {
        refinedIdx = bestIdx + clamp(0.5 * (y0 - y2) / denom, -0.5, 0.5);
      }
    }

    const offsetSec = Number(Math.max(0, refinedIdx / fps).toFixed(2));
    const lipNorm = clamp((lipCorrs[bestIdx] + 0.15) / 0.85, 0, 1);
    const rawConf = clamp(0.55 * ((bestVal + 0.15) / 0.72) + 0.45 * lipNorm, 0.20, 0.98);
    const confidence = Math.round(rawConf * 100);
    const audioConfirmed = Boolean(audioPeakIsGenuine && audioCorrs[bestIdx] >= 0.55);

    candidates.push({
      rank: rank + 1,
      musicOffset: offsetSec,
      musicDelay: 0,
      confidence,
      lipScore: Math.round(clamp((lipCorrs[bestIdx] + 1) * 50, 0, 100)),
      audioConfirmed,
      label: rank === 0 ? "Melhor sincronia IA" : `Alternativa #${rank + 1}`,
    });

    for (let k = Math.max(0, bestIdx - minSep); k <= Math.min(scores.length - 1, bestIdx + minSep); k++) {
      used[k] = 1;
    }
  }

  const best = candidates[0] || {
    rank: 1,
    musicOffset: 0,
    musicDelay: primaryClip && primaryClip.lipOnsetTime > 0.3 ? primaryClip.lipOnsetTime : 0,
    confidence: 55,
    lipScore: 55,
    audioConfirmed: false,
    label: "Posição inicial sugerida",
  };

  if (best.musicOffset <= 0.35 && primaryClip && primaryClip.lipOnsetTime >= 0.45 && primaryClip.lipOnsetTime <= 4.0) {
    best.musicDelay = Number(primaryClip.lipOnsetTime.toFixed(2));
    best.musicOffset = 0;
  }

  const matchStartIdx = Math.min(song.env.length - 1, Math.round(best.musicOffset * fps));
  const matchedSongSlice = song.env.subarray(matchStartIdx, Math.min(song.env.length, matchStartIdx + cmpLen));

  return {
    musicOffset: best.musicOffset,
    musicDelay: best.musicDelay || 0,
    confidence: best.confidence,
    lipScore: best.lipScore,
    audioConfirmed: best.audioConfirmed,
    neuralMode: useNeural,
    singingClipsCount: perClip.filter((c) => c.isSinging).length,
    totalAnalyzedClips: perClip.length,
    faceFound: perClip.some((c) => c.faceFound),
    faceBox: primaryClip ? primaryClip.faceBox : { x: 0.3, y: 0.1, w: 0.4, h: 0.6 },
    mouthBox: primaryClip ? primaryClip.mouthBox : { x: 0.41, y: 0.48, w: 0.18, h: 0.12 },
    lipContour: primaryClip ? primaryClip.lipContour || null : null,
    perClip,
    lipOnsetTime: primaryClip ? primaryClip.lipOnsetTime : 0,
    activeLipRatio: primaryClip ? primaryClip.activeLipRatio : 0,
    analyzedDuration: analyzedVideoDur,
    songDuration: song.duration,
    alternatives: candidates,
    lipCurve: downsampleCurve(lipArr.subarray(0, cmpLen), 40),
    vocalCurve: downsampleCurve(matchedSongSlice, 40),
  };
}

module.exports = {
  run,
  runBuffer,
  extractFrameFeatures,
  compareFrameFeatures,
  estimateMotionDetailed,
  motionDirectionLabel,
  lightingLabel,
  detectSmartScenes,
  analyzeAndOptimizeSequence,
  optimizeClipOrder,
  detectMusicalBeats,
  analyzeLipSyncMusicPosition,
};
