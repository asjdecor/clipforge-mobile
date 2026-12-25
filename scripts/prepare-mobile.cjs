const fs = require("node:fs");
const path = require("node:path");

const source = path.join(__dirname, "..", "node_modules", "@ffmpeg", "core", "dist", "esm");
const target = path.join(__dirname, "..", "mobile", "public", "ffmpeg");
const required = ["ffmpeg-core.js", "ffmpeg-core.wasm"];

for (const file of required) {
  const sourcePath = path.join(source, file);
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Arquivo necessário do FFmpeg não encontrado: ${sourcePath}`);
  }
}

fs.mkdirSync(target, { recursive: true });
for (const file of required) {
  fs.copyFileSync(path.join(source, file), path.join(target, file));
}
