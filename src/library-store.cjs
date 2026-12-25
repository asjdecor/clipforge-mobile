const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { run } = require("./ai-engine.cjs");

function sanitizeFileSegment(name) {
  return String(name || "take")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "take";
}

class ShotVaultStore {
  constructor(baseDir) {
    this.baseDir = baseDir;
    this.thumbsDir = path.join(baseDir, "thumbs");
    this.takesDir = path.join(baseDir, "takes");
    this.catalogPath = path.join(baseDir, "catalog.json");
    this.ensureDirs();
  }

  ensureDirs() {
    fs.mkdirSync(this.baseDir, { recursive: true });
    fs.mkdirSync(this.thumbsDir, { recursive: true });
    fs.mkdirSync(this.takesDir, { recursive: true });
  }

  readCatalog() {
    this.ensureDirs();
    if (!fs.existsSync(this.catalogPath)) return { version: 1, items: [] };
    try {
      const parsed = JSON.parse(fs.readFileSync(this.catalogPath, "utf8"));
      if (parsed && Array.isArray(parsed.items)) return parsed;
    } catch {
      // Recover gracefully from corrupted catalog
    }
    return { version: 1, items: [] };
  }

  writeCatalog(catalog) {
    this.ensureDirs();
    const tmp = `${this.catalogPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(catalog, null, 2), "utf8");
    fs.renameSync(tmp, this.catalogPath);
  }

  async generateThumbnail(videoPath, timestamp, targetId) {
    this.ensureDirs();
    const id = targetId || crypto.randomBytes(6).toString("hex");
    const thumbPath = path.join(this.thumbsDir, `${id}.jpg`);
    const safeTime = Math.max(0, Number(timestamp) || 0);
    await run("ffmpeg", [
      "-y", "-hide_banner", "-loglevel", "error",
      "-ss", safeTime.toFixed(3),
      "-i", videoPath,
      "-vf", "scale=320:180:force_original_aspect_ratio=increase,crop=320:180",
      "-frames:v", "1",
      "-q:v", "4",
      thumbPath,
    ]);
    return {
      thumbPath,
      thumbUrl: pathToFileURL(thumbPath).href,
    };
  }

  enrichItem(item) {
    const standaloneExists = Boolean(item.standalonePath && fs.existsSync(item.standalonePath));
    const sourceExists = Boolean(item.sourcePath && fs.existsSync(item.sourcePath));
    const effectivePath = standaloneExists ? item.standalonePath : item.sourcePath;
    const effectiveStart = standaloneExists ? 0 : item.start;
    const thumbExists = Boolean(item.thumbPath && fs.existsSync(item.thumbPath));
    return {
      ...item,
      available: standaloneExists || sourceExists,
      isMaterialized: standaloneExists,
      effectivePath,
      effectiveStart,
      fileUrl: effectivePath && fs.existsSync(effectivePath) ? pathToFileURL(effectivePath).href : null,
      thumbUrl: thumbExists ? pathToFileURL(item.thumbPath).href : null,
    };
  }

  listItems() {
    const catalog = this.readCatalog();
    return catalog.items
      .map((item) => this.enrichItem(item))
      .sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || (b.createdAt || 0) - (a.createdAt || 0));
  }

  /**
   * Adds one or more separated shots into the persistent Shot Vault.
   * Optionally materializes them as standalone MP4 files immediately.
   */
  async saveShots(shots, options = {}) {
    const catalog = this.readCatalog();
    const materialize = Boolean(options.materialize);
    const saved = [];

    for (const raw of shots) {
      if (!raw || typeof raw.sourcePath !== "string" || !fs.existsSync(raw.sourcePath)) continue;
      const start = Math.max(0, Number(raw.start) || 0);
      const duration = Math.max(0.4, Number(raw.duration) || 1);
      const sourceDuration = Math.max(start + duration, Number(raw.sourceDuration) || start + duration);

      // Deduplicate if same source + nearly identical range already saved
      const existing = catalog.items.find(
        (item) =>
          item.sourcePath === raw.sourcePath &&
          Math.abs(item.start - start) < 0.25 &&
          Math.abs(item.duration - duration) < 0.25,
      );

      const id = existing ? existing.id : `shot_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
      let thumbPath = existing ? existing.thumbPath : null;
      if (!thumbPath || !fs.existsSync(thumbPath)) {
        try {
          const thumbTime = Number.isFinite(raw.thumbTime) ? raw.thumbTime : start + duration * 0.35;
          const res = await this.generateThumbnail(raw.sourcePath, thumbTime, id);
          thumbPath = res.thumbPath;
        } catch {
          thumbPath = null;
        }
      }

      let standalonePath = existing ? existing.standalonePath : null;
      if (materialize && (!standalonePath || !fs.existsSync(standalonePath))) {
        try {
          standalonePath = await this.extractStandaloneTake({
            sourcePath: raw.sourcePath,
            start,
            duration,
            hasAudio: raw.hasAudio !== false,
            fileName: `${sanitizeFileSegment(raw.sourceVideoName || path.parse(raw.sourcePath).name)}_${sanitizeFileSegment(raw.sceneGroup || "cena")}_${id.slice(-5)}.mp4`,
          });
        } catch {
          standalonePath = existing ? existing.standalonePath : null;
        }
      }

      const record = {
        id,
        title: raw.title || `${raw.sceneGroup || "Cena"} · ${path.parse(raw.sourcePath).name}`,
        sourceVideoName: raw.sourceVideoName || path.basename(raw.sourcePath),
        sourcePath: raw.sourcePath,
        standalonePath,
        thumbPath,
        start: Number(start.toFixed(2)),
        duration: Number(duration.toFixed(2)),
        sourceDuration: Number(sourceDuration.toFixed(2)),
        width: Number(raw.width) || 1280,
        height: Number(raw.height) || 720,
        fps: Number(raw.fps) || 30,
        hasAudio: raw.hasAudio !== false,
        sceneGroup: raw.sceneGroup || "Cena A",
        motionLabel: raw.motionLabel || "estático",
        lighting: raw.lighting || "Neutro",
        qualityScore: Number(raw.qualityScore) || 75,
        cutTypeIn: raw.cutTypeIn || "start",
        cutTypeOut: raw.cutTypeOut || "end",
        projectOrigin: raw.projectOrigin || options.projectOrigin || "Avulso",
        tags: Array.isArray(raw.tags) ? raw.tags : [],
        favorite: existing ? Boolean(existing.favorite) : Boolean(raw.favorite),
        createdAt: existing ? existing.createdAt : Date.now(),
        updatedAt: Date.now(),
      };

      if (existing) {
        const idx = catalog.items.indexOf(existing);
        catalog.items[idx] = record;
      } else {
        catalog.items.unshift(record);
      }
      saved.push(this.enrichItem(record));
    }

