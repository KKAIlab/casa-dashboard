import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useDB } from '../hooks/useDB'
import { useAppState } from '../context/AppContext'
import { CONFIG } from '../engine/config'
import { clipWarnings } from '../engine/video'
import { decodeVideo } from '../engine/video/decode'
import { parseTracksFile } from '../engine/video/tracksFile'
import { rowsToCSV, downloadText } from '../engine/exporter'
import { runJob } from '../workers/client'
import { CLASSES } from '../components/video/classes'
import TrackViewer from '../components/video/TrackViewer'
import PathInspector from '../components/video/PathInspector'
import LinkedScatter from '../components/video/LinkedScatter'
import CellTable from '../components/video/CellTable'
import VideoQueue from '../components/video/VideoQueue'

const BASE = import.meta.env.BASE_URL || '/'
let nextId = 1

function ClipView({ item, footage }) {
  const { data, warnings = [] } = item
  const db = useDB()
  const { dispatch } = useAppState()
  const navigate = useNavigate()
  const [vapCut, setVapCut] = useState(CONFIG.WHO_PROGRESSIVE_VAP)
  const [vslCut, setVslCut] = useState(CONFIG.WHO_PROGRESSIVE_VSL)
  const [hidden, setHidden] = useState(() => new Set())
  const [brushed, setBrushed] = useState(null)
  const [selectedId, setSelectedId] = useState(() => {
    // Open on a long, clearly swimming cell so the inspector is not empty.
    const best = [...data.cells].filter(c => c.Type === 99).sort((a, b) => b.VSL * b.Duration_s - a.VSL * a.Duration_s)[0]
    return best?.ID ?? null
  })
  const [saveError, setSaveError] = useState('')

  const classes = useMemo(() => new Map(data.cells.map(c => [c.ID,
    c.Type !== CONFIG.MOTILE_TYPE ? 'IM' : c.VAP >= vapCut || c.VSL >= vslCut ? 'PR' : 'NP'])), [data, vapCut, vslCut])
  const classOf = useCallback(id => classes.get(id), [classes])
  const isVisible = useCallback(id => (brushed ? brushed.has(id) : !hidden.has(classes.get(id))), [brushed, hidden, classes])

  // Weighted by time in view, matching the summary the engine reports.
  const share = useMemo(() => {
    const t = { PR: 0, NP: 0, IM: 0 }
    data.tracks.forEach(k => { t[classes.get(k.id)] += k.xs.length })
    const total = t.PR + t.NP + t.IM || 1
    return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, (100 * v) / total]))
  }, [data, classes])

  const motile = useMemo(() => data.cells.filter(c => c.Type === CONFIG.MOTILE_TYPE), [data])
  const selected = data.tracks.find(t => t.id === selectedId)
  const toggle = k => { setBrushed(null); setHidden(prev => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n }) }
  const mean = p => (motile.length ? motile.reduce((s, c) => s + c[p], 0) / motile.length : NaN)
  const csv = () => rowsToCSV(data.cells.map(c => ({ ...c, WHO_Class: classes.get(c.ID) })))

  const save = async () => {
    try {
      const id = await db.uploadDataset({
        name: data.name, genotype: 'video', mouseId: data.name, group: data.name,
        csvText: rowsToCSV(data.cells), totalSperm: data.cells.length, motileSperm: motile.length,
      })
      dispatch({ type: 'SELECT_DATASET', payload: id })
      navigate('/analysis')
    } catch (err) { setSaveError(`Could not save: ${err.message}`) }
  }

  return (
    <div className="space-y-4">
      <div className="grid xl:grid-cols-[minmax(0,1fr)_20rem] gap-4 items-start">
        <div className="space-y-3">
          <TrackViewer data={data} footage={footage} classOf={classOf} isVisible={isVisible} selectedId={selectedId} onSelect={setSelectedId} />
          {warnings.length > 0 && (
            <ul className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 space-y-1">{warnings.map(w => <li key={w}>{w}</li>)}</ul>
          )}
          {data.credit && <p className="text-xs text-gray-600">{data.credit} {data.scaleNote}</p>}
        </div>
        {selected ? (
          <PathInspector track={selected} cell={data.cells.find(c => c.ID === selectedId)} cls={classOf(selectedId)} data={data} onClear={() => setSelectedId(null)} />
        ) : (
          <p className="bg-white rounded-xl border p-6 text-sm text-gray-600">Click a cell in the video to see its path and how each velocity is measured.</p>
        )}
      </div>

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <div className="bg-white rounded-xl border p-4 space-y-4">
          <div>
            <h3 className="font-semibold text-sm">Motility classes</h3>
            <p className="text-xs text-gray-600">Share of cells in view, averaged over the clip. Click a class to hide or show it.</p>
          </div>
          <div className="flex gap-0.5 h-5" aria-hidden="true">
            {Object.entries(CLASSES).map(([k, c]) => share[k] > 0 && <div key={k} className="rounded-sm transition-all" style={{ width: `${share[k]}%`, background: c.line, opacity: hidden.has(k) ? 0.25 : 1 }} />)}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {Object.entries(CLASSES).map(([k, c]) => (
              <button key={k} aria-pressed={!hidden.has(k)} onClick={() => toggle(k)} className={`text-left border rounded-lg p-2 hover:bg-gray-50 ${hidden.has(k) ? 'opacity-50' : ''}`}>
                <span className="flex items-center gap-1.5 text-xs text-gray-600"><span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: c.line }} />{c.label}</span>
                <span className="text-xl font-semibold tabular-nums">{share[k].toFixed(1)}%</span>
              </button>
            ))}
          </div>
          <div className="space-y-2 border-t pt-3">
            <p className="text-xs text-gray-600">Progressive if either speed reaches its cutoff. Move them to see how the result depends on the definition.</p>
            {[['VAP', vapCut, setVapCut], ['VSL', vslCut, setVslCut]].map(([k, v, set]) => (
              <label key={k} className="flex items-center gap-3 text-xs">
                <span className="w-8 font-medium">{k}</span>
                <input type="range" className="flex-1" min={5} max={80} value={v} onChange={e => set(Number(e.target.value))} />
                <span className="tabular-nums w-16 text-right">≥ {v} µm/s</span>
              </label>
            ))}
            {(vapCut !== CONFIG.WHO_PROGRESSIVE_VAP || vslCut !== CONFIG.WHO_PROGRESSIVE_VSL) && (
              <button className="text-xs text-blue-700 hover:underline" onClick={() => { setVapCut(CONFIG.WHO_PROGRESSIVE_VAP); setVslCut(CONFIG.WHO_PROGRESSIVE_VSL) }}>Reset cutoffs</button>
            )}
          </div>
          <dl className="grid grid-cols-4 gap-2 border-t pt-3">
            {[['Cells per field', data.summary.cellsPerField.toFixed(1)], ['Mean VCL', mean('VCL').toFixed(1)], ['Mean VSL', mean('VSL').toFixed(1)], ['Mean VAP', mean('VAP').toFixed(1)]].map(([k, v]) => (
              <div key={k}><dt className="text-xs text-gray-600">{k}</dt><dd className="font-semibold tabular-nums">{v === 'NaN' ? '–' : v}</dd></div>
            ))}
          </dl>
          <p className="text-xs text-gray-600">Means cover motile cells, in µm/s.</p>
        </div>
        {motile.length > 0 && <LinkedScatter cells={motile} classOf={classOf} selectedId={selectedId} onSelect={setSelectedId} brushed={brushed} onBrush={setBrushed} />}
      </div>

      <CellTable cells={data.cells} classOf={classOf} selectedId={selectedId} onSelect={setSelectedId} />
      <div className="flex flex-wrap items-center gap-3">
        <button className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50" disabled={motile.length < 20} onClick={save}>Open in Cluster Analysis</button>
        <button className="px-4 py-2 border bg-white rounded-lg text-sm hover:bg-gray-50" onClick={() => downloadText(csv(), `${data.name}_cells.csv`)}>Download cells CSV</button>
        {motile.length < 20 && <p className="text-xs text-gray-600">Clustering needs at least 20 motile cells.</p>}
        {saveError && <p role="alert" className="text-sm text-red-700">{saveError}</p>}
      </div>
    </div>
  )
}

