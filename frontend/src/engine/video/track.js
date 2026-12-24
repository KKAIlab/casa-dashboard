// Frame-to-frame linking: globally sorted nearest-neighbour assignment against a
// constant-velocity prediction, bridging short detection gaps.
export function linkDetections(detections, { gatePx, headPx, maxGap = 3 }) {
  const finished = []
  let active = []

  detections.forEach((dets, f) => {
    const strict = [], loose = []
    active.forEach((t, ti) => {
      const pts = t.points
      const last = pts[pts.length - 1]
      const gap = f - last.f
      const ref = pts[Math.max(0, pts.length - 5)]
      const span = last.f - ref.f
      const vx = span ? (last.x - ref.x) / span : 0
      const vy = span ? (last.y - ref.y) / span : 0
      const px = last.x + vx * gap, py = last.y + vy * gap
      const reach = gatePx * gap
      const predReach = Math.min(reach, Math.max(0.6 * reach, 0.6 * headPx))
      dets.forEach((d, di) => {
        const dLast = Math.hypot(d.x - last.x, d.y - last.y)
        if (dLast > reach) return
        const dPred = Math.hypot(d.x - px, d.y - py)
        if (pts.length < 4 || dPred <= predReach) strict.push([dPred, ti, di])
        else loose.push([dLast, ti, di])
      })
    })
    const usedT = new Set(), usedD = new Set()
    // Fast heads zigzag, so the prediction overshoots at every turn. Whatever the
    // prediction leaves unmatched is linked by reachable distance alone.
    for (const pairs of [strict, loose]) {
      pairs.sort((a, b) => a[0] - b[0])
      for (const [, ti, di] of pairs) {
        if (usedT.has(ti) || usedD.has(di)) continue
        usedT.add(ti); usedD.add(di)
        active[ti].points.push({ f, x: dets[di].x, y: dets[di].y })
      }
    }
    active = active.filter(t => {
      if (f - t.points[t.points.length - 1].f < maxGap) return true
      finished.push(t)
      return false
    })
    dets.forEach((d, di) => { if (!usedD.has(di)) active.push({ points: [{ f, x: d.x, y: d.y }] }) })
  })
  return [...finished, ...active].map(t => fillGaps(t.points))
}

function fillGaps(points) {
  const xs = [points[0].x], ys = [points[0].y]
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], gap = b.f - a.f
    for (let g = 1; g <= gap; g++) {
      xs.push(a.x + ((b.x - a.x) * g) / gap)
      ys.push(a.y + ((b.y - a.y) * g) / gap)
    }
  }
  return { start: points[0].f, xs, ys }
}

// Net swimming velocity (px/frame) over the last or first `n` steps of a track.
function endVelocity(t, n, atEnd) {
  const m = t.xs.length - 1, k = Math.min(n, m)
  if (k < 1) return { x: 0, y: 0 }
  const a = atEnd ? m - k : 0
  return { x: (t.xs[a + k] - t.xs[a]) / k, y: (t.ys[a + k] - t.ys[a]) / k }
}

// Whether the head leaves its own footprint within `n` steps of a track end.
// Unlike net velocity this also catches a head beating without advancing yet.
function endMoves(t, n, atEnd, headPx) {
  const m = t.xs.length - 1, k = Math.min(n, m)
  const o = atEnd ? m : 0, dir = atEnd ? -1 : 1
  for (let i = 1; i <= k; i++) {
    if (Math.hypot(t.xs[o + dir * i] - t.xs[o], t.ys[o + dir * i] - t.ys[o]) > 0.7 * headPx) return true
  }
  return false
}

/**
 * Join fragments of one cell: the second must start within 0.15 s of the first
 * ending, near where the first was heading, and swim with a similar velocity.
 * A moving fragment is never joined to a still one: that is a swimmer passing
 * an immotile cell.
 */
export function stitchTracks(tracks, { fps, headPx }) {
  const maxGap = Math.max(1, Math.round(0.15 * fps))
  const n = Math.max(4, Math.round(0.25 * fps))
  const still = headPx * 0.1 // px/frame; slower counts as not travelling
  const ends = tracks.map(t => ({
    end: t.start + t.xs.length - 1,
    out: endVelocity(t, n, true), in: endVelocity(t, n, false),
    movesOut: endMoves(t, n, true, headPx), movesIn: endMoves(t, n, false, headPx),
  }))
  const pairs = []
  tracks.forEach((a, i) => {
    if (a.xs.length < 5) return
    tracks.forEach((b, j) => {
      const gap = b.start - ends[i].end
      if (gap < 1 || gap > maxGap || b.xs.length < 5) return
      if (ends[i].movesOut !== ends[j].movesIn) return
      const v = ends[i].out, u = ends[j].in
      const fast = Math.max(Math.hypot(v.x, v.y), Math.hypot(u.x, u.y))
      if (fast > still && Math.hypot(v.x - u.x, v.y - u.y) > 0.6 * fast) return
      const m = a.xs.length - 1
      const miss = Math.hypot(b.xs[0] - a.xs[m] - v.x * gap, b.ys[0] - a.ys[m] - v.y * gap)
      if (miss <= (fast > still ? 1.8 : 0.6) * headPx) pairs.push([miss, i, j])
    })
  })
  pairs.sort((p, q) => p[0] - q[0])
  const next = new Map(), prev = new Set()
  for (const [, i, j] of pairs) if (!next.has(i) && !prev.has(j)) { next.set(i, j); prev.add(j) }

  return tracks.flatMap((t, i) => {
    if (prev.has(i)) return []
    const points = []
    for (let k = i; k !== undefined; k = next.get(k)) {
      const s = tracks[k]
      s.xs.forEach((x, q) => points.push({ f: s.start + q, x, y: s.ys[q] }))
    }
    return [fillGaps(points)]
  })
}
