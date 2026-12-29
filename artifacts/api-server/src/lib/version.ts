import fs from "node:fs";
import path from "node:path";

declare const __MONDOIR_APP_VERSION__: string | undefined;

function readVersionFromDisk(): string {
  const candidates = [
    path.resolve(process.cwd(), "VERSION"),
    path.resolve(process.cwd(), "../../VERSION"),
    path.resolve("/app/VERSION"),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const val = fs.readFileSync(candidate, "utf8").trim();
        if (val) return val;
      }
    } catch {
      // Try next candidate
    }
  }
  throw new Error("VERSION file is missing or empty and MONDOIR_CM_VERSION is not set.");
}

export const APP_VERSION: string =
  process.env["MONDOIR_CM_VERSION"]?.trim() ||
  (typeof __MONDOIR_APP_VERSION__ !== "undefined" && __MONDOIR_APP_VERSION__ ? __MONDOIR_APP_VERSION__ : "") ||
  readVersionFromDisk();
