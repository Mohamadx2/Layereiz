import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

type Layer = {
  id: string
  name: string
  kind: 'color' | 'subject'
  color: string
  originalColor: string
  opacity: number
  visible: boolean
  pixels: Uint8ClampedArray
  pixelCount: number
}

type PaletteEntry = { key: string; color: [number, number, number]; count: number }
type ExportFormat = 'png' | 'svg' | 'psd' | 'eps'

const demoSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="720" height="720" viewBox="0 0 720 720">
  <rect width="720" height="720" rx="42" fill="#F6F0FF"/>
  <circle cx="560" cy="150" r="112" fill="#E6D6FF"/>
  <path d="M78 580c110-88 165-120 280-120 132 0 222 57 285 120v55H78z" fill="#CBB0FF"/>
  <path d="M217 557c12-89 42-131 91-157 49-26 109-24 155 7 41 29 62 72 69 150z" fill="#F08FB8" stroke="#3A2856" stroke-width="12"/>
  <path d="M282 393c-36-49-55-119-28-181 31-72 113-96 182-67 60 25 93 85 83 151-7 45-36 94-68 124z" fill="#B78CFF" stroke="#3A2856" stroke-width="12"/>
  <path d="M281 264c17-89 88-125 165-100 42 14 67 49 72 92-44-23-72-46-100-84-34 50-74 83-137 92z" fill="#6C51A3" stroke="#3A2856" stroke-width="12"/>
  <path d="M297 282c4 83 39 137 107 139 66 2 105-48 106-130-50 16-119 10-213-9z" fill="#FFE1D2" stroke="#3A2856" stroke-width="12"/>
  <ellipse cx="351" cy="334" rx="14" ry="20" fill="#3A2856"/>
  <ellipse cx="462" cy="334" rx="14" ry="20" fill="#3A2856"/>
  <path d="M384 374c20 17 42 17 61-1" fill="none" stroke="#3A2856" stroke-width="9" stroke-linecap="round"/>
  <path d="M272 292c31-17 54-21 78-17M435 275c27-7 49-2 75 16" fill="none" stroke="#3A2856" stroke-width="9" stroke-linecap="round"/>
  <path d="M209 553c46-46 81-67 126-76l-14 132-107 34z" fill="#5FE2D8" stroke="#3A2856" stroke-width="12"/>
  <path d="M563 553c-45-44-73-63-116-76l18 132 105 34z" fill="#5FE2D8" stroke="#3A2856" stroke-width="12"/>
  <path d="M332 479c19-16 45-24 70-24 27 0 52 8 72 25l-10 83c-41 22-82 22-123 0z" fill="#FFF8E8" stroke="#3A2856" stroke-width="12"/>
  <path d="M374 473l27 33 30-33" fill="none" stroke="#E76F51" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="107" cy="124" r="16" fill="#E76F51"/><circle cx="149" cy="90" r="8" fill="#B78CFF"/><circle cx="638" cy="518" r="12" fill="#5FE2D8"/>
</svg>`

const layerNames = ['Base shapes', 'Hair & shadow', 'Skin tones', 'Outfit', 'Highlights', 'Ink details']
const kindLabels: Record<Layer['kind'], string> = { color: 'COLOR', subject: 'SUBJECT' }

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function rgbToHex(rgb: [number, number, number]) {
  return `#${rgb.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')}`
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  return [0, 2, 4].map((index) => Number.parseInt(clean.slice(index, index + 2), 16)) as [number, number, number]
}

function mix(a: [number, number, number], b: [number, number, number], amount: number): [number, number, number] {
  return [0, 1, 2].map((index) => a[index] * (1 - amount) + b[index] * amount) as [number, number, number]
}

function imageFromSource(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = source
  })
}

function quantize(value: number) {
  return Math.round(value / 32) * 32
}

