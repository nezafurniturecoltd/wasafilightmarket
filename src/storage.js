import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { access, cp, mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

// Set WASAFI_STORAGE_ROOT to a persistent mount (for example, /data on Wasmer).
const wasmerVolumeRoot = "/data";
const defaultStorageRoot = process.platform !== "win32" && existsSync(wasmerVolumeRoot)
  ? wasmerVolumeRoot
  : process.cwd();
const STORAGE_ROOT = path.resolve(process.env.WASAFI_STORAGE_ROOT || defaultStorageRoot);
const LEGACY_UPLOADS_MARKER = path.join(STORAGE_ROOT, ".legacy-uploads-migrated");
// Public images (products, avatars) are served through /media/... with checks.
export const PUBLIC_MEDIA_ROOT = path.join(STORAGE_ROOT, "media_uploads");
// Private files (seller verification photos) are only served to admins/owner.
export const PRIVATE_ROOT = path.join(STORAGE_ROOT, "private_uploads");

export const MIME_BY_EXT = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

export async function migrateLegacyUploads() {
  console.info(`WasaFi upload storage root: ${STORAGE_ROOT}`);
  if (STORAGE_ROOT === path.resolve(process.cwd())) {
    console.warn("App-local uploads may not persist across deployments; configure WASAFI_STORAGE_ROOT to use a persistent volume.");
    return false;
  }

  await mkdir(STORAGE_ROOT, { recursive: true });
  try {
    await access(LEGACY_UPLOADS_MARKER);
    return false;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  const legacyRoot = process.cwd();
  for (const directory of ["media_uploads", "private_uploads"]) {
    try {
      await cp(path.join(legacyRoot, directory), path.join(STORAGE_ROOT, directory), {
        recursive: true,
        force: false,
        errorOnExist: false,
      });
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }

  try {
    await writeFile(LEGACY_UPLOADS_MARKER, "complete\n", { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  return true;
}

export function detectImage(buf) {
  if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: "jpg" };
  if (buf.length > 12 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: "png" };
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return { ext: "webp" };
  return null;
}

/** Absolute path only if it stays inside root; otherwise null. */
export function resolveInside(root, relativePath) {
  const parts = String(relativePath).split("/");
  const valid = parts.every((p) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(p) && !p.includes(".."));
  if (!parts.length || !valid) return null;
  const base = path.resolve(root);
  const abs = path.resolve(base, ...parts);
  return abs.startsWith(base + path.sep) ? abs : null;
}

export async function imageFileExists(root, relativePath) {
  const abs = resolveInside(root, relativePath);
  if (!abs) return false;
  try {
    await access(abs);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

/** Checks the real file signature (not the browser-supplied type) then saves. */
export async function saveImage(root, dir, buffer, maxBytes) {
  if (buffer.length > maxBytes) return { ok: false, reason: "too_large" };
  const type = detectImage(buffer);
  if (!type) return { ok: false, reason: "invalid_type" };
  const relativePath = `${dir}/${randomUUID()}.${type.ext}`;
  const abs = resolveInside(root, relativePath);
  if (!abs) return { ok: false, reason: "invalid_type" };
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, buffer, { flag: "wx" });
  return { ok: true, relativePath };
}

export async function deleteFile(root, relativePath) {
  const abs = resolveInside(root, relativePath);
  if (abs) await unlink(abs).catch(() => {});
}

export function mediaUrl(storagePath) {
  if (!storagePath) return null;
  if (/^https?:\/\//i.test(storagePath) || storagePath.startsWith("/")) return storagePath;
  return "/media/" + storagePath.split("/").map(encodeURIComponent).join("/");
}
