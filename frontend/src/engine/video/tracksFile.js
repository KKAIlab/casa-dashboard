import { summarize } from './index.js'

const PARAMS = ['VCL', 'VSL', 'VAP', 'LIN', 'STR', 'WOB', 'ALH', 'BCF']
const nums = a => Array.isArray(a) && a.length > 1 && a.every(Number.isFinite)

// Validate a tracks JSON (written by scripts/analyze_videos.mjs --tracks).
export function parseTracksFile(text) {
  let d
  try { d = JSON.parse(text) } catch { throw new Error('Not a valid JSON file') }
  const ok = d && ['fps', 'count', 'width', 'height', 'umPerPx'].every(k => d[k] > 0) && Array.isArray(d.tracks) && Array.isArray(d.cells)
    && d.tracks.every(t => nums(t.xs) && nums(t.ys) && t.xs.length === t.ys.length && Number.isInteger(t.start) && ['PR', 'NP', 'IM'].includes(t.cls))
  if (!ok) throw new Error('Not a tracks file from analyze_videos.mjs')
  const byId = new Map(d.cells.map(c => [c.ID, c]))
  if (!d.tracks.every(t => byId.has(t.id) && PARAMS.every(p => Number.isFinite(byId.get(t.id)[p])))) throw new Error('Tracks and cells in this file do not match')
  return { ...d, summary: summarize(d.tracks, d.cells, d.count, d.summary && { driftSpeed: d.summary.driftSpeed }) }
}
