import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const cacheDir = path.join(process.cwd(), "cache");

export function normalizeCacheText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function readJson(fileName) {
  try {
    const content = await readFile(path.join(cacheDir, fileName), "utf8");
    return JSON.parse(content);
  } catch {
    return {};
  }
}

async function writeJson(fileName, data) {
  await mkdir(cacheDir, { recursive: true });
  await writeFile(path.join(cacheDir, fileName), `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

export async function getCachedValue(fileName, key) {
  const data = await readJson(fileName);
  return data[key] || null;
}

export async function setCachedValue(fileName, key, value) {
  const data = await readJson(fileName);
  data[key] = {
    cachedAt: new Date().toISOString(),
    value
  };
  await writeJson(fileName, data);
}

export function verificationCacheKey(videoId, claimText) {
  return `${videoId}:${normalizeCacheText(claimText)}`;
}

export function sourceSearchCacheKey(claimText) {
  return normalizeCacheText(claimText);
}

