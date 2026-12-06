'use strict';

// Builds ../token_bridge_extension.zip (served by GitHub Pages) from this folder.
// Output is deterministic (stored entries, fixed timestamps) so tests/token_bridge_extension.test.js can detect a stale package.

const fs = require('node:fs');
const path = require('node:path');

const ROOT_FOLDER = 'token_bridge_extension';
const OUTPUT_PATH = path.join(__dirname, '..', 'token_bridge_extension.zip');
const EXCLUDED = new Set(['bridge.test.js', 'build_package.js']);
const TEXT_EXTENSIONS = new Set(['.js', '.json', '.html', '.css', '.md', '.txt']);
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[i] = c >>> 0;
}
function crc32(bytes) {
  let crc = -1;
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 0xFF];
  return (crc ^ -1) >>> 0;
}

function listPackageFiles(dir = __dirname, rel = '') {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.') && !EXCLUDED.has(entry.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      return entry.isDirectory() ? listPackageFiles(path.join(dir, entry.name), relPath) : [relPath];
    });
}

// Normalize text line endings so the package is byte-identical regardless of git core.autocrlf.
function readPackageFile(rel) {
  const data = fs.readFileSync(path.join(__dirname, ...rel.split('/')));
  return TEXT_EXTENSIONS.has(path.extname(rel).toLowerCase())
    ? Buffer.from(data.toString('utf8').replace(/\r\n/g, '\n'), 'utf8')
    : data;
}

function buildPackage() {
  const files = listPackageFiles().map((rel) => ({
    name: Buffer.from(`${ROOT_FOLDER}/${rel}`, 'utf8'),
    data: readPackageFile(rel)
  }));
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const f of files) {
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034B50, 0);
    local.writeUInt16LE(10, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(f.data.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(f.name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, f.name, f.data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014B50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(10, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(f.data.length, 20);
    central.writeUInt32LE(f.data.length, 24);
    central.writeUInt16LE(f.name.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, f.name);
    offset += local.length + f.name.length + f.data.length;
  }
  const centralDir = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054B50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralDir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralDir, end]);
}

module.exports = { buildPackage, listPackageFiles, OUTPUT_PATH };

if (require.main === module) {
  fs.writeFileSync(OUTPUT_PATH, buildPackage());
  console.log(`Wrote ${path.relative(process.cwd(), OUTPUT_PATH)}`);
}
