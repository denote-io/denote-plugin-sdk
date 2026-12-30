// @vitest-environment node
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { create, list } from "tar";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readTar, writeTar } from "./tarball.ts";

const FILES = [
  { path: "dist/index.js", content: Buffer.from("export default {};\n") },
  { path: "guide.md", content: Buffer.from("Synthetic 😄 guide\n") },
  { path: "empty.txt", content: Buffer.alloc(0) },
  { path: "one-block.txt", content: Buffer.alloc(512, "a") },
  { path: "over-one-block.txt", content: Buffer.alloc(513, "b") },
  { path: `dist/${"n".repeat(91)}.js`, content: Buffer.alloc(70_000, "c") },
];

describe("tar archives", () => {
  let root: string;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), "denote-sdk-tar-")); });
  afterEach(() => { rmSync(root, { recursive: true, force: true }); });

  it("writes the same bytes as the tar package", async () => {
    for (const { path, content } of FILES) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
      chmodSync(join(root, path), 0o644);
    }
    const file = join(root, "expected.tar");
    await create({ cwd: root, file, portable: true, noMtime: true }, FILES.map(({ path }) => path));
    expect(writeTar(FILES).equals(readFileSync(file))).toBe(true);
  });

  it("is readable by the tar package and by its own reader", async () => {
    const file = join(root, "written.tar");
    writeFileSync(file, writeTar(FILES));
    const listed: [string, number][] = [];
    await list({ file, strict: true, onEntry: (entry) => { listed.push([entry.path, entry.size]); } });
    expect(listed).toEqual(FILES.map(({ path, content }) => [path, content.length]));
    expect(readTar(readFileSync(file)).map(({ path, content }) => [path, Buffer.from(content).toString("hex")]))
      .toEqual(FILES.map(({ path, content }) => [path, content.toString("hex")]));
  });

  it.each(["n".repeat(100), "guidé.md", "guide\0.md", ""])("rejects a path the format cannot hold: %j", (path) => {
    expect(() => writeTar([{ path, content: Buffer.alloc(0) }])).toThrow("must be ASCII and shorter than 100");
  });

  it("rejects damaged headers, truncation, and data after the end", () => {
    const valid = writeTar([{ path: "guide.md", content: Buffer.alloc(600, "a") }]);
    const damaged = Buffer.from(valid);
    damaged[0] ^= 1;
    expect(() => readTar(damaged)).toThrow("damaged header");
    expect(() => readTar(valid.subarray(0, 600))).toThrow("truncated in guide.md");
    expect(() => readTar(valid.subarray(0, 1536))).toThrow("truncated");
    expect(() => readTar(valid.subarray(0, 2048))).toThrow("incomplete end");
    expect(() => readTar(Buffer.alloc(0))).toThrow("truncated");
    expect(() => readTar(Buffer.concat([valid, Buffer.from("x")]))).toThrow("data after it");
  });
});
