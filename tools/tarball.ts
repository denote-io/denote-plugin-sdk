/** A regular file inside an uncompressed ustar archive. */
export interface TarFile {
  path: string;
  content: Uint8Array;
}

const BLOCK_BYTES = 512;
const NAME_BYTES = 100;
const SIZE_DIGITS = 10;
const CHECKSUM_DIGITS = 6;
const CHECKSUM_START = 148;
const CHECKSUM_END = 156;
const REGULAR_FILE = 0x30;

/**
 * Writes regular files as ustar entries with mode 0644 and no owner or time.
 * Published plugin archives depend on these exact bytes.
 */
export function writeTar(files: readonly TarFile[]): Buffer {
  const blocks: Uint8Array[] = [];
  for (const { path, content } of files) {
    blocks.push(fileHeader(path, content.length), content, Buffer.alloc(paddingBytes(content.length)));
  }
  return Buffer.concat([...blocks, Buffer.alloc(2 * BLOCK_BYTES)]);
}

/** Reads ustar regular files, and throws on links, extensions, damage, and truncation. */
export function readTar(bytes: Uint8Array): TarFile[] {
  const tar = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files: TarFile[] = [];
  let offset = 0;
  while (offset + BLOCK_BYTES <= tar.length) {
    const header = tar.subarray(offset, offset + BLOCK_BYTES);
    if (header.every((byte) => byte === 0)) {
      const trailer = tar.subarray(offset);
      if (trailer.length < 2 * BLOCK_BYTES || trailer.some((byte) => byte !== 0)) {
        throw new Error("Tar archive has an incomplete end or data after it.");
      }
      return files;
    }
    if (octal(header, CHECKSUM_START, CHECKSUM_END) !== checksum(header)) {
      throw new Error(`Tar archive has a damaged header at byte ${offset}.`);
    }
    const path = text(header, 0, NAME_BYTES);
    if (header[156] !== REGULAR_FILE || text(header, 257, 263) !== "ustar" || header[345] !== 0) {
      throw new Error(`Tar archive has an unsafe entry: ${path}`);
    }
    const size = octal(header, 124, 136);
    const start = offset + BLOCK_BYTES;
    const end = start + size;
    if (end + paddingBytes(size) > tar.length) throw new Error(`Tar archive is truncated in ${path}.`);
    files.push({ path, content: tar.subarray(start, end) });
    offset = end + paddingBytes(size);
  }
  throw new Error("Tar archive is truncated.");
}

function fileHeader(path: string, size: number): Buffer {
  if (!/^[\x20-\x7e]+$/.test(path) || path.length >= NAME_BYTES) {
    throw new Error(`Plugin archive paths must be ASCII and shorter than ${NAME_BYTES} characters: ${path}`);
  }
  const digits = size.toString(8).padStart(SIZE_DIGITS, "0");
  if (digits.length > SIZE_DIGITS) throw new Error(`Plugin archive file is too large: ${path}`);
  const header = Buffer.alloc(BLOCK_BYTES);
  header.write(path, 0, "latin1");
  header.write("000644 \0", 100, "latin1");
  header.write(`${digits} \0`, 124, "latin1");
  header[156] = REGULAR_FILE;
  header.write("ustar\x0000", 257, "latin1");
  header.write("000000 \0", 329, "latin1");
  header.write("000000 \0", 337, "latin1");
  header.write(`${checksum(header).toString(8).padStart(CHECKSUM_DIGITS, "0")} \0`, CHECKSUM_START, "latin1");
  return header;
}

function checksum(header: Uint8Array): number {
  let sum = 0;
  for (let index = 0; index < BLOCK_BYTES; index += 1) {
    sum += index >= CHECKSUM_START && index < CHECKSUM_END ? 0x20 : header[index];
  }
  return sum;
}

function paddingBytes(size: number): number {
  return (BLOCK_BYTES - (size % BLOCK_BYTES)) % BLOCK_BYTES;
}

function text(header: Buffer, start: number, end: number): string {
  const field = header.toString("latin1", start, end);
  const terminator = field.indexOf("\0");
  return terminator === -1 ? field : field.slice(0, terminator);
}

function octal(header: Buffer, start: number, end: number): number {
  const digits = text(header, start, end).trim();
  if (!/^[0-7]+$/.test(digits)) throw new Error("Tar archive has an invalid number in a header.");
  return Number.parseInt(digits, 8);
}
