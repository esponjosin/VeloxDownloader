#!/usr/bin/env node
// Builds the release tar.zst package for one platform and copies the standalone setup binary.
// Requires Node.js 22.15+ (uses built-in zstd support).
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { zstdCompressSync } from 'node:zlib'

if (typeof zstdCompressSync !== 'function') {
  console.error('Node.js 22.15+ is required for built-in zstd support')
  process.exit(1)
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const [asset, tag] = process.argv.slice(2)
const validAssets = new Set(['windows-x64', 'linux-x64'])

if (!asset || !tag || !validAssets.has(asset)) {
  console.error('Usage: node scripts/package.mjs <windows-x64|linux-x64> <tag>')
  process.exit(1)
}

const version = tag.replace(/^v/, '')
const isWindows = asset === 'windows-x64'
const exe = isWindows ? '.exe' : ''

const appBinary = path.join(
  root,
  'app',
  'src-tauri',
  'target',
  'release',
  `velox-downloader${exe}`,
)
const installerBinary = path.join(
  root,
  'installer',
  'src-tauri',
  'target',
  'release',
  `velox-installer${exe}`,
)
const iconPath = existsSync(path.join(root, 'icon.png'))
  ? path.join(root, 'icon.png')
  : path.join(root, 'app', 'src-tauri', 'icons', '128x128.png')

for (const [label, file] of [
  ['app binary', appBinary],
  ['installer binary', installerBinary],
  ['icon', iconPath],
]) {
  if (!existsSync(file)) {
    console.error(`Missing ${label}: ${file}`)
    process.exit(1)
  }
}

const distDir = path.join(root, 'dist')
mkdirSync(distDir, { recursive: true })

// --- Minimal ustar writer (enough for our flat package layout) ---
function writeOctal(buffer, offset, length, value) {
  const text = value.toString(8).padStart(length - 1, '0')
  buffer.write(text.slice(-(length - 1)), offset, length - 1, 'ascii')
  buffer[offset + length - 1] = 0
}

function headerFor(name, size, mode, type) {
  const header = Buffer.alloc(512, 0)
  const nameBytes = Buffer.byteLength(name, 'utf8')
  if (nameBytes > 100) throw new Error(`Tar entry name too long: ${name}`)
  header.write(name, 0, 100, 'utf8')
  writeOctal(header, 100, 8, mode)
  writeOctal(header, 108, 8, 0)
  writeOctal(header, 116, 8, 0)
  writeOctal(header, 124, 12, size)
  writeOctal(header, 136, 12, Math.floor(Date.now() / 1000))
  header.fill(0x20, 148, 156)
  header.write(type, 156, 1, 'ascii')
  header.write('ustar\0', 257, 6, 'ascii')
  header.write('00', 263, 2, 'ascii')
  let checksum = 0
  for (const byte of header) checksum += byte
  const checksumText = checksum.toString(8).padStart(6, '0')
  header.write(checksumText, 148, 6, 'ascii')
  header[154] = 0
  header[155] = 0x20
  return header
}

function tarEntry(name, data, mode, type = '0') {
  const header = headerFor(name, data.length, mode, type)
  if (data.length === 0) return [header]
  const padding = (512 - (data.length % 512)) % 512
  return [header, data, Buffer.alloc(padding, 0)]
}

const appData = readFileSync(appBinary)
const installerData = readFileSync(installerBinary)
const iconData = readFileSync(iconPath)

const tarBuffer = Buffer.concat([
  ...tarEntry('velox-downloader' + exe, appData, 0o755),
  ...tarEntry('installer' + exe, installerData, 0o755),
  ...tarEntry('resources/', Buffer.alloc(0), 0o755, '5'),
  ...tarEntry('resources/icon.png', iconData, 0o644),
  Buffer.alloc(1024, 0),
])

const compressed = zstdCompressSync(tarBuffer)
const packageName = `velox-downloader-${version}-${asset}.tar.zst`
const packagePath = path.join(distDir, packageName)
writeFileSync(packagePath, compressed)

const sha256 = createHash('sha256').update(compressed).digest('hex')
const setupName = `velox-downloader-setup-${asset}${exe}`
const setupPath = path.join(distDir, setupName)
copyFileSync(installerBinary, setupPath)
if (!isWindows) chmodSync(setupPath, 0o755)

const meta = {
  asset,
  version,
  package: packageName,
  sha256,
  size: compressed.length,
  setup: setupName,
}
writeFileSync(
  path.join(distDir, `meta-${asset}.json`),
  JSON.stringify(meta, null, 2) + '\n',
)

console.log(`Packaged ${packageName} (${compressed.length} bytes, sha256 ${sha256})`)
console.log(`Copied setup binary ${setupName}`)
