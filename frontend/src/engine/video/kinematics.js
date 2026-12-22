// CASA kinematics from one head trajectory (positions in µm, uniform frames).
//
// VCL  point-to-point path length / time
// VSL  first-to-last distance / time
// VAP  length of the moving-average path / time (window ≈ 1/6 s)
// ALH  2 × mean peak deviation of the head from the average path
// BCF  crossings of the average path per second

export function smoothingWindow(fps) {
  const n = Math.max(3, Math.round(fps / 6))
  return n % 2 ? n : n + 1
}

function smooth(a, win) {
  const half = (win - 1) / 2
  const out = []
  for (let i = half; i < a.length - half; i++) {
    let s = 0
    for (let j = i - half; j <= i + half; j++) s += a[j]
    out.push(s / win)
  }
  return out
}

// Average path used for VAP, for display.
export function averagePath(xs, ys, fps) {
  const win = smoothingWindow(fps)
  return { xs: smooth(xs, win), ys: smooth(ys, win) }
}

function pathLength(xs, ys) {
  let s = 0
  for (let i = 1; i < xs.length; i++) s += Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1])
  return s
}

// Median over 1-s windows of the RMS distance to the window centroid. Windowing
// stops slow drift from making a long immotile track look motile.
export function positionSpread(xs, ys, fps) {
  const win = Math.min(xs.length, Math.max(3, Math.round(fps)))
  const vals = []
  for (let s = 0; s + win <= xs.length; s += win) {
    let mx = 0, my = 0
    for (let i = s; i < s + win; i++) { mx += xs[i]; my += ys[i] }
    mx /= win; my /= win
    let v = 0
    for (let i = s; i < s + win; i++) v += (xs[i] - mx) ** 2 + (ys[i] - my) ** 2
    vals.push(Math.sqrt(v / win))
  }
  vals.sort((a, b) => a - b)
  return vals[Math.floor((vals.length - 1) / 2)]
}

export function computeKinematics(xs, ys, fps, { deadband = 0.1 } = {}) {
  const n = xs.length
  const T = (n - 1) / fps
  const VCL = pathLength(xs, ys) / T
  const VSL = Math.hypot(xs[n - 1] - xs[0], ys[n - 1] - ys[0]) / T

  const win = smoothingWindow(fps)
  const half = (win - 1) / 2
  const ax = smooth(xs, win), ay = smooth(ys, win)
  if (ax.length < 3) return null
  // Only full windows are used, so VAP covers a slightly shorter span than VCL/VSL;
  // keep the definitional order VSL <= VAP <= VCL.
  const VAP = Math.min(VCL, Math.max(VSL, pathLength(ax, ay) / ((ax.length - 1) / fps)))

  let crossings = 0, sign = 0, peak = 0
  const peaks = []
  for (let i = 0; i < ax.length; i++) {
    const a = Math.max(0, i - 1), b = Math.min(ax.length - 1, i + 1)
    const tx = ax[b] - ax[a], ty = ay[b] - ay[a]
    const len = Math.hypot(tx, ty)
    if (len === 0) continue
    const dev = (tx * (ys[i + half] - ay[i]) - ty * (xs[i + half] - ax[i])) / len
    if (Math.abs(dev) >= deadband) {
      const s = Math.sign(dev)
      if (sign && s !== sign) { crossings++; peaks.push(peak); peak = 0 }
      sign = s
    }
    peak = Math.max(peak, Math.abs(dev))
  }
  peaks.push(peak)
  // The first and last half-waves are cut off by the track ends.
  const whole = peaks.length > 2 ? peaks.slice(1, -1) : peaks
  const ALH = 2 * whole.reduce((s, v) => s + v, 0) / whole.length
  const BCF = crossings / ((ax.length - 1) / fps)

  return {
    VCL, VSL, VAP,
    LIN: VCL ? VSL / VCL : 0,
    STR: VAP ? VSL / VAP : 0,
    WOB: VCL ? VAP / VCL : 0,
    ALH, BCF,
  }
}
