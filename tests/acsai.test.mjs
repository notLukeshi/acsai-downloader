import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  dedupeZipFilename,
  isSafeHttpUrl,
  isSupportedCircusUrl,
  sanitizeZipFilename,
} from '../src/lib/files.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

function pngDimensions(filePath) {
  const buf = fs.readFileSync(filePath)
  assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${filePath} must be a PNG`)
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

test('manifest satisfies strict MV3 scope, semver, and exact icon dimensions', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/manifest.json'), 'utf8'))

  assert.equal(manifest.manifest_version, 3)
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/)
  assert.equal(manifest.version, pkg.version)

  assert.deepEqual(manifest.host_permissions, ['https://circus.francescodb.me/*'])
  assert.equal(manifest.web_accessible_resources, undefined)
  for (const script of manifest.content_scripts) {
    assert.ok(!script.matches.includes('<all_urls>'))
    assert.deepEqual(script.matches, ['https://circus.francescodb.me/*'])
  }

  for (const iconMap of [manifest.icons, manifest.action.default_icon]) {
    for (const [size, relPath] of Object.entries(iconMap)) {
      const full = path.join(ROOT, 'public', relPath)
      assert.ok(fs.existsSync(full), `missing icon ${relPath}`)
      const { width, height } = pngDimensions(full)
      assert.equal(width, Number(size), `${relPath} width mismatch`)
      assert.equal(height, Number(size), `${relPath} height mismatch`)
    }
  }
})

test('filename sanitization and deduplication prevent overwrites and traversal', () => {
  assert.equal(sanitizeZipFilename('../../etc/passwd'), 'passwd')
  assert.equal(sanitizeZipFilename('CON.pdf'), '_CON.pdf')
  assert.equal(sanitizeZipFilename('a:b*c?.pdf'), 'a_b_c_.pdf')
  assert.equal(sanitizeZipFilename('   ', 'https://circus.francescodb.me/files/lecture%201.pdf'), 'lecture 1.pdf')
  assert.equal(sanitizeZipFilename('...'), 'attachment')

  const used = new Set()
  assert.equal(dedupeZipFilename('slides.pdf', used), 'slides.pdf')
  assert.equal(dedupeZipFilename('slides.pdf', used), 'slides (2).pdf')
  assert.equal(dedupeZipFilename('SLIDES.PDF', used), 'SLIDES (3).PDF')
})

test('URL validation blocks unsafe schemes and non-portal origins', () => {
  assert.equal(isSupportedCircusUrl('https://circus.francescodb.me/home'), true)
  assert.equal(isSupportedCircusUrl('https://evil.example.com/'), false)
  assert.equal(isSupportedCircusUrl(undefined), false)

  assert.equal(isSafeHttpUrl('javascript:alert(1)', 'https://circus.francescodb.me/home'), null)
  assert.equal(isSafeHttpUrl('data:text/html,hi', 'https://circus.francescodb.me/home'), null)
  assert.equal(isSafeHttpUrl('/files/a.pdf', 'https://circus.francescodb.me/course/1'), 'https://circus.francescodb.me/files/a.pdf')
})

test('built content script contains no ES module syntax', () => {
  const contentJs = path.join(ROOT, 'dist/assets/content.js')
  if (!fs.existsSync(contentJs)) return
  const src = fs.readFileSync(contentJs, 'utf8')
  assert.ok(!/\bimport\s+[^'"]|\bexport\s+/.test(src), 'content.js must be classic-script safe')
})