    this.writeCatalog(catalog);
    return saved;
  }

  /**
   * Cuts a clean, frame-accurate standalone MP4 clip for permanent reuse.
   */
  async extractStandaloneTake({ sourcePath, start, duration, hasAudio = true, outputPath = null, fileName = null }) {
    this.ensureDirs();
    const targetPath = outputPath || path.join(this.takesDir, fileName || `take_${Date.now()}.mp4`);
    const tmpPath = path.join(
      path.dirname(targetPath),
      `.${path.basename(targetPath)}.clipforge-${process.pid}-${Date.now()}.tmp.mp4`,
    );

    const args = [
      "-y", "-hide_banner", "-loglevel", "error",
      "-ss", Math.max(0, Number(start) || 0).toFixed(3),
      "-i", sourcePath,
      "-t", Math.max(0.4, Number(duration) || 1).toFixed(3),
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
      "-pix_fmt", "yuv420p",
    ];
    if (hasAudio) {
      args.push("-c:a", "aac", "-b:a", "192k", "-ar", "44100");
    } else {
      args.push("-an");
    }
    args.push("-movflags", "+faststart", tmpPath);

    try {
      await run("ffmpeg", args);
      if (fs.existsSync(targetPath)) fs.copyFileSync(tmpPath, targetPath);
      else fs.renameSync(tmpPath, targetPath);
    } finally {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    }
    return targetPath;
  }

  async materializeItem(id, customOutputPath = null) {
    const catalog = this.readCatalog();
    const item = catalog.items.find((entry) => entry.id === id);
    if (!item) throw new Error("Take não encontrado no Cofre de Cenas.");
    if (!fs.existsSync(item.sourcePath)) {
      if (item.standalonePath && fs.existsSync(item.standalonePath)) {
        if (customOutputPath) {
          fs.copyFileSync(item.standalonePath, customOutputPath);
          return { item: this.enrichItem(item), filePath: customOutputPath };
        }
        return { item: this.enrichItem(item), filePath: item.standalonePath };
      }
      throw new Error("O vídeo de origem deste take não está mais disponível no disco.");
    }

    const fileName = `${sanitizeFileSegment(item.title)}_${item.id.slice(-5)}.mp4`;
    const filePath = await this.extractStandaloneTake({
      sourcePath: item.sourcePath,
      start: item.start,
      duration: item.duration,
      hasAudio: item.hasAudio,
      outputPath: customOutputPath,
      fileName,
    });

    if (!customOutputPath) {
      item.standalonePath = filePath;
      item.updatedAt = Date.now();
      this.writeCatalog(catalog);
    }
    return { item: this.enrichItem(item), filePath };
  }

  updateItem(id, patch) {
    const catalog = this.readCatalog();
    const item = catalog.items.find((entry) => entry.id === id);
    if (!item) throw new Error("Take não encontrado no Cofre de Cenas.");

    if (typeof patch.title === "string" && patch.title.trim()) item.title = patch.title.trim().slice(0, 80);
    if (typeof patch.favorite === "boolean") item.favorite = patch.favorite;
    if (typeof patch.sceneGroup === "string" && patch.sceneGroup.trim()) item.sceneGroup = patch.sceneGroup.trim().slice(0, 32);
    if (Array.isArray(patch.tags)) {
      item.tags = patch.tags
        .map((t) => String(t).trim())
        .filter(Boolean)
        .slice(0, 10);
    }
    item.updatedAt = Date.now();
    this.writeCatalog(catalog);
    return this.enrichItem(item);
  }

  deleteItem(id) {
    const catalog = this.readCatalog();
    const index = catalog.items.findIndex((entry) => entry.id === id);
    if (index === -1) return { deleted: false };
    const [removed] = catalog.items.splice(index, 1);
    this.writeCatalog(catalog);

    if (removed.thumbPath && fs.existsSync(removed.thumbPath)) {
      try { fs.unlinkSync(removed.thumbPath); } catch {}
    }
    if (removed.standalonePath && removed.standalonePath.startsWith(this.takesDir) && fs.existsSync(removed.standalonePath)) {
      try { fs.unlinkSync(removed.standalonePath); } catch {}
    }
    return { deleted: true };
  }

  clearVault() {
    const catalog = this.readCatalog();
    for (const item of catalog.items) {
      if (item.thumbPath && fs.existsSync(item.thumbPath)) {
        try { fs.unlinkSync(item.thumbPath); } catch {}
      }
      if (item.standalonePath && item.standalonePath.startsWith(this.takesDir) && fs.existsSync(item.standalonePath)) {
        try { fs.unlinkSync(item.standalonePath); } catch {}
      }
    }
    this.writeCatalog({ version: 1, items: [] });
    return { cleared: true };
  }
}

module.exports = { ShotVaultStore, sanitizeFileSegment };
