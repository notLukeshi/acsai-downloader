export const CIRCUS_ORIGIN = 'https://circus.francescodb.me'
const WINDOWS_RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i
const INVALID_CHARS_RE = /[<>:"/\\|?*]+/g

function stripControlChars(value: string): string {
  let out = ''
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code >= 0x20 && code !== 0x7f) out += value[i]
  }
  return out
}

export function isSupportedCircusUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false
  try {
    return new URL(rawUrl).origin === CIRCUS_ORIGIN
  } catch {
    return false
  }
}

export function isSafeHttpUrl(rawUrl: string | undefined, baseUrl?: string): string | null {
  const trimmed = rawUrl?.trim()
  if (!trimmed) return null
  try {
    const parsed = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return parsed.href
  } catch {
    return null
  }
}

function splitExtension(name: string): { stem: string; ext: string } {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return { stem: name, ext: '' }
  const ext = name.slice(dot)
  if (ext.length > 12) return { stem: name, ext: '' }
  return { stem: name.slice(0, dot), ext }
}

export function sanitizeZipFilename(rawName: string, fallbackUrl?: string): string {
  const leaf = rawName.split(/[\\/]/).pop() ?? rawName
  const cleaned = stripControlChars(leaf)
    .replace(INVALID_CHARS_RE, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/g, '')

  let candidate = cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : ''

  if (!candidate && fallbackUrl) {
    try {
      const seg = decodeURIComponent(new URL(fallbackUrl).pathname.split('/').pop() ?? '')
      candidate = stripControlChars(seg)
        .replace(INVALID_CHARS_RE, '_')
        .trim()
        .replace(/^\.+/, '')
        .replace(/[. ]+$/g, '')
    } catch {
      candidate = ''
    }
  }

  if (!candidate) candidate = 'attachment'

  const { stem, ext } = splitExtension(candidate)
  const maxStemLength = Math.max(1, 140 - ext.length)
  let safeStem = stem.slice(0, maxStemLength).replace(/[. ]+$/g, '') || 'attachment'
  let result = `${safeStem}${ext}`

  if (WINDOWS_RESERVED_RE.test(result)) {
    safeStem = `_${safeStem}`
    result = `${safeStem}${ext}`
  }

  return result
}

export function dedupeZipFilename(name: string, usedLower: Set<string>): string {
  const lower = name.toLowerCase()
  if (!usedLower.has(lower)) {
    usedLower.add(lower)
    return name
  }

  const { stem, ext } = splitExtension(name)
  for (let counter = 2; counter < 10_000; counter += 1) {
    const candidate = `${stem} (${counter})${ext}`
    const candidateLower = candidate.toLowerCase()
    if (!usedLower.has(candidateLower)) {
      usedLower.add(candidateLower)
      return candidate
    }
  }

  const fallback = `${stem}-${Date.now()}${ext}`
  usedLower.add(fallback.toLowerCase())
  return fallback
}

export function buildZipArchiveName(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  return `acsai-attachments-${stamp}.zip`
}
