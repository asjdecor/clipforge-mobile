const { defineConfig } = require("vite");

module.exports = defineConfig({
  root: "mobile",
  base: "/clipforge-mobile/",
  publicDir: "public",
  build: {
    outDir: "../dist/mobile",
    emptyOutDir: true,
    target: "es2022",
  },
});
