import { useRef, useState } from 'react'
import { VIDEO_DEFAULTS } from '../../engine/video'

const KEY = 'casa.videoSettings'
const DEFAULTS = {
  umPerPx: '', fps: '', seconds: 10, headUm: VIDEO_DEFAULTS.headUm, polarity: 'auto', contrast: VIDEO_DEFAULTS.contrast,
  immotileSpread: VIDEO_DEFAULTS.immotileSpread, correctDrift: false,
}
function stored() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return DEFAULTS }
}

export default function VideoQueue({ items, activeId, busy, onRun, onOpen, onStop }) {
  const [s, setS] = useState(stored)
  const [files, setFiles] = useState([])
  const [over, setOver] = useState(false)
  const inputRef = useRef(null)
  const set = (k, v) => setS(prev => {
    const next = { ...prev, [k]: v }
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private mode */ }
    return next
  })
  const field = (k, label, props) => (
    <label className="text-xs text-gray-600">{label}
      <input type="number" className="mt-1 block w-full border rounded-lg px-2 py-1.5 text-sm text-gray-900" value={s[k]} onChange={e => set(k, e.target.value)} {...props} />
    </label>
  )
  const needsScale = files.some(f => !/\.json$/i.test(f.name)) && !(Number(s.umPerPx) > 0)
  const run = () => {
    onRun(files, {
      ...s, umPerPx: Number(s.umPerPx), fps: Number(s.fps) || null, seconds: Number(s.seconds) || 10,
      headUm: Number(s.headUm) || VIDEO_DEFAULTS.headUm, contrast: Number(s.contrast), immotileSpread: Number(s.immotileSpread),
    })
    setFiles([])
  }

  return (
    <div className="bg-white rounded-xl border p-4 space-y-4">
      <div className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors ${over ? 'border-blue-500 bg-blue-50' : 'border-gray-300'}`}
        onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); setFiles([...e.dataTransfer.files]) }}>
        <button className="px-4 py-2 border rounded-lg text-sm font-medium hover:bg-gray-50" onClick={() => inputRef.current.click()}>Choose videos</button>
        <input ref={inputRef} type="file" multiple className="hidden" accept="video/*,.avi,.mkv,.tif,.tiff,.json" onChange={e => { setFiles([...e.target.files]); e.target.value = '' }} />
        <p className="text-xs text-gray-600 mt-2">
          {files.length ? `${files.length} selected: ${files.slice(0, 3).map(f => f.name).join(', ')}${files.length > 3 ? '…' : ''}`
            : 'Or drop them here: AVI, MP4, MOV, MKV, TIFF, or a tracks JSON. Files stay on this computer.'}
        </p>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {field('umPerPx', 'Pixel size (µm/px), required', { step: 0.01, min: 0, placeholder: 'camera pixel ÷ magnification' })}
        {field('fps', 'Frame rate override (fps)', { min: 1, placeholder: 'from file' })}
        {field('seconds', 'Analyse first (s)', { min: 1, max: 60 })}
        {field('headUm', 'Head length (µm); mouse ≈ 8', { step: 0.5, min: 1 })}
        <label className="text-xs text-gray-600">Heads appear
          <select className="mt-1 block w-full border rounded-lg px-2 py-1.5 text-sm text-gray-900" value={s.polarity} onChange={e => set('polarity', e.target.value)}>
            <option value="auto">Detect automatically</option><option value="bright">Bright</option><option value="dark">Dark</option>
          </select>
        </label>
        {field('contrast', 'Contrast cutoff (lower finds fainter)', { step: 0.05, min: 0.05, max: 0.95 })}
        {field('immotileSpread', 'Immotile below (µm RMS)', { step: 0.1, min: 0.1 })}
        <label className="text-xs text-gray-600 flex items-center gap-2 pt-4"><input type="checkbox" checked={s.correctDrift} onChange={e => set('correctDrift', e.target.checked)} />Correct field drift</label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50" disabled={!files.length || busy || needsScale} onClick={run}>
          {files.length > 1 ? `Analyse ${files.length} files` : 'Analyse'}
        </button>
        {busy && <button className="text-sm text-blue-700 hover:underline" onClick={onStop}>Stop after this file</button>}
        {needsScale && <p className="text-xs text-gray-600">Enter the pixel size first; every velocity depends on it.</p>}
      </div>
      {items.length > 0 && (
        <ul className="divide-y border-t text-sm">
          {items.map(it => (
            <li key={it.id} className={`py-2 px-2 flex flex-wrap items-center gap-x-4 gap-y-1 ${it.id === activeId ? 'bg-blue-50' : ''}`}>
              <span className="font-medium break-all">{it.name}</span>
              <span className={`text-xs ${it.error ? 'text-red-700' : 'text-gray-600'}`} role={it.error ? 'alert' : undefined}>
                {it.error || it.status || `${it.data.summary.tracks} cells, ${it.data.summary.motile_pct.toFixed(0)}% motile`}
              </span>
              {it.data && it.id !== activeId && <button className="ml-auto text-xs text-blue-700 hover:underline" onClick={() => onOpen(it.id)}>Open</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