function buildLayers(imageData: ImageData): Layer[] {
  const { data, width, height } = imageData
  const buckets = new Map<string, PaletteEntry>()
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 20) continue
    const color: [number, number, number] = [quantize(data[i]), quantize(data[i + 1]), quantize(data[i + 2])]
    const key = color.join(',')
    const current = buckets.get(key)
    buckets.set(key, current ? { ...current, count: current.count + 1 } : { key, color, count: 1 })
  }
  const palette = [...buckets.values()].sort((a, b) => b.count - a.count).slice(0, 6)
  const layerPixels = palette.map(() => new Uint8ClampedArray(data.length))
  const counts = palette.map(() => 0)
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 20 || palette.length === 0) continue
    let nearest = 0
    let nearestDistance = Number.POSITIVE_INFINITY
    for (let paletteIndex = 0; paletteIndex < palette.length; paletteIndex += 1) {
      const [r, g, b] = palette[paletteIndex].color
      const distance = (data[i] - r) ** 2 + (data[i + 1] - g) ** 2 + (data[i + 2] - b) ** 2
      if (distance < nearestDistance) {
        nearest = paletteIndex
        nearestDistance = distance
      }
    }
    const target = layerPixels[nearest]
    target[i] = data[i]
    target[i + 1] = data[i + 1]
    target[i + 2] = data[i + 2]
    target[i + 3] = data[i + 3]
    counts[nearest] += 1
  }
  return palette.map((entry, index) => {
    const originalColor = rgbToHex(entry.color)
    return {
      id: `layer-${index}-${entry.key.replaceAll(',', '-')}`,
      name: layerNames[index] ?? `Palette ${String(index + 1).padStart(2, '0')}`,
      kind: (index === palette.length - 1 ? 'subject' : 'color') as Layer['kind'],
      color: originalColor,
      originalColor,
      opacity: 1,
      visible: true,
      pixels: layerPixels[index],
      pixelCount: counts[index]
    }
  }).reverse()
}

function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  URL.revokeObjectURL(url)
}

function layerRgba(layer: Layer, width: number, height: number) {
  const rgba = new Uint8ClampedArray(layer.pixels)
  const [r, g, b] = hexToRgb(layer.color)
  const alphaScale = layer.visible ? layer.opacity : 0
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] > 0) {
      rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b
      rgba[i + 3] = Math.round(rgba[i + 3] * alphaScale)
    }
  }
  return new ImageData(rgba, width, height)
}

function layerPngDataUrl(layer: Layer, width: number, height: number) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height
  canvas.getContext('2d')?.putImageData(layerRgba(layer, width, height), 0, 0)
  return canvas.toDataURL('image/png')
}

