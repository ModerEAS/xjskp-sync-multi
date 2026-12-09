import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

import { CRYPTO_KEY } from "./sync-static-config-constants.mjs";

// 纯解析层：加解密/摘要与 zip、tar 解包，不做网络请求。
function xorAll(code, key = CRYPTO_KEY) {
  for (let i = 0; i < key.length; i += 1) code ^= key.charCodeAt(i);
  return code;
}

function xorRev(code, key = CRYPTO_KEY) {
  for (let i = key.length - 1; i >= 0; i -= 1) code ^= key.charCodeAt(i);
  return code;
}

export function en(text, key = CRYPTO_KEY) {
  return JSON.stringify(Array.from(text, (ch) => xorAll(ch.charCodeAt(0), key)));
}

export function de(text, key = CRYPTO_KEY) {
  return JSON.parse(text).map((n) => String.fromCharCode(xorRev(n, key))).join("");
}

export function md5(text) {
  return crypto.createHash("md5").update(text).digest("hex");
}

export function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function safeExtractPath(rootDir, entryName) {
  const normalized = String(entryName || "").replace(/\\/g, "/");
  if (!normalized || normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error(`Unsafe archive path: ${entryName}`);
  }
  const parts = normalized.split("/").filter(Boolean);
  if (parts.includes("..")) throw new Error(`Unsafe archive path: ${entryName}`);
  const root = path.resolve(rootDir);
  const target = path.resolve(root, ...parts);
  const rel = path.relative(root, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error(`Unsafe archive path: ${entryName}`);
  return target;
}

function findZipEndOfCentralDirectory(buffer) {
  const minOffset = Math.max(0, buffer.length - 22 - 0xffff);
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) return i;
  }
  throw new Error("Cannot find ZIP end of central directory");
}

function readZipEntries(buffer) {
  const eocd = findZipEndOfCentralDirectory(buffer);
  const entryCount = buffer.readUInt16LE(eocd + 10);
  const centralDirSize = buffer.readUInt32LE(eocd + 12);
  const centralDirOffset = buffer.readUInt32LE(eocd + 16);
  if (centralDirOffset + centralDirSize > buffer.length) throw new Error("ZIP central directory is outside package");
  const entries = [];
  let pos = centralDirOffset;
  for (let i = 0; i < entryCount; i += 1) {
    if (buffer.readUInt32LE(pos) !== 0x02014b50) throw new Error(`Invalid ZIP central directory header at ${pos}`);
    const method = buffer.readUInt16LE(pos + 10);
    const compressedSize = buffer.readUInt32LE(pos + 20);
    const uncompressedSize = buffer.readUInt32LE(pos + 24);
    const nameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localHeaderOffset = buffer.readUInt32LE(pos + 42);
    const name = buffer.slice(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;
    if (!name || name.endsWith("/")) continue;
    if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) throw new Error(`Invalid ZIP local header for ${name}`);
    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) throw new Error(`ZIP entry data outside package: ${name}`);
    const compressed = buffer.slice(dataStart, dataEnd);
    let data;
    if (method === 0) data = compressed;
    else if (method === 8) data = zlib.inflateRawSync(compressed);
    else throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);
    if (uncompressedSize !== 0xffffffff && data.length !== uncompressedSize) {
      throw new Error(`ZIP entry size mismatch for ${name}: ${data.length} != ${uncompressedSize}`);
    }
    entries.push({ name, data });
  }
  return entries;
}

export function extractZipBuffer(buffer, destDir) {
  const entries = readZipEntries(buffer);
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of entries) {
    const target = safeExtractPath(destDir, entry.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, entry.data);
  }
  return entries.map((entry) => entry.name);
}

function readTarString(buffer, start, length) {
  const end = buffer.indexOf(0, start);
  const actualEnd = end >= start && end < start + length ? end : start + length;
  return buffer.slice(start, actualEnd).toString("utf8").trim();
}

function readTarOctal(buffer, start, length) {
  const text = buffer.slice(start, start + length).toString("ascii").replace(/\0/g, "").trim();
  if (!text) return 0;
  return Number.parseInt(text, 8) || 0;
}

export function extractTarBuffer(buffer, destDir) {
  const files = [];
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  for (let pos = 0; pos + 512 <= buffer.length;) {
    const header = buffer.slice(pos, pos + 512);
    if (header.every((value) => value === 0)) break;
    const name = readTarString(buffer, pos, 100);
    const prefix = readTarString(buffer, pos + 345, 155);
    const fullName = prefix ? `${prefix}/${name}` : name;
    const size = readTarOctal(buffer, pos + 124, 12);
    const typeFlag = String.fromCharCode(buffer[pos + 156] || 0);
    const dataStart = pos + 512;
    const dataEnd = dataStart + size;
    if (dataEnd > buffer.length) throw new Error(`TAR entry data outside package: ${fullName}`);
    if (fullName && typeFlag !== "5") {
      const target = safeExtractPath(destDir, fullName);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, buffer.slice(dataStart, dataEnd));
      files.push(fullName);
    } else if (fullName) {
      fs.mkdirSync(safeExtractPath(destDir, fullName), { recursive: true });
    }
    pos = dataStart + Math.ceil(size / 512) * 512;
  }
  return files;
}
