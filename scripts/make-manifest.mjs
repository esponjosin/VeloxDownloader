#!/usr/bin/env node
// Builds dist/manifest.json from the package metadata produced by package.mjs.
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tag = process.argv[2]
if (!tag) {
  console.error('Usage: node scripts/make-manifest.mjs <tag>')
  process.exit(1)
}
const version = tag.replace(/^v/, '')
const distDir = path.join(root, 'dist')
const repo = 'esponjosin/VeloxDownloader'

const platforms = {}
const entries = [
  ['windows-x64', 'windows-x86_64'],
  ['linux-x64', 'linux-x86_64'],
]

for (const [asset, platformKey] of entries) {
  const metaPath = path.join(distDir, `meta-${asset}.json`)
  if (!existsSync(metaPath)) {
    console.error(`Missing metadata for ${asset}: ${metaPath}`)
    process.exit(1)
  }
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'))
  platforms[platformKey] = {
    url: `https://github.com/${repo}/releases/download/${tag}/${meta.package}`,
    sha256: meta.sha256,
    size: meta.size,
  }
}

const manifest = {
  version,
  pub_date: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  notes: process.env.RELEASE_NOTES || '',
  platforms,
}

const manifestPath = path.join(distDir, 'manifest.json')
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')

for (const file of readdirSync(distDir)) {
  if (/^meta-.+\.json$/.test(file)) {
    rmSync(path.join(distDir, file))
  }
}

console.log(`Wrote ${manifestPath}`)
console.log(JSON.stringify(manifest, null, 2))