function escapeXml(value: string) {
  return value.replace(/[<>&'\"]/g, (character) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[character] ?? character))
}

function exportSvg(layers: Layer[], width: number, height: number) {
  const groups = layers.map((layer) => `  <g id="${escapeXml(layer.id)}" inkscape:groupmode="layer" inkscape:label="${escapeXml(layer.name)}" opacity="${layer.opacity}" style="display:${layer.visible ? 'inline' : 'none'}"><image width="${width}" height="${height}" href="${layerPngDataUrl(layer, width, height)}" /></g>`).join('\n')
  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><title>LayerForge layered artwork</title><metadata>Layered SVG export. Embedded artwork remains raster-based; use vector tracing in Illustrator or Inkscape for path geometry.</metadata>\n${groups}\n</svg>`
  return new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
}

function writeU16(value: number) { return new Uint8Array([(value >> 8) & 255, value & 255]) }
function writeU32(value: number) { return new Uint8Array([(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]) }
function writeI32(value: number) { return writeU32(value >>> 0) }
function ascii(value: string) { return new TextEncoder().encode(value) }
function concatBytes(...parts: Uint8Array[]) { const total = parts.reduce((sum, part) => sum + part.length, 0); const result = new Uint8Array(total); let offset = 0; parts.forEach((part) => { result.set(part, offset); offset += part.length }); return result }
function paddedPascal(value: string) { const bytes = ascii(value.slice(0, 255)); const raw = concatBytes(new Uint8Array([bytes.length]), bytes); return concatBytes(raw, new Uint8Array((4 - (raw.length % 4)) % 4)) }

function exportPsd(layers: Layer[], width: number, height: number, composite: ImageData) {
  const records: Uint8Array[] = []; const channelData: Uint8Array[] = []
  layers.forEach((layer) => {
    const data = layerRgba(layer, width, height).data
    const channels = [0, 1, 2, 3].map((channel) => { const plane = new Uint8Array(width * height); for (let pixel = 0; pixel < width * height; pixel += 1) plane[pixel] = data[pixel * 4 + channel]; return plane })
    const descriptors = channels.map((plane, index) => concatBytes(writeU16(index === 3 ? 0xFFFF : index), writeU32(plane.length + 2)))
    const extra = concatBytes(writeU32(0), writeU32(0), paddedPascal(layer.name))
    records.push(concatBytes(writeI32(0), writeI32(0), writeI32(height), writeI32(width), writeU16(4), ...descriptors, ascii('8BIM'), ascii('norm'), new Uint8Array([Math.round(layer.opacity * 255), 0, 0, 0]), writeU32(extra.length), extra))
    channels.forEach((plane) => channelData.push(concatBytes(writeU16(0), plane)))
  })
  const layerInfo = concatBytes(writeU16(layers.length), ...records, ...channelData); const padded = layerInfo.length % 2 ? concatBytes(layerInfo, new Uint8Array([0])) : layerInfo
  const header = concatBytes(ascii('8BPS'), writeU16(1), new Uint8Array(6), writeU16(4), writeU32(height), writeU32(width), writeU16(8), writeU16(3), writeU32(0), writeU32(0))
  const layerMask = concatBytes(writeU32(padded.length + 8), writeU32(padded.length), padded, writeU32(0))
  const merged = concatBytes(writeU16(0), ...[0, 1, 2, 3].map((channel) => { const plane = new Uint8Array(width * height); for (let pixel = 0; pixel < width * height; pixel += 1) plane[pixel] = composite.data[pixel * 4 + channel]; return plane }))
  return new Blob([concatBytes(header, layerMask, merged)], { type: 'image/vnd.adobe.photoshop' })
}

function exportEps(width: number, height: number, composite: ImageData) {
  let hex = ''; for (let index = 0; index < composite.data.length; index += 4) hex += [composite.data[index], composite.data[index + 1], composite.data[index + 2]].map((value) => value.toString(16).padStart(2, '0')).join('')
  const lines = hex.match(/.{1,120}/g)?.join('\n') ?? ''
  const eps = `%!PS-Adobe-3.0 EPSF-3.0\n%%Creator: LayerForge\n%%Title: LayerForge artwork export\n%%BoundingBox: 0 0 ${width} ${height}\n%%LanguageLevel: 3\n%%EndComments\n/picstr 3 string def\n${width} ${height} 8\n[${width} 0 0 -${height} 0 ${height}]\n{currentfile picstr readhexstring pop} false 3 colorimage\n${lines}\nshowpage\n%%EOF\n`
  return new Blob([eps], { type: 'application/postscript' })
}

function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const paths: Record<string, string> = {
    spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3zm6.5 12.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z',
    upload: 'M12 16V4m0 0L7 9m5-5l5 5M5 14v4a2 2 0 002 2h10a2 2 0 002-2v-4',
    layers: 'M12 3l9 5-9 5-9-5 9-5zm-9 9l9 5 9-5M3 16l9 5 9-5',
    image: 'M4 5a2 2 0 012-2h12a2 2 0 012 2v14H4V5zm4 4a1.5 1.5 0 100-3 1.5 1.5 0 000 3zm10 6-4-4-5 6',
    download: 'M12 3v12m0 0l-4-4m4 4l4-4M5 20h14',
    undo: 'M9 7H4v5m0 0l3-3m-3 3c2-4 7-6 11-4 3 1 5 4 5 7',
    refresh: 'M20 11a8 8 0 00-14.9-3.7L3 10m0 0V5m0 5h5M4 13a8 8 0 0014.9 3.7L21 14m0 0v5m0-5h-5',
    eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
    eyeoff: 'M3 3l18 18M10.6 6A10.7 10.7 0 0112 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 01-3.1 3.8M6.1 6.8C3.7 8.5 2.5 12 2.5 12S6 18.5 12 18.5c1 0 1.9-.2 2.8-.5',
    wand: 'M15 4l5 5M13 6l5 5M4 20l8.7-8.7M3 17l4 4M5 15l4 4',
    settings: 'M12 8.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7zm0-6v3m0 9v3m0 3v3M2 12h3m14 0h3M4.9 4.9L7 7m10 10l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1',
    chevron: 'M9 18l6-6-6-6',
    grip: 'M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01',
    arrowUp: 'M12 19V5m0 0l-5 5m5-5l5 5',
    arrowDown: 'M12 5v14m0 0l5-5m-5 5l-5-5',
    check: 'M5 12l4 4L19 6',
    info: 'M12 17v-5m0-4h.01M12 22a10 10 0 100-20 10 10 0 000 20z',
    close: 'M6 6l12 12M18 6L6 18'
  }
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name] ?? paths.spark} /></svg>
}

function App() {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sourceRef = useRef<{ pixels: Uint8ClampedArray; width: number; height: number; name: string } | null>(null)
  const [layers, setLayers] = useState<Layer[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [imageName, setImageName] = useState('demo-character.svg')
  const [canvasSize, setCanvasSize] = useState({ width: 720, height: 720 })
  const [isOriginal, setIsOriginal] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [exportFormat, setExportFormat] = useState<ExportFormat>('png')
  const [notice, setNotice] = useState('Demo artwork loaded — try editing a layer')

  const selectedLayer = useMemo(() => layers.find((layer) => layer.id === selectedId) ?? layers[0], [layers, selectedId])
  const visibleCount = layers.filter((layer) => layer.visible).length
  const totalPixels = layers.reduce((sum, layer) => sum + layer.pixelCount, 0)
  const sourceLabel = imageName.replace(/\.[^/.]+$/, '')

  const drawPreview = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = canvasSize.width
    canvas.height = canvasSize.height
    const context = canvas.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, canvas.width, canvas.height)
    if (isOriginal && sourceRef.current) {
      context.putImageData(new ImageData(new Uint8ClampedArray(sourceRef.current.pixels), sourceRef.current.width, sourceRef.current.height), 0, 0)
      return
    }
    layers.forEach((layer) => {
      if (!layer.visible || layer.opacity <= 0) return
      const layerCanvas = document.createElement('canvas')
      layerCanvas.width = canvasSize.width
      layerCanvas.height = canvasSize.height
      const layerContext = layerCanvas.getContext('2d')
      if (!layerContext) return
      const tinted = new Uint8ClampedArray(layer.pixels)
      const [r, g, b] = hexToRgb(layer.color)
      for (let i = 0; i < tinted.length; i += 4) {
        if (tinted[i + 3] > 0) {
          tinted[i] = r
          tinted[i + 1] = g
          tinted[i + 2] = b
        }
      }
      layerContext.putImageData(new ImageData(tinted, canvasSize.width, canvasSize.height), 0, 0)
      context.globalAlpha = layer.opacity
      context.drawImage(layerCanvas, 0, 0)
      context.globalAlpha = 1
    })
  }, [canvasSize, isOriginal, layers])

  useEffect(() => { drawPreview() }, [drawPreview])

  const processImage = useCallback(async (source: string, name: string) => {
    setIsProcessing(true)
    try {
      const image = await imageFromSource(source)
      const maxSize = 820
      const scale = Math.min(1, maxSize / Math.max(image.naturalWidth, image.naturalHeight))
      const width = Math.max(1, Math.round(image.naturalWidth * scale))
      const height = Math.max(1, Math.round(image.naturalHeight * scale))
      const workCanvas = document.createElement('canvas')
      workCanvas.width = width
      workCanvas.height = height
      const workContext = workCanvas.getContext('2d', { willReadFrequently: true })
      if (!workContext) return
      workContext.drawImage(image, 0, 0, width, height)
      const imageData = workContext.getImageData(0, 0, width, height)
      const detected = buildLayers(imageData)
      sourceRef.current = { pixels: new Uint8ClampedArray(imageData.data), width, height, name }
      setCanvasSize({ width, height })
      setLayers(detected)
      setSelectedId(detected[0]?.id ?? '')
      setImageName(name)
      setIsOriginal(false)
      setNotice(`${detected.length} editable layers detected from ${name}`)
    } finally {
      setIsProcessing(false)
    }
  }, [])

  const loadDemo = useCallback(() => {
    void processImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(demoSvg)}`, 'demo-character.svg')
  }, [processImage])

  useEffect(() => { loadDemo() }, [loadDemo])

  const handleFile = (file?: File) => {
    if (!file || !file.type.startsWith('image/')) {
      setNotice('Choose a PNG, JPG, WEBP, or SVG image to begin')
      return
    }
    const reader = new FileReader()
    reader.onload = () => { if (typeof reader.result === 'string') void processImage(reader.result, file.name) }
    reader.readAsDataURL(file)
  }

  const updateLayer = (id: string, update: Partial<Layer>) => {
    setLayers((current) => current.map((layer) => layer.id === id ? { ...layer, ...update } : layer))
  }

  const moveLayer = (id: string, direction: -1 | 1) => {
    setLayers((current) => {
      const index = current.findIndex((layer) => layer.id === id)
      const target = index + direction
      if (index < 0 || target < 0 || target >= current.length) return current
      const next = [...current]
      const [moved] = next.splice(index, 1)
      next.splice(target, 0, moved)
      return next
    })
  }

  const resetEdits = () => {
    setLayers((current) => [...current].sort((a, b) => b.pixelCount - a.pixelCount).map((layer) => ({ ...layer, color: layer.originalColor, opacity: 1, visible: true })))
    setIsOriginal(false)
    setNotice('Layer edits reset — source image preserved')
  }

  const exportPng = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.toBlob((blob) => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `${sourceLabel || 'layerforge-artwork'}-edited.png`
      anchor.click()
      URL.revokeObjectURL(url)
      setNotice('PNG export ready — your edited composition was downloaded')
    }, 'image/png')
  }

  const exportArtwork = (format: ExportFormat = exportFormat) => {
    const baseName = sourceLabel || 'layerforge-artwork'
    if (format === 'png') { exportPng(); return }
    if (format === 'svg') {
      downloadBlob(`${baseName}-layers.svg`, exportSvg(layers, canvasSize.width, canvasSize.height))
      setNotice('Layered SVG exported — named layer groups are ready for Illustrator or Inkscape')
      return
    }
    const canvas = canvasRef.current
    if (!canvas) return
    const flattened = document.createElement('canvas'); flattened.width = canvasSize.width; flattened.height = canvasSize.height
    const context = flattened.getContext('2d'); if (!context) return
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, flattened.width, flattened.height); context.drawImage(canvas, 0, 0)
    const composite = context.getImageData(0, 0, flattened.width, flattened.height)
    if (format === 'psd') {
      downloadBlob(`${baseName}-layers.psd`, exportPsd(layers, canvasSize.width, canvasSize.height, composite))
      setNotice('Layered PSD exported — individual detected regions are available in Photoshop')
    } else {
      downloadBlob(`${baseName}-artwork.eps`, exportEps(canvasSize.width, canvasSize.height, composite))
      setNotice('EPS exported — Illustrator-compatible flattened artwork downloaded')
    }
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragActive(false)
    handleFile(event.dataTransfer.files[0])
  }

  const activeColor = selectedLayer?.color ?? '#B78CFF'
  const colorRgb = hexToRgb(activeColor)
  const selectedPercent = selectedLayer ? Math.round(selectedLayer.opacity * 100) : 100

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-mark"><Icon name="spark" size={19} /></div>
          <div>
            <div className="brand-name">LayerForge</div>
            <div className="brand-subtitle">CARTOON LAYER STUDIO</div>
          </div>
        </div>
        <div className="topbar-center"><span className="status-dot" /> Local workspace <span className="status-divider" /> v0.1 preview</div>
        <div className="topbar-actions">
          <button className="ghost-button" onClick={resetEdits}><Icon name="refresh" size={16} /> Reset edits</button>
          <div className="export-control"><select value={exportFormat} onChange={(event) => setExportFormat(event.target.value as ExportFormat)} aria-label="Export format"><option value="png">PNG</option><option value="svg">SVG layers</option><option value="psd">PSD layers</option><option value="eps">EPS</option></select><button className="primary-button" onClick={() => exportArtwork()}><Icon name="download" size={16} /> Export</button></div>
          <button className="avatar-button" aria-label="Workspace settings"><Icon name="settings" size={17} /></button>
        </div>
      </header>

      <main className="studio-shell">
        <aside className="left-rail">
          <div className="rail-section-label">PROJECT</div>
          <button className="project-card active"><span className="project-thumb"><Icon name="image" size={18} /></span><span className="project-copy"><strong>{sourceLabel}</strong><small>{canvasSize.width} × {canvasSize.height}</small></span><Icon name="chevron" size={15} /></button>
          <button className="rail-link" onClick={loadDemo}><Icon name="undo" size={17} /> <span>Load demo artwork</span></button>
          <button className="rail-link" onClick={() => fileInputRef.current?.click()}><Icon name="upload" size={17} /> <span>Import another image</span></button>
          <div className="rail-divider" />
          <div className="rail-section-label">WORKSPACE</div>
          <button className="rail-link selected"><Icon name="layers" size={17} /> <span>Layer stack</span><em>{layers.length}</em></button>
          <button className="rail-link"><Icon name="wand" size={17} /> <span>Illustration pass</span><span className="soon-tag">SOON</span></button>
          <button className="rail-link"><Icon name="settings" size={17} /> <span>Preferences</span></button>
          <div className="rail-spacer" />
          <div className="rail-tip"><div className="tip-icon"><Icon name="info" size={16} /></div><div><strong>Best with clean art</strong><p>Flat colors and visible outlines produce the most editable layers.</p></div></div>
          <div className="rail-footer"><span className="footer-swatch" /> Built for animation artists</div>
        </aside>

        <section className="workspace">
          <div className="workspace-heading">
            <div><div className="eyebrow"><span>EDITOR</span><span className="slash">/</span><span>{isOriginal ? 'ORIGINAL PREVIEW' : 'COMPOSITE PREVIEW'}</span></div><h1>Shape your story.</h1><p>Turn a flat frame into a flexible illustration stack.</p></div>
            <div className="heading-meta"><span className="meta-pill"><span className="mini-dot purple" /> {visibleCount} visible layers</span><span className="meta-pill"><span className="mini-dot mint" /> {Math.round(totalPixels / 1000)}k pixels mapped</span></div>
          </div>
          <div className="canvas-stage-wrap">
            <div className="canvas-toolbar"><div className="toolbar-group"><button className={`toolbar-button ${!isOriginal ? 'active' : ''}`} onClick={() => setIsOriginal(false)}><Icon name="layers" size={15} /> Edited</button><button className={`toolbar-button ${isOriginal ? 'active' : ''}`} onClick={() => setIsOriginal(true)}><Icon name="image" size={15} /> Original</button></div><div className="toolbar-note"><span className="pulse-dot" /> {isProcessing ? 'Analyzing artwork…' : notice}</div><button className="toolbar-button icon-only" onClick={loadDemo} aria-label="Reload demo"><Icon name="refresh" size={15} /></button></div>
            <div className={`canvas-stage ${dragActive ? 'drag-active' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragActive(true) }} onDragLeave={() => setDragActive(false)} onDrop={handleDrop}>
              <div className="stage-grid" />
              <canvas ref={canvasRef} className="preview-canvas" />
              {isProcessing && <div className="processing-overlay"><div className="spinner" /><span>Finding visual regions</span></div>}
              {dragActive && <div className="drop-overlay"><Icon name="upload" size={26} /><strong>Drop artwork to analyze</strong><span>PNG, JPG, WEBP or SVG</span></div>}
              {!isProcessing && <div className="canvas-caption"><span className="caption-chip"><span className="tiny-check"><Icon name="check" size={10} /></span> Auto-detected</span><span>Drag an image here to replace</span></div>}
            </div>
          </div>
          <div className="workspace-footer"><div className="footer-file"><span className="file-icon"><Icon name="image" size={16} /></span><div><strong>{imageName}</strong><small>Source stays local in your browser</small></div></div><div className="footer-actions"><button className="subtle-button" onClick={() => fileInputRef.current?.click()}><Icon name="upload" size={15} /> Replace image</button><button className="subtle-button" onClick={() => exportArtwork()}><Icon name="download" size={15} /> Download {exportFormat.toUpperCase()}</button></div></div>
        </section>

        <aside className="inspector">
          <div className="inspector-top"><div><div className="eyebrow">STACK / {layers.length.toString().padStart(2, '0')} LAYERS</div><h2>Layer stack</h2></div><button className="square-button" onClick={() => setNotice('Layer detection runs automatically on import')} aria-label="Layer information"><Icon name="info" size={16} /></button></div>
          <div className="stack-actions"><button className="detect-button" onClick={() => { if (sourceRef.current) { const data = new ImageData(new Uint8ClampedArray(sourceRef.current.pixels), sourceRef.current.width, sourceRef.current.height); const next = buildLayers(data); setLayers(next); setSelectedId(next[0]?.id ?? ''); setNotice(`${next.length} layers re-detected from source`) } }}><Icon name="wand" size={15} /> Re-detect layers</button><span className="stack-count">{layers.length} regions</span></div>
          <div className="layer-list">{layers.map((layer, index) => <div key={layer.id} className={`layer-row ${selectedLayer?.id === layer.id ? 'selected' : ''}`} onClick={() => setSelectedId(layer.id)}><button className="visibility-button" onClick={(event) => { event.stopPropagation(); updateLayer(layer.id, { visible: !layer.visible }) }} aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}><Icon name={layer.visible ? 'eye' : 'eyeoff'} size={16} /></button><span className="layer-color" style={{ backgroundColor: layer.color, boxShadow: layer.color.toLowerCase() === '#f6f0ff' ? 'inset 0 0 0 1px rgba(45,34,75,.16)' : undefined }} /><span className="layer-name"><strong>{layer.name}</strong><small>{kindLabels[layer.kind]} · {Math.round(layer.pixelCount / Math.max(1, totalPixels) * 100)}%</small></span><div className="layer-order"><button disabled={index === 0} onClick={(event) => { event.stopPropagation(); moveLayer(layer.id, -1) }} aria-label="Move layer up"><Icon name="arrowUp" size={13} /></button><button disabled={index === layers.length - 1} onClick={(event) => { event.stopPropagation(); moveLayer(layer.id, 1) }} aria-label="Move layer down"><Icon name="arrowDown" size={13} /></button></div><Icon name="grip" size={17} /></div>)}</div>
          <div className="inspector-divider" />
          {selectedLayer ? <div className="properties"><div className="properties-heading"><div><div className="eyebrow">SELECTED REGION</div><h3>{selectedLayer.name}</h3></div><span className="selected-index">{String(layers.indexOf(selectedLayer) + 1).padStart(2, '0')}</span></div><div className="property-section"><div className="property-label-row"><label>Opacity</label><span>{selectedPercent}%</span></div><input className="range-input" type="range" min="0" max="1" step="0.01" value={selectedLayer.opacity} onChange={(event) => updateLayer(selectedLayer.id, { opacity: Number(event.target.value) })} /></div><div className="property-section"><div className="property-label-row"><label>Fill color</label><span className="hex-label">{selectedLayer.color.toUpperCase()}</span></div><div className="color-control"><input className="color-picker" type="color" value={selectedLayer.color} onChange={(event) => updateLayer(selectedLayer.id, { color: event.target.value })} /><div className="color-readout"><strong>{selectedLayer.color.toUpperCase()}</strong><small>Original {selectedLayer.originalColor.toUpperCase()}</small></div><div className="rgb-readout"><span>R <b>{colorRgb[0]}</b></span><span>G <b>{colorRgb[1]}</b></span><span>B <b>{colorRgb[2]}</b></span></div></div></div><div className="property-section"><div className="property-label-row"><label>Region status</label><span className="status-label"><span className="mini-dot mint" /> editable</span></div><div className="status-box"><Icon name="check" size={15} /><span>Color mask is ready for illustration edits</span></div></div></div> : <div className="empty-inspector">Import an image to inspect its visual regions.</div>}
          <div className="inspector-bottom"><button className="wide-reset" onClick={resetEdits}><Icon name="refresh" size={15} /> Reset all layer edits</button></div>
        </aside>
      </main>
      <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={(event: ChangeEvent<HTMLInputElement>) => handleFile(event.target.files?.[0])} />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
