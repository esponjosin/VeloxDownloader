#!/usr/bin/env node
// Checks that the release tag matches the versions declared in the app, installer and extension.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tag = process.argv[2]
if (!tag) {
  console.error('Usage: node scripts/check-version.mjs <tag>')
  process.exit(1)
}
const expected = tag.replace(/^v/, '')

function cargoVersion(relPath) {
  const text = readFileSync(path.join(root, relPath), 'utf8')
  const match = text.match(/^\s*version\s*=\s*"([^"]+)"/m)
  if (!match) throw new Error(`No version found in ${relPath}`)
  return match[1]
}

function jsonVersion(relPath) {
  return JSON.parse(readFileSync(path.join(root, relPath), 'utf8')).version
}

const versions = [
  ['app/src-tauri/Cargo.toml', cargoVersion('app/src-tauri/Cargo.toml')],
  ['app/src-tauri/tauri.conf.json', jsonVersion('app/src-tauri/tauri.conf.json')],
  ['app/package.json', jsonVersion('app/package.json')],
  ['installer/src-tauri/Cargo.toml', cargoVersion('installer/src-tauri/Cargo.toml')],
  ['installer/src-tauri/tauri.conf.json', jsonVersion('installer/src-tauri/tauri.conf.json')],
  ['installer/package.json', jsonVersion('installer/package.json')],
  ['extension/package.json', jsonVersion('extension/package.json')],
  ['extension/manifest.json', jsonVersion('extension/manifest.json')],
]

let failed = false
for (const [file, version] of versions) {
  if (version !== expected) {
    console.error(`Version mismatch: ${file} has ${version}, tag expects ${expected}`)
    failed = true
  }
}
if (failed) process.exit(1)
console.log(`Versions match tag ${tag} (${expected})`)
