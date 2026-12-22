import { useMemo, useState } from 'react'
import { averagePath } from '../../engine/video/kinematics'
import { CLASSES } from './classes'

const fmt = v => (Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2))
const SPEEDS = [
  { key: 'VCL', name: 'Curvilinear', color: '#257de0', help: 'actual head path' },
  { key: 'VAP', name: 'Average path', color: '#f47230', help: 'smoothed path' },
  { key: 'VSL', name: 'Straight line', color: '#00b894', help: 'first to last point' },
]
const OTHERS = [['LIN', 'VSL / VCL'], ['STR', 'VSL / VAP'], ['WOB', 'VAP / VCL'], ['ALH', 'µm, head swing'], ['BCF', 'Hz, beat crossings']]

// Shows how each velocity of one cell follows from its trajectory.
export default function PathInspector({ track, cell, cls, data, onClear }) {
  const [focus, setFocus] = useState(null)
  const paths = useMemo(() => {
    const avg = averagePath(track.xs, track.ys, data.fps)
    const x0 = Math.min(...track.xs), x1 = Math.max(...track.xs), y0 = Math.min(...track.ys), y1 = Math.max(...track.ys)
    const span = Math.max(x1 - x0, y1 - y0, 12 / data.umPerPx)
    const k = 220 / span
    const X = v => 120 + (v - (x0 + x1) / 2) * k, Y = v => 120 + (v - (y0 + y1) / 2) * k
    const line = (xs, ys) => xs.map((x, i) => `${X(x).toFixed(1)},${Y(ys[i]).toFixed(1)}`).join(' ')
    const n = track.xs.length - 1
    return { VCL: line(track.xs, track.ys), VAP: line(avg.xs, avg.ys), VSL: line([track.xs[0], track.xs[n]], [track.ys[0], track.ys[n]]), start: [X(track.xs[0]), Y(track.ys[0])] }
  }, [track, data])

  return (
    <div className="bg-white rounded-xl border p-4">
      <div className="flex justify-between items-start">
        <div>
          <h3 className="font-semibold">Cell #{track.id}</h3>
          <p className="text-xs text-gray-600 flex items-center gap-1.5 mt-0.5">
            <span className="w-2.5 h-2.5 rounded-full" style={{ background: CLASSES[cls].line }} />
            {CLASSES[cls].label}{cell.Hyperactivated ? ', hyperactivated' : ''}, tracked {cell.Duration_s.toFixed(1)} s
          </p>
        </div>
        <button className="text-xs text-blue-700 hover:underline" onClick={onClear}>Clear</button>
      </div>
      <svg viewBox="0 0 240 240" className="w-full max-w-72 mx-auto my-2" role="img" aria-label="Head path, average path and straight line of the selected cell">
        {SPEEDS.map(s => (
          <polyline key={s.key} points={paths[s.key]} fill="none" stroke={s.color} strokeLinejoin="round" strokeLinecap="round"
            strokeWidth={focus === s.key ? 3.5 : 2} opacity={focus && focus !== s.key ? 0.15 : 1} />
        ))}
        <circle cx={paths.start[0]} cy={paths.start[1]} r="4" fill="#fff" stroke="#374151" strokeWidth="1.5" />
      </svg>
      {cls === 'IM' ? (
        <p className="text-xs text-gray-600">Immotile: remaining movement is within localisation noise, so its velocities are set to 0.</p>
      ) : (<>
        <div className="space-y-1">
          {SPEEDS.map(s => (
            <button key={s.key} className={`w-full flex items-center gap-2 text-sm rounded px-2 py-1 text-left ${focus === s.key ? 'bg-gray-100' : 'hover:bg-gray-50'}`}
              onMouseEnter={() => setFocus(s.key)} onMouseLeave={() => setFocus(null)} onFocus={() => setFocus(s.key)} onBlur={() => setFocus(null)}>
              <span className="w-4 h-0.5" style={{ background: s.color }} />
              <span className="font-medium w-9">{s.key}</span>
              <span className="text-xs text-gray-500 flex-1">{s.name}: {s.help}</span>
              <span className="tabular-nums">{fmt(cell[s.key])} <span className="text-xs text-gray-500">µm/s</span></span>
            </button>
          ))}
        </div>
        <dl className="grid grid-cols-5 gap-1 mt-3 pt-3 border-t text-center">
          {OTHERS.map(([k, help]) => (
            <div key={k} title={help}><dt className="text-xs text-gray-500">{k}</dt><dd className="text-sm tabular-nums">{fmt(cell[k])}</dd></div>
          ))}
        </dl>
      </>)}
    </div>
  )
}
