import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { Deflate, GZheader, Z_OK, zlibDeflateSetHeader } from "pako";
import type { PluginManifest } from "../src/index.ts";
import { archivedPackageJson } from "./package-metadata.ts";
import {
  MAX_PLUGIN_ENTRYPOINT_BYTES, MAX_PLUGIN_PACKAGE_BYTES, executableEntrypoints,
  readPluginProject, resolveSdkRoot, sdkVersion,
} from "./project.ts";
import { readTar, writeTar, type TarFile } from "./tarball.ts";

// Room for the headers, padding, and end of an archive whose files reach the package limit.
const MAX_TAR_BYTES = MAX_PLUGIN_PACKAGE_BYTES + 1024 * 1024;

export interface PluginArchive {
  bytes: Buffer;
  sha256: string;
  sizeBytes: number;
}

/** Files shipped in every plugin archive, in archive order. */
export function pluginPackagePaths(manifest: PluginManifest): string[] {
  return [
    ...executableEntrypoints(manifest),
    ...(manifest.legal ?? []),
    manifest.documentation,
    manifest.icon,
    "plugin.json",
    "package.json",
  ];
}

/** Writes a reproducible archive: fixed modes, no timestamps, LF text, portable gzip. */
export async function writePluginArchive(
  directory: string,
  destination: string,
): Promise<PluginArchive> {
  const { root, manifest, packageJson } = readPluginProject(directory);
  const packageText = archivedPackageJson(packageJson, sdkVersion(resolveSdkRoot(root)));
  const files: TarFile[] = [];
  let expandedBytes = 0;
  for (const path of pluginPackagePaths(manifest)) {
    let source: Buffer;
    if (path === "package.json") {
      source = Buffer.from(packageText);
    } else {
      const sourcePath = join(root, path);
      const stat = lstatSync(sourcePath);
      if (!stat.isFile() || stat.size > MAX_PLUGIN_PACKAGE_BYTES) {
        throw new Error(`Plugin package input must be a bounded regular file: ${path}`);
      }
      source = readFileSync(sourcePath);
    }
    const text = path !== manifest.icon || path.endsWith(".svg");
    const content = text ? Buffer.from(source.toString("utf8").replace(/\r\n/g, "\n")) : source;
    expandedBytes += content.length;
    if (expandedBytes > MAX_PLUGIN_PACKAGE_BYTES) {
      throw new Error(`${manifest.id}@${manifest.version} exceeds the 25 MB expanded package limit.`);
    }
    files.push({ path, content });
  }
  const bytes = gzipPluginArchive(writeTar(files));
  if (bytes.length > MAX_PLUGIN_PACKAGE_BYTES) {
    throw new Error(`${manifest.id}@${manifest.version} exceeds the 25 MB plugin package limit.`);
  }
  verifyArchiveBytes(bytes, manifest);
  mkdirSync(dirname(destination), { recursive: true });
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, bytes, { flag: "wx" });
    renameSync(temporary, destination);
  } finally {
    rmSync(temporary, { force: true });
  }
  return {
    bytes,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    sizeBytes: bytes.length,
  };
}

export function gzipPluginArchive(bytes: Uint8Array): Buffer {
  // Keep the established DEFLATE bytes and portable gzip header across Pako releases.
  const compressor = new Deflate({
    gzip: true,
    level: 6,
    legacyHash: true,
    memLevel: 8,
    windowBits: 15,
    strategy: 0,
  });
  compressor.onStart = (stream) => {
    const header = new GZheader();
    header.os = 0xff;
    header.time = 0;
    const status = zlibDeflateSetHeader(stream, header);
    if (status !== Z_OK) throw new Error(`Plugin archive gzip header setup failed: ${status}`);
  };
  if (!compressor.push(bytes, true) || compressor.err !== 0) {
    throw new Error(`Plugin archive compression failed: ${compressor.msg}`);
  }
  return Buffer.from(compressor.result);
}

/** Rejects unexpected, duplicate, non-file, or oversized archive entries. */
export async function verifyArchiveEntries(path: string, manifest: PluginManifest): Promise<void> {
  verifyArchiveBytes(readFileSync(path), manifest);
}

function verifyArchiveBytes(bytes: Uint8Array, manifest: PluginManifest): void {
  const expected = new Set(pluginPackagePaths(manifest));
  const executables = new Set(executableEntrypoints(manifest));
  const seen = new Set<string>();
  let expanded = 0;
  for (const { path, content } of readTar(gunzipSync(bytes, { maxOutputLength: MAX_TAR_BYTES }))) {
    if (!expected.has(path) || seen.has(path)) {
      throw new Error(`Plugin archive has an unexpected, duplicate, or unsafe entry: ${path}`);
    }
    seen.add(path);
    expanded += content.length;
    if (expanded > MAX_PLUGIN_PACKAGE_BYTES ||
      (executables.has(path) && content.length > MAX_PLUGIN_ENTRYPOINT_BYTES)) {
      throw new Error("Plugin archive exceeds expanded size limits.");
    }
  }
  for (const name of expected) {
    if (!seen.has(name)) throw new Error(`Plugin archive is missing ${name}.`);
  }
}
