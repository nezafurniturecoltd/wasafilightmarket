import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { imageFileExists } from "../src/storage.js";

test("image availability reports existing files and ignores missing or invalid paths", async () => {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "wasafi-storage-files-"));
  try {
    await mkdir(path.join(temporaryRoot, "products"), { recursive: true });
    await writeFile(path.join(temporaryRoot, "products", "photo.jpg"), "photo");

    assert.equal(await imageFileExists(temporaryRoot, "products/photo.jpg"), true);
    assert.equal(await imageFileExists(temporaryRoot, "products/missing.jpg"), false);
    assert.equal(await imageFileExists(temporaryRoot, "../outside.jpg"), false);
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("legacy uploads migrate once into a configured persistent root", async () => {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "wasafi-storage-"));
  const appRoot = path.join(temporaryRoot, "app");
  const volumeRoot = path.join(temporaryRoot, "volume");
  const originalWorkingDirectory = process.cwd();
  const originalStorageRoot = process.env.WASAFI_STORAGE_ROOT;

  try {
    await mkdir(path.join(appRoot, "media_uploads", "products", "item"), { recursive: true });
    await mkdir(path.join(appRoot, "private_uploads", "seller-profiles", "seller"), { recursive: true });
    await writeFile(path.join(appRoot, "media_uploads", "products", "item", "photo.jpg"), "public photo");
    await writeFile(path.join(appRoot, "private_uploads", "seller-profiles", "seller", "photo.png"), "private photo");
    process.chdir(appRoot);
    process.env.WASAFI_STORAGE_ROOT = volumeRoot;

    const storageUrl = new URL("../src/storage.js", import.meta.url);
    storageUrl.searchParams.set("test", String(Date.now()));
    const { migrateLegacyUploads } = await import(storageUrl.href);

    assert.equal(await migrateLegacyUploads(), true);
    assert.equal(
      await readFile(path.join(volumeRoot, "media_uploads", "products", "item", "photo.jpg"), "utf8"),
      "public photo"
    );
    assert.equal(
      await readFile(path.join(volumeRoot, "private_uploads", "seller-profiles", "seller", "photo.png"), "utf8"),
      "private photo"
    );

    await rm(path.join(volumeRoot, "media_uploads", "products", "item", "photo.jpg"));
    assert.equal(await migrateLegacyUploads(), false);
    await assert.rejects(readFile(path.join(volumeRoot, "media_uploads", "products", "item", "photo.jpg")));
  } finally {
    process.chdir(originalWorkingDirectory);
    if (originalStorageRoot === undefined) delete process.env.WASAFI_STORAGE_ROOT;
    else process.env.WASAFI_STORAGE_ROOT = originalStorageRoot;
    await rm(temporaryRoot, { recursive: true, force: true });
  }
});
