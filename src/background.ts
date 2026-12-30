import JSZip from 'jszip'
import {
  buildZipArchiveName,
  dedupeZipFilename,
  isSafeHttpUrl,
  sanitizeZipFilename,
} from './lib/files'

interface FileToDownload {
  url: string
  filename: string
}

interface DownloadMessage {
  action: 'downloadFiles'
  files: FileToDownload[]
}

export interface DownloadResponse {
  status: 'success' | 'partial' | 'error'
  added: number
  failed: number
  error?: string
  failedFiles?: string[]
}

const MAX_CONCURRENT_FETCHES = 4
const FETCH_TIMEOUT_MS = 20_000

function isExtensionSender(sender: chrome.runtime.MessageSender): boolean {
  if (sender.id !== chrome.runtime.id) return false
  if (sender.frameId !== undefined && sender.frameId !== 0) return false
  const prefix = `chrome-extension://${chrome.runtime.id}/`
  return typeof sender.url === 'string' && sender.url.startsWith(prefix)
}

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController()
  const timer = globalThis.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    return await fetch(url, { signal: controller.signal })
  } finally {
    globalThis.clearTimeout(timer)
  }
}

async function createZipAndDownload(files: FileToDownload[]): Promise<DownloadResponse> {
  if (!Array.isArray(files) || files.length === 0) {
    return { status: 'error', added: 0, failed: 0, error: 'No files were selected.' }
  }

  const zip = new JSZip()
  const usedNames = new Set<string>()
  const failedFiles: string[] = []
  let added = 0

  const entries = files
    .map((file) => {
      const safeUrl = isSafeHttpUrl(file?.url)
      if (!safeUrl) {
        failedFiles.push(String(file?.filename || 'unknown'))
        return null
      }
      const cleanName = dedupeZipFilename(sanitizeZipFilename(String(file?.filename || ''), safeUrl), usedNames)
      return { url: safeUrl, filename: cleanName }
    })
    .filter((entry): entry is FileToDownload => entry !== null)

  let cursor = 0
  async function worker() {
    while (cursor < entries.length) {
      const current = entries[cursor]
      cursor += 1
      try {
        const response = await fetchWithTimeout(current.url)
        if (!response.ok) {
          failedFiles.push(current.filename)
          console.warn(`ACSAI Downloader: failed to fetch ${current.filename} (${response.status})`)
          continue
        }
        const blob = await response.blob()
        zip.file(current.filename, blob)
        added += 1
      } catch (error) {
        failedFiles.push(current.filename)
        console.warn(`ACSAI Downloader: error fetching ${current.filename}:`, error)
      }
    }
  }

  const workerCount = Math.min(MAX_CONCURRENT_FETCHES, entries.length)
  await Promise.all(Array.from({ length: workerCount }, () => worker()))

  if (added === 0) {
    return {
      status: 'error',
      added: 0,
      failed: failedFiles.length,
      failedFiles,
      error: 'Could not fetch any of the selected attachments.',
    }
  }

  const base64 = await zip.generateAsync({ type: 'base64', compression: 'DEFLATE' })
  const downloadUrl = `data:application/zip;base64,${base64}`
  await chrome.downloads.download({
    url: downloadUrl,
    filename: buildZipArchiveName(),
    saveAs: true,
  })

  return {
    status: failedFiles.length > 0 ? 'partial' : 'success',
    added,
    failed: failedFiles.length,
    failedFiles: failedFiles.length > 0 ? failedFiles : undefined,
  }
}

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (!message || typeof message !== 'object' || (message as Partial<DownloadMessage>).action !== 'downloadFiles') {
    return false
  }
  if (!isExtensionSender(sender)) {
    sendResponse({ status: 'error', added: 0, failed: 0, error: 'Unauthorized message sender.' } satisfies DownloadResponse)
    return false
  }

  void (async () => {
    try {
      const response = await createZipAndDownload((message as DownloadMessage).files)
      sendResponse(response)
    } catch (error) {
      sendResponse({
        status: 'error',
        added: 0,
        failed: 0,
        error: error instanceof Error ? error.message : 'Unable to create or download the ZIP archive.',
      } satisfies DownloadResponse)
    }
  })()

  return true
})
