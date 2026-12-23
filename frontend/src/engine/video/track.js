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
