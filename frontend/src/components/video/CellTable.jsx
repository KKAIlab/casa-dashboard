import { useState } from 'react'
import { CLASSES } from './classes'
import { CASA_PARAMS } from '../../utils/constants'

const COLS = ['ID', 'Class', ...CASA_PARAMS, 'Duration_s']

export default function CellTable({ cells, classOf, selectedId, onSelect }) {
  const [sort, setSort] = useState({ key: 'VCL', dir: -1 })
  const val = (c, k) => (k === 'Class' ? classOf(c.ID) : c[k])
  const rows = [...cells].sort((a, b) => {
    const x = val(a, sort.key), y = val(b, sort.key)
    return (x < y ? -1 : x > y ? 1 : 0) * sort.dir
  })
  return (
    <div className="bg-white rounded-xl border p-4">
      <h3 className="font-semibold text-sm mb-2">Tracked cells ({cells.length})</h3>
      <div className="overflow-auto max-h-80">
        <table className="w-full text-xs tabular-nums">
          <thead className="sticky top-0 bg-white">
            <tr className="text-gray-600 text-right">
              {COLS.map(k => (
                <th key={k} className="py-1.5 px-2 font-medium" aria-sort={sort.key === k ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}>
                  <button className="hover:underline" onClick={() => setSort(s => ({ key: k, dir: s.key === k ? -s.dir : -1 }))}>
                    {k === 'Duration_s' ? 'Time (s)' : k}{sort.key === k ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(c => (
              <tr key={c.ID} className={`border-t text-right cursor-pointer ${c.ID === selectedId ? 'bg-blue-50' : 'hover:bg-gray-50'}`} onClick={() => onSelect(c.ID)}>
                <td className="py-1 px-2"><button className="text-blue-700" aria-label={`Select cell ${c.ID}`}>#{c.ID}</button></td>
                <td className="py-1 px-2 whitespace-nowrap"><span className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: CLASSES[classOf(c.ID)].line }} />{classOf(c.ID)}</td>
                {CASA_PARAMS.map(p => <td key={p} className="py-1 px-2">{c.Type === 99 ? c[p].toFixed(p.length === 3 && ['LIN', 'STR', 'WOB'].includes(p) ? 2 : 1) : '–'}</td>)}
                <td className="py-1 px-2">{c.Duration_s.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
