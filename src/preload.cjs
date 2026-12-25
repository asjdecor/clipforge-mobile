const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("clipforge", {
  pickVideos: () => ipcRenderer.invoke("media:pick-video"),
  pickAudio: () => ipcRenderer.invoke("media:pick-audio"),
  pickImage: () => ipcRenderer.invoke("media:pick-image"),
  getEffectsPresets: () => ipcRenderer.invoke("effects:presets"),
  getDroppedFilePath: (file) => webUtils.getPathForFile(file),
  inspect: (filePath) => ipcRenderer.invoke("media:inspect", filePath),
  generateThumbnail: (filePath, timestamp) =>
    ipcRenderer.invoke("media:thumbnail", { filePath, timestamp }),
  extractAudio: (filePath) => ipcRenderer.invoke("media:extract-audio", filePath),

  // AI Vision, Scene/Camera Cut Detection & Perfect Join Engine
  detectScenes: (payload) => ipcRenderer.invoke("media:scenes", payload),
  analyzeContinuity: (payload) => ipcRenderer.invoke("media:continuity", payload),
  optimizeOrder: (clips) => ipcRenderer.invoke("media:optimize-order", clips),
  detectBeats: (filePath) => ipcRenderer.invoke("media:beats", filePath),
  analyzeLipSync: (payload) => ipcRenderer.invoke("media:lip-sync", payload),

  // Reusable Shot Vault ("Cofre de Cenas")
  listVault: () => ipcRenderer.invoke("vault:list"),
  saveShotsToVault: (payload) => ipcRenderer.invoke("vault:save-shots", payload),
  materializeVaultShot: (id, choosePath = false) =>
    ipcRenderer.invoke("vault:materialize", { id, choosePath }),
  exportShotsToFolder: (shots, prefix) =>
    ipcRenderer.invoke("vault:export-folder", { shots, prefix }),
  updateVaultShot: (id, patch) => ipcRenderer.invoke("vault:update", { id, patch }),
  deleteVaultShot: (id) => ipcRenderer.invoke("vault:delete", id),
  openVaultFolder: () => ipcRenderer.invoke("vault:open-folder"),

  // Viral Clipper, Virality Score, Auto Jump-Cut, Local Whisper PCM & Animated Captions
  detectViralClips: (payload) => ipcRenderer.invoke("viral:detect", payload),
  detectAutoJumpCuts: (payload) => ipcRenderer.invoke("viral:jumpcut", payload),
  extractAudioPcm16k: (payload) => ipcRenderer.invoke("viral:extract-pcm", payload),
  syncTextToAudio: (payload) => ipcRenderer.invoke("viral:sync-text", payload),
  generateSocialMetadata: (payload) => ipcRenderer.invoke("viral:metadata", payload),
  exportSrt: (payload) => ipcRenderer.invoke("captions:export-srt", payload),
  batchExportViralClips: (payload) => ipcRenderer.invoke("viral:batch-export", payload),

  // Fish-Audio-Style Voice AI Studio (TTS, Emotion Tags, 10s Voice Cloning, Audio Save)
  getVoiceCatalog: () => ipcRenderer.invoke("voice:catalog"),
  pickVoiceSample: () => ipcRenderer.invoke("voice:pick-sample"),
  createVoiceClone: (payload) => ipcRenderer.invoke("voice:clone-create", payload),
  deleteVoiceClone: (id) => ipcRenderer.invoke("voice:clone-delete", id),
  synthesizeVoice: (payload) => ipcRenderer.invoke("voice:synthesize", payload),
  saveVoiceFile: (payload) => ipcRenderer.invoke("voice:save-file", payload),

  // Project Save / Load
  saveProject: (projectData) => ipcRenderer.invoke("project:save", projectData),
  loadProject: () => ipcRenderer.invoke("project:load"),

  // Export & System Capabilities
  getSystemCapabilities: () => ipcRenderer.invoke("system:capabilities"),
  saveSnapshot: (payload) => ipcRenderer.invoke("media:save-snapshot", payload),
  exportVideo: (project) => ipcRenderer.invoke("media:export", project),
  cancelExport: () => ipcRenderer.invoke("media:export-cancel"),
  onExportProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on("media:export-progress", listener);
    return () => ipcRenderer.removeListener("media:export-progress", listener);
  },
});
