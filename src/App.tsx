import { useCallback, useEffect, useState } from 'react'
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Button } from '@/components/ui/button'
import { Toaster, toast } from 'sonner'
import {
  Download,
  File,
  Globe,
  Loader2,
  Moon,
  RefreshCw,
  Sun,
} from 'lucide-react'
import { isSupportedCircusUrl } from '@/lib/files'
import type { DownloadResponse } from './background'

interface Attachment {
  id: string
  name: string
  size: string
  url: string
}

type Theme = 'light' | 'dark'
type ScanState = 'loading' | 'ready' | 'empty' | 'unsupported' | 'error'

const THEME_STORAGE_KEY = 'theme'

function readStoredTheme(): Theme | null {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    return stored === 'dark' || stored === 'light' ? stored : null
  } catch {
    return null
  }
}

function getSystemTheme(): Theme {
  if (typeof window === 'undefined') return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function applyDocumentTheme(theme: Theme, hasOverride: boolean) {
  const root = window.document.documentElement
  root.classList.remove('light', 'dark')
  root.classList.add(theme)
  const meta = window.document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')
  if (meta) meta.content = hasOverride ? theme : 'light dark'
}

function getManifestVersion(): string {
  try {
    return chrome.runtime?.getManifest?.().version || '1.1.0'
  } catch {
    return '1.1.0'
  }
}

async function queryAttachments(tabId: number): Promise<Attachment[]> {
  try {
    const response = (await chrome.tabs.sendMessage(tabId, {
      action: 'findAttachments',
    })) as { attachments?: Attachment[] } | undefined
    return Array.isArray(response?.attachments) ? response.attachments : []
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['assets/content.js'],
    })
    const retryResponse = (await chrome.tabs.sendMessage(tabId, {
      action: 'findAttachments',
    })) as { attachments?: Attachment[] } | undefined
    return Array.isArray(retryResponse?.attachments) ? retryResponse.attachments : []
  }
}

