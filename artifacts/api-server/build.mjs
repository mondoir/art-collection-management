import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import esbuildPluginPino from "esbuild-plugin-pino";
import { rm } from "node:fs/promises";
import fs from "node:fs";

globalThis.require = createRequire(import.meta.url);

const artifactDir = path.dirname(fileURLToPath(import.meta.url));

async function buildAll() {
  const distDir = path.resolve(artifactDir, "dist");
  await rm(distDir, { recursive: true, force: true });
  const isProdBuild = process.env["NODE_ENV"] === "production";

  const versionFile = path.resolve(artifactDir, "../../VERSION");
  const appVersion =
    process.env["MONDOIR_CM_VERSION"]?.trim() ||
    (fs.existsSync(versionFile) ? fs.readFileSync(versionFile, "utf8").trim() : "");
  if (!appVersion) {
    throw new Error(`VERSION file is missing or empty at ${versionFile} and MONDOIR_CM_VERSION is not set.`);
  }

  await esbuild({
    entryPoints: [path.resolve(artifactDir, "src/index.ts")],
    platform: "node",
    bundle: true,
    format: "esm",
    outdir: distDir,
    outExtension: { ".js": ".mjs" },
    logLevel: "info",
    define: {
      __MONDOIR_APP_VERSION__: JSON.stringify(appVersion),
      __MONDOIR_PRODUCTION_BUILD__: JSON.stringify(isProdBuild),
      __MONDOIR_CUSTOMER_BUILD__: JSON.stringify(true),
    },
    external: ["*.node", "sharp", "pg-native"],
    sourcemap: "linked",
    plugins: [esbuildPluginPino({ transports: ["pino-pretty"] })],
    banner: {
      js: `import { createRequire as __bannerCrReq } from 'node:module';
import __bannerPath from 'node:path';
import __bannerUrl from 'node:url';

globalThis.require = __bannerCrReq(import.meta.url);
globalThis.__filename = __bannerUrl.fileURLToPath(import.meta.url);
globalThis.__dirname = __bannerPath.dirname(globalThis.__filename);`,
    },
  });
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
