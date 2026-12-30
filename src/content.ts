interface Attachment {
  id: string
  name: string
  size: string
  url: string
}

declare global {
  interface Window {
    __acsaiDownloaderInstalled?: boolean
  }
}

// Keep styled-components selectors first for current/legacy circus.francescodb.me markup,
// followed by generic structural fallbacks if styles are regenerated.
const NAME_SELECTORS = [
  'strong.sc-bvgPty.flCNNv',
  'strong',
  '.filename',
  '[class*="name"]',
  '[class*="title"]',
] as const

const SIZE_SELECTORS = [
  'span.sc-kUdmhA.epNzMe',
  '.sc-dcJsrY.dFYVzJ',
  '[class*="size"]',
  '.file-size',
  '[data-size]',
] as const

function resolveSafeHttpUrl(rawHref: string | null | undefined): string | null {
  const trimmed = rawHref?.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed, window.location.href)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return parsed.href
  } catch {
    return null
  }
}

function findAttachments(): Attachment[] {
  const attachments: Attachment[] = []
  const seen = new Set<string>()
  const attachmentElements = document.querySelectorAll('.component-attachment')

  attachmentElements.forEach((element) => {
    const linkElement = element.querySelector<HTMLAnchorElement>('a')
    if (!linkElement) return

    const absoluteUrl = resolveSafeHttpUrl(linkElement.getAttribute('href'))
    if (!absoluteUrl || seen.has(absoluteUrl)) return

    let name = ''
    for (const selector of NAME_SELECTORS) {
      const nameElement = element.querySelector(selector)
      const text = nameElement?.textContent?.trim()
      if (text) {
        name = text
        break
      }
    }
    if (!name) {
      name = linkElement.getAttribute('download')?.trim() || linkElement.textContent?.trim() || ''
    }
    if (!name) return

    let size = ''
    for (const selector of SIZE_SELECTORS) {
      const sizeElement = element.querySelector(selector)
      const value = sizeElement?.textContent?.trim() || sizeElement?.getAttribute('data-size')?.trim()
      if (value) {
        size = value
        break
      }
    }

    seen.add(absoluteUrl)
    attachments.push({
      id: absoluteUrl,
      name,
      size,
      url: absoluteUrl,
    })
  })

  return attachments
}

if (!window.__acsaiDownloaderInstalled) {
  window.__acsaiDownloaderInstalled = true
  chrome.runtime.onMessage.addListener((request: { action?: string } | undefined, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return false
    if (request?.action !== 'findAttachments') return false
    sendResponse({ attachments: findAttachments() })
    return false
  })
}
