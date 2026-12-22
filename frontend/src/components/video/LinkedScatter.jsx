import { useRef, useState } from 'react'
import { CLASSES } from './classes'
import { PARAM_INFO, CASA_PARAMS } from '../../utils/constants'

const W = 520, H = 320, L = 48, R = 12, T = 12, B = 40

function ticks(max) {
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw)
  const out = []
  for (let v = 0; v <= max * 1.0001; v += step) out.push(Number(v.toPrecision(6)))
  return out
}
const axisLabel = p => `${p}${PARAM_INFO[p].unit ? ` (${PARAM_INFO[p].unit})` : ''}`

// Motile cells only. Click a point to select it; drag a box to filter the video.
export default function LinkedScatter({ cells, classOf, selectedId, onSelect, brushed, onBrush }) {
  const [xKey, setX] = useState('VCL')
  const [yKey, setY] = useState('LIN')
  const [box, setBox] = useState(null)
  const [hover, setHover] = useState(null)
  const svgRef = useRef(null)

  const xMax = Math.max(...cells.map(c => c[xKey]), 0.1) * 1.05
  const yMax = Math.max(...cells.map(c => c[yKey]), 0.1) * 1.05
  const px = c => L + (c[xKey] / xMax) * (W - L - R)
  const py = c => H - B - (c[yKey] / yMax) * (H - T - B)
  const at = e => {
    const r = svgRef.current.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }
  }
  const nearest = p => {
    let best = null, d = 16
    for (const c of cells) { const v = Math.hypot(px(c) - p.x, py(c) - p.y); if (v < d) { d = v; best = c } }
    return best
  }
  const up = e => {
    if (!box) return
    const p = at(e)
    const [x0, x1] = [box.x0, p.x].sort((a, b) => a - b), [y0, y1] = [box.y0, p.y].sort((a, b) => a - b)
    setBox(null)
    if (x1 - x0 < 5 && y1 - y0 < 5) { onBrush(null); onSelect(nearest(p)?.ID ?? null); return }
    onBrush(new Set(cells.filter(c => px(c) >= x0 && px(c) <= x1 && py(c) >= y0 && py(c) <= y1).map(c => c.ID)))
  }
  const change = set => e => { set(e.target.value); onBrush(null); setHover(null) }
  const select = (value, set, label) => (
    <select aria-label={label} className="border rounded px-2 py-1 text-xs max-w-36" value={value} onChange={change(set)}>
      {CASA_PARAMS.map(p => <option key={p} value={p}>{p}: {PARAM_INFO[p].name}</option>)}
    </select>
  )

  return (
    <div className="bg-white rounded-xl border p-4">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <h3 className="font-semibold text-sm mr-auto">Motile cells</h3>
        {select(yKey, setY, 'Vertical axis')}<span className="text-xs text-gray-500">vs</span>{select(xKey, setX, 'Horizontal axis')}
      </div>
      <p className="text-xs text-gray-600 mb-1">
        {brushed ? <>{brushed.size} cells in the box, shown in the video. <button className="text-blue-700 hover:underline" onClick={() => onBrush(null)}>Clear box</button></>
          : 'Click a point to find that cell in the video, or drag a box to isolate a subpopulation.'}
      </p>
      <div className="relative">
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full select-none cursor-crosshair touch-none" role="img" aria-label={`${yKey} against ${xKey} for motile cells`}
          onPointerDown={e => { const p = at(e); e.currentTarget.setPointerCapture(e.pointerId); setBox({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }) }}
          onPointerMove={e => { const p = at(e); if (box) setBox({ ...box, x1: p.x, y1: p.y }); else setHover(nearest(p)) }}
          onPointerUp={up} onPointerCancel={() => setBox(null)} onPointerLeave={() => setHover(null)}>
          {ticks(yMax).map(v => <g key={v}><line x1={L} x2={W - R} y1={H - B - (v / yMax) * (H - T - B)} y2={H - B - (v / yMax) * (H - T - B)} stroke="#e5e7eb" /><text x={L - 6} y={H - B - (v / yMax) * (H - T - B) + 4} textAnchor="end" fontSize="11" fill="#6b7280">{v}</text></g>)}
          {ticks(xMax).map(v => <text key={v} x={L + (v / xMax) * (W - L - R)} y={H - B + 16} textAnchor="middle" fontSize="11" fill="#6b7280">{v}</text>)}
          <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke="#9ca3af" />
          <text x={(L + W - R) / 2} y={H - 6} textAnchor="middle" fontSize="12" fill="#374151">{axisLabel(xKey)}</text>
          <text transform={`translate(12 ${(T + H - B) / 2}) rotate(-90)`} textAnchor="middle" fontSize="12" fill="#374151">{axisLabel(yKey)}</text>
          {cells.map(c => (
            <circle key={c.ID} cx={px(c)} cy={py(c)} r={c.ID === selectedId ? 7 : 5} fill={CLASSES[classOf(c.ID)].line}
              stroke={c.ID === selectedId ? '#111827' : '#fff'} strokeWidth={2} opacity={brushed && !brushed.has(c.ID) ? 0.2 : 1} />
          ))}
          {box && <rect x={Math.min(box.x0, box.x1)} y={Math.min(box.y0, box.y1)} width={Math.abs(box.x1 - box.x0)} height={Math.abs(box.y1 - box.y0)} fill="#257de0" fillOpacity=".1" stroke="#257de0" />}
        </svg>
        {hover && !box && (
          <div className="absolute pointer-events-none bg-gray-900 text-white text-xs rounded px-2 py-1 -translate-x-1/2 -translate-y-full whitespace-nowrap"
            style={{ left: `${Math.min(85, Math.max(15, (px(hover) / W) * 100))}%`, top: `calc(${(py(hover) / H) * 100}% - 10px)` }}>
            #{hover.ID} {CLASSES[classOf(hover.ID)].label}<br />{xKey} {hover[xKey].toFixed(2)}, {yKey} {hover[yKey].toFixed(2)}
          </div>
        )}
      </div>
    </div>
  )
}
