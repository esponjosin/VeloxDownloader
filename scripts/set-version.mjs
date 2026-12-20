#!/usr/bin/env node
// Updates every version declaration in the repo from one command:
// node scripts/set-version.mjs 0.3.2
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const requested = process.argv[2]
const version = requested?.replace(/^v/, '')
if (!version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error('Usage: node scripts/set-version.mjs <version> (e.g. 0.3.2)')
  process.exit(1)
}

const touched = []
function update(relPath, transform) {
  const file = path.join(root, relPath)
  const before = readFileSync(file, 'utf8')
  const after = transform(before)
  if (after === before) return
  writeFileSync(file, after)
  touched.push(relPath)
}

function jsonVersion(relPath) {
  update(relPath, (text) =>
    text.replace(/(^\s*"version":\s*)"[^"]+"/m, `$1"${version}"`),
  )
}

function packageLock(relPath) {
  update(relPath, (text) => {
    const data = JSON.parse(text)
    if (data.version === version && data.packages?.['']?.version === version) return text
    const eol = text.includes('\r\n') ? '\r\n' : '\n'
    data.version = version
    if (data.packages?.['']) data.packages[''].version = version
    return JSON.stringify(data, null, 2).replace(/\n/g, eol) + eol
  })
}

function cargoVersion(relPath) {
  update(relPath, (text) =>
    text.replace(/^version = "[^"]+"/m, `version = "${version}"`),
  )
}

function cargoLock(relPath, crateName) {
  update(relPath, (text) =>
    text.replace(
      new RegExp(`(name = "${crateName}"\\nversion = )"[^"]+"`),
      `$1"${version}"`,
    ),
  )
}

jsonVersion('app/package.json')
packageLock('app/package-lock.json')
cargoVersion('app/src-tauri/Cargo.toml')
jsonVersion('app/src-tauri/tauri.conf.json')
cargoLock('app/src-tauri/Cargo.lock', 'velox-downloader')

jsonVersion('installer/package.json')
packageLock('installer/package-lock.json')
cargoVersion('installer/src-tauri/Cargo.toml')
jsonVersion('installer/src-tauri/tauri.conf.json')
cargoLock('installer/src-tauri/Cargo.lock', 'velox-installer')

jsonVersion('extension/package.json')
packageLock('extension/package-lock.json')
jsonVersion('extension/manifest.json')

if (touched.length === 0) {
  console.log(`All files already at ${version}`)
} else {
  console.log(`Updated ${touched.length} file(s) to ${version}:`)
  for (const file of touched) console.log(`  ${file}`)
}