export default function Explorer() {
  const [mode, setMode] = useState('demo')
  const [demo, setDemo] = useState(null)
  const [demoError, setDemoError] = useState('')
  const [items, setItems] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [busy, setBusy] = useState(false)
  // Only the latest clip keeps its pixels; 80 decoded videos would not fit in memory.
  const [pixels, setPixels] = useState({ id: null, frames: null })
  const stopRef = useRef(false)

  useEffect(() => {
    let live = true
    fetch(`${BASE}demo/visem11.json`)
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() })
      .then(data => { if (live) setDemo({ id: 'demo', data }) })
      .catch(err => { if (live) setDemoError(`The demo could not be loaded (${err.message}).`) })
    return () => { live = false; stopRef.current = true }
  }, [])
  const demoFootage = useMemo(() => demo && { urls: demo.data.video.map(v => `${BASE}demo/${v}`) }, [demo])
  const ownFootage = useMemo(() => (pixels.frames && pixels.id === activeId ? { frames: pixels.frames } : null), [pixels, activeId])

  const run = async (files, s) => {
    stopRef.current = false
    setBusy(true)
    const queued = files.map(file => ({ id: nextId++, name: file.name, status: 'Waiting', file }))
    setItems(prev => [...prev, ...queued.map(({ id, name, status }) => ({ id, name, status }))])
    const patch = (id, p) => setItems(prev => prev.map(it => (it.id === id ? { ...it, ...p } : it)))
    for (const { id, name, file } of queued) {
      if (stopRef.current) { patch(id, { status: 'Stopped' }); continue }
      try {
        const base = name.replace(/\.[^.]+$/, '')
        if (/\.json$/i.test(name)) {
          const data = parseTracksFile(await file.text())
          patch(id, { status: null, data: { ...data, name: data.name || base } })
          setActiveId(id)
          continue
        }
        patch(id, { status: 'Decoding (the first video also loads a 32 MB decoder)…' })
        const { clip, info, umPerPx, truncated } = await decodeVideo(file, s)
        const fps = s.fps || info.fps
        if (!fps) throw new Error('The file does not state a frame rate; enter it above')
        const { clip: back, ...r } = await runJob('video', [clip, { fps, umPerPx, headUm: s.headUm, polarity: s.polarity, contrast: s.contrast, immotileSpread: s.immotileSpread, correctDrift: s.correctDrift }], {
          transfer: [clip.frames.buffer],
          onProgress: p => patch(id, { status: `Tracking ${Math.round(p * 100)}%` }),
        })
        const warnings = clipWarnings({ fps, summary: r.summary, correctDrift: s.correctDrift, uneven: !s.fps && info.uneven })
        if (truncated) warnings.push(`Only the first ${(back.count / fps).toFixed(1)} s were analysed to stay within browser memory.`)
        setPixels({ id, frames: back.frames })
        patch(id, { status: null, warnings, data: { name: base, fps, count: back.count, width: back.width, height: back.height, umPerPx, ...r } })
        setActiveId(id)
      } catch (err) { patch(id, { status: null, error: err.message }) }
    }
    setBusy(false)
  }

  const active = items.find(it => it.id === activeId)
  const done = items.filter(it => it.data)
  const exportSummary = () => downloadText(rowsToCSV(done.map(it => {
    const { name, fps, umPerPx, summary } = it.data
    return { Video: name, fps, umPerPx, ...summary, warnings: (it.warnings || []).join(' | ') }
  })), 'video_summary.csv')

  return (
    <div className="space-y-4 max-w-screen-2xl">
      <div className="flex flex-wrap justify-between items-end gap-3">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Motility Explorer</h2>
          <p className="text-sm text-gray-600 mt-1">From microscope video to single-cell kinematics: detect, track and measure every sperm.</p>
        </div>
        <div className="flex rounded-lg border bg-white p-1 text-sm" role="group" aria-label="Source">
          {[['demo', 'Demo recording'], ['own', 'Your videos']].map(([k, label]) => (
            <button key={k} aria-pressed={mode === k} className={`px-3 py-1.5 rounded-md ${mode === k ? 'bg-blue-600 text-white' : 'hover:bg-gray-100'}`} onClick={() => setMode(k)}>{label}</button>
          ))}
        </div>
      </div>
      {mode === 'demo' ? (
        demo ? <ClipView key="demo" item={demo} footage={demoFootage} /> : <p className="text-sm text-gray-600">{demoError || 'Loading the demo…'}</p>
      ) : (<>
        <VideoQueue items={items} activeId={activeId} busy={busy} onRun={run} onOpen={setActiveId} onStop={() => { stopRef.current = true }} />
        {done.length > 1 && <button className="px-4 py-2 border bg-white rounded-lg text-sm hover:bg-gray-50" onClick={exportSummary}>Download summary of {done.length} videos (CSV)</button>}
        {active && <ClipView key={active.id} item={active} footage={ownFootage} />}
      </>)}
    </div>
  )
}
