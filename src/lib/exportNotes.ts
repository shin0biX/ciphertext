import { normalizeFolder } from './folders';
import type { NoteTab } from './types';

function makeCrcTable(): Uint32Array {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
}

const CRC_TABLE = makeCrcTable();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Turns a note title into a safe Markdown filename ending in ".md". */
export function safeNoteFilename(title: string, fallback = 'untitled'): string {
  const cleaned = title
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\- ]+|[.\- ]+$/g, '')
    .slice(0, 80)
    .trim();
  return `${cleaned || fallback}.md`;
}

/** Sanitizes a folder path for use inside a ZIP file on all operating systems. */
export function safeFolderPath(folder: string): string {
  const normalized = normalizeFolder(folder);
  if (!normalized) return '';
  const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
  return normalized
    .split('/')
    .map((segment) => {
      let cleaned = segment
        .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
        .replace(/\s+/g, ' ')
        .replace(/^[.\- ]+|[.\- ]+$/g, '')
        .slice(0, 80)
        .trim();
      if (!cleaned) cleaned = 'Folder';
      if (reserved.test(cleaned)) cleaned = `_${cleaned}`;
      return cleaned;
    })
    .join('/');
}

function uniqueEntryName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const stem = name.replace(/\.md$/i, '');
  let counter = 2;
  while (used.has(`${stem}-${counter}.md`)) counter++;
  const next = `${stem}-${counter}.md`;
  used.add(next);
  return next;
}

function writeU16(view: DataView, offset: number, value: number): void {
  view.setUint16(offset, value & 0xffff, true);
}

function writeU32(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value >>> 0, true);
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

/** Builds a standard uncompressed (.zip, method 0) archive. */
export function buildZip(entries: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const now = new Date();
  const dosTime =
    ((now.getHours() & 31) << 11) |
    ((now.getMinutes() & 63) << 5) |
    (Math.floor(now.getSeconds() / 2) & 31);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 127) << 9) |
    (((now.getMonth() + 1) & 15) << 5) |
    (now.getDate() & 31);

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.data;
    const crc = crc32(data);

    const local = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(local.buffer);
    writeU32(localView, 0, 0x04034b50);
    writeU16(localView, 4, 20);
    writeU16(localView, 6, 0x0800);
    writeU16(localView, 8, 0);
    writeU16(localView, 10, dosTime);
    writeU16(localView, 12, dosDate);
    writeU32(localView, 14, crc);
    writeU32(localView, 18, data.length);
    writeU32(localView, 22, data.length);
    writeU16(localView, 26, nameBytes.length);
    writeU16(localView, 28, 0);
    local.set(nameBytes, 30);

    localParts.push(local, data);

    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    writeU32(centralView, 0, 0x02014b50);
    writeU16(centralView, 4, 20);
    writeU16(centralView, 6, 20);
    writeU16(centralView, 8, 0x0800);
    writeU16(centralView, 10, 0);
    writeU16(centralView, 12, dosTime);
    writeU16(centralView, 14, dosDate);
    writeU32(centralView, 16, crc);
    writeU32(centralView, 20, data.length);
    writeU32(centralView, 24, data.length);
    writeU16(centralView, 28, nameBytes.length);
    writeU16(centralView, 30, 0);
    writeU16(centralView, 32, 0);
    writeU16(centralView, 34, 0);
    writeU16(centralView, 36, 0);
    writeU32(centralView, 38, 0);
    writeU32(centralView, 42, offset);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length + data.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  writeU32(endView, 0, 0x06054b50);
  writeU16(endView, 4, 0);
  writeU16(endView, 6, 0);
  writeU16(endView, 8, entries.length);
  writeU16(endView, 10, entries.length);
  writeU32(endView, 12, centralSize);
  writeU32(endView, 16, offset);
  writeU16(endView, 20, 0);

  const parts = [...localParts, ...centralParts, end];
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const result = new Uint8Array(total);
  let cursor = 0;
  for (const part of parts) {
    result.set(part, cursor);
    cursor += part.length;
  }
  return result;
}

/** Builds a .zip archive with one .md file per note, grouped by folder. */
export function buildNotesZip(tabs: NoteTab[]): Uint8Array {
  const encoder = new TextEncoder();
  const usedRoot = new Set<string>();
  const entries: ZipEntry[] = [];
  const folderUsed = new Map<string, Set<string>>();

  for (const tab of tabs) {
    const folder = normalizeFolder(tab.folder);
    const used = folder ? folderUsed.get(folder) ?? new Set<string>() : usedRoot;
    if (folder) folderUsed.set(folder, used);
    const name = uniqueEntryName(safeNoteFilename(tab.title || 'Untitled'), used);
    entries.push({
      name: folder ? `${safeFolderPath(folder)}/${name}` : name,
      data: encoder.encode(tab.content),
    });
  }

  return buildZip(entries);
}