function App() {
  const [themeOverride, setThemeOverride] = useState<Theme | null>(() => readStoredTheme())
  const [systemTheme, setSystemTheme] = useState<Theme>(() => getSystemTheme())
  const theme: Theme = themeOverride ?? systemTheme

  const [scanState, setScanState] = useState<ScanState>('loading')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [downloading, setDownloading] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [dragSelectMode, setDragSelectMode] = useState<'select' | 'deselect' | null>(null)
  const [errorMessage, setErrorMessage] = useState('')

  const version = getManifestVersion()

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event: MediaQueryListEvent) => setSystemTheme(event.matches ? 'dark' : 'light')
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    applyDocumentTheme(theme, themeOverride !== null)
  }, [theme, themeOverride])

  const scanCurrentTab = useCallback(async () => {
    setScanState('loading')
    setErrorMessage('')
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      if (!tab?.id || !isSupportedCircusUrl(tab.url)) {
        setAttachments([])
        setSelected(new Set())
        setScanState('unsupported')
        return
      }

      const found = await queryAttachments(tab.id)
      setAttachments(found)
      setSelected(new Set())
      setScanState(found.length > 0 ? 'ready' : 'empty')
    } catch (error) {
      setAttachments([])
      setSelected(new Set())
      setErrorMessage(error instanceof Error ? error.message : 'Unable to scan this page.')
      setScanState('error')
    }
  }, [])

  useEffect(() => {
    void scanCurrentTab()
  }, [scanCurrentTab])

  useEffect(() => {
    if (!isDragging) return
    const stopDrag = () => {
      setIsDragging(false)
      setDragSelectMode(null)
    }
    window.addEventListener('mouseup', stopDrag)
    window.addEventListener('blur', stopDrag)
    return () => {
      window.removeEventListener('mouseup', stopDrag)
      window.removeEventListener('blur', stopDrag)
    }
  }, [isDragging])

  const handleToggleTheme = () => {
    const target: Theme = theme === 'dark' ? 'light' : 'dark'
    try {
      if (target === systemTheme) {
        window.localStorage.removeItem(THEME_STORAGE_KEY)
        setThemeOverride(null)
      } else {
        window.localStorage.setItem(THEME_STORAGE_KEY, target)
        setThemeOverride(target)
      }
    } catch {
      setThemeOverride(target === systemTheme ? null : target)
    }
  }

  const updateSelection = (id: string, mode: 'select' | 'deselect') => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (mode === 'select') next.add(id)
      else next.delete(id)
      return next
    })
  }

  const handleToggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleSelectAll = () => {
    setSelected(new Set(attachments.map((item) => item.id)))
  }

  const handleDeselectAll = () => {
    setSelected(new Set())
  }

  const handleDownload = async () => {
    if (downloading) return
    const selectedFiles = attachments.filter((item) => selected.has(item.id))
    if (selectedFiles.length === 0) {
      toast.warning('Select at least one file to download.')
      return
    }

    setDownloading(true)
    try {
      const filesToDownload = selectedFiles.map(({ url, name: filename }) => ({
        url,
        filename,
      }))
      const response = (await chrome.runtime.sendMessage({
        action: 'downloadFiles',
        files: filesToDownload,
      })) as DownloadResponse | undefined

      if (!response || response.status === 'error') {
        toast.error(response?.error || 'Could not download the selected files.')
        return
      }
      if (response.status === 'partial') {
        toast.warning(`Downloaded ${response.added} file(s); ${response.failed} failed.`)
        return
      }
      toast.success(`ZIP ready with ${response.added} file${response.added === 1 ? '' : 's'}.`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Download failed.')
    } finally {
      setDownloading(false)
    }
  }

  const handleRowMouseDown = (event: React.MouseEvent<HTMLDivElement>, id: string) => {
    if (event.button !== 0) return
    if ((event.target as Element).closest('[data-slot="checkbox"]')) return
    event.preventDefault()
    const mode = selected.has(id) ? 'deselect' : 'select'
    setIsDragging(true)
    setDragSelectMode(mode)
    updateSelection(id, mode)
  }

  const handleRowMouseEnter = (id: string) => {
    if (isDragging && dragSelectMode) {
      updateSelection(id, dragSelectMode)
    }
  }

  const allSelected = attachments.length > 0 && selected.size === attachments.length

  return (
    <div className="w-[400px] bg-background text-foreground">
      <Card className="w-full gap-3 rounded-none border-none py-4 shadow-none">
        <CardHeader className="gap-3 px-4 pb-0">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2.5 text-base font-semibold tracking-tight">
              <img src="./icons/icon-48.png" alt="" className="size-7 rounded-md" />
              <span>ACSAI Downloader</span>
              <span className="text-muted-foreground text-xs font-normal tabular-nums">
                v{version}
              </span>
            </CardTitle>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                onClick={() => void scanCurrentTab()}
                disabled={scanState === 'loading' || downloading}
                aria-label="Rescan page"
                title="Rescan page"
              >
                <RefreshCw className={`size-4 ${scanState === 'loading' ? 'animate-spin' : ''}`} />
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="size-8"
                onClick={handleToggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              >
                {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
              </Button>
            </div>
          </div>
          <Separator />
        </CardHeader>

        <CardContent className="px-4">
          {scanState === 'loading' && (
            <div className="flex h-36 flex-col items-center justify-center gap-2 text-muted-foreground">
              <Loader2 className="size-6 animate-spin" />
              <span className="text-xs">Scanning page for attachments…</span>
            </div>
          )}

          {scanState === 'unsupported' && (
            <div className="flex h-36 flex-col items-center justify-center gap-2 px-4 text-center">
              <Globe className="size-7 text-muted-foreground/70" aria-hidden="true" />
              <p className="text-sm font-medium">Open circus.francescodb.me</p>
              <p className="text-xs text-muted-foreground">
                This extension only runs on the ACSAI portal to protect your browsing.
              </p>
            </div>
          )}

          {scanState === 'empty' && (
            <div className="flex h-36 flex-col items-center justify-center gap-2 px-4 text-center">
              <File className="size-7 text-muted-foreground/70" aria-hidden="true" />
              <p className="text-sm font-medium">No attachments found</p>
              <p className="text-xs text-muted-foreground">
                Navigate to a course page with downloadable files, then rescan.
              </p>
            </div>
          )}

          {scanState === 'error' && (
            <div className="flex h-36 flex-col items-center justify-center gap-2 px-4 text-center">
              <p className="text-sm font-medium text-destructive">Could not read this page</p>
              <p className="text-xs text-muted-foreground">{errorMessage}</p>
            </div>
          )}

          {scanState === 'ready' && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-1 text-xs text-muted-foreground">
                <span className="tabular-nums">
                  {attachments.length} attachment{attachments.length === 1 ? '' : 's'} found
                </span>
                <span className="tabular-nums">
                  {selected.size} selected
                </span>
              </div>
              <ScrollArea className="h-64 w-full pr-3">
                <div className="flex flex-col gap-1" role="group" aria-label="Available attachments">
                  {attachments.map((attachment) => {
                    const checked = selected.has(attachment.id)
                    return (
                      <div
                        key={attachment.id}
                        className={`flex cursor-pointer items-center gap-2.5 rounded-md border border-transparent px-2 py-2 transition-colors select-none ${
                          checked
                            ? 'border-border bg-muted'
                            : 'hover:bg-muted/60'
                        }`}
                        onMouseDown={(event) => handleRowMouseDown(event, attachment.id)}
                        onMouseEnter={() => handleRowMouseEnter(attachment.id)}
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => handleToggleSelect(attachment.id)}
                          aria-label={`Select ${attachment.name}`}
                        />
                        <File className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium" title={attachment.name}>
                            {attachment.name}
                          </p>
                          {attachment.size && (
                            <p className="truncate text-xs text-muted-foreground tabular-nums">
                              {attachment.size}
                            </p>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </ScrollArea>
            </div>
          )}
        </CardContent>

        {scanState === 'ready' && (
          <CardFooter className="flex flex-col gap-2 px-4 pt-0">
            <div className="flex w-full gap-2">
              <Button
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={handleSelectAll}
                disabled={allSelected || downloading}
              >
                Select all
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={handleDeselectAll}
                disabled={selected.size === 0 || downloading}
              >
                Deselect all
              </Button>
            </div>
            <Button
              className="w-full tabular-nums"
              onClick={() => void handleDownload()}
              disabled={selected.size === 0 || downloading}
            >
              {downloading ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Preparing ZIP…
                </>
              ) : (
                <>
                  <Download className="size-4" />
                  Download selected ({selected.size})
                </>
              )}
            </Button>
          </CardFooter>
        )}
      </Card>
      <Toaster position="bottom-center" duration={2800} />
    </div>
  )
}

export default App
