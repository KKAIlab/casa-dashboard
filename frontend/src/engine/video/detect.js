// Sperm-head detection for one grayscale frame.
//
// Phase-contrast heads are compact blobs that differ from their surroundings.
// We band-pass the frame at head scale (Gaussian minus local mean), take local
// maxima, and measure each blob at half its own peak height. The per-blob level
// keeps the (dimmer) flagellum out of the centroid and lets us reject specks and
// round cells by area.

function gaussianKernel(sigma) {
  const r = Math.max(1, Math.ceil(sigma * 2.5))
  const k = new Float32Array(2 * r + 1)
  let sum = 0
  for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma)); sum += k[i + r] }
  for (let i = 0; i < k.length; i++) k[i] /= sum
  return { k, r }
}

export function quantile(values, q) {
  if (values.length === 0) return NaN
  const s = Float64Array.from(values).sort()
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))]
}

export function createDetector({ width: w, height: h, headPx }) {
  const n = w * h
  const { k, r } = gaussianKernel(Math.max(0.8, headPx * 0.2))
  const bgR = Math.max(3, Math.round(headPx * 1.5))
  const tmp = new Float32Array(n)
  const resp = new Float32Array(n)
  const integral = new Float64Array((w + 1) * (h + 1))
  const visited = new Int32Array(n)
  const stack = new Int32Array(n)
  let stamp = 0

  // Band-passed image; bright-on-dark blobs are positive for sign = +1.
  function respond(frame, sign) {
    for (let y = 0; y < h; y++) {
      const row = y * w
      for (let x = 0; x < w; x++) {
        let s = 0
        for (let i = -r; i <= r; i++) {
          const xx = x + i < 0 ? 0 : x + i >= w ? w - 1 : x + i
          s += k[i + r] * frame[row + xx]
        }
        tmp[row + x] = s
      }
    }
    for (let y = 0; y < h; y++) {
      let rowSum = 0
      for (let x = 0; x < w; x++) {
        rowSum += frame[y * w + x]
        integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + rowSum
      }
    }
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - bgR), y1 = Math.min(h, y + bgR + 1)
      for (let x = 0; x < w; x++) {
        let s = 0
        for (let i = -r; i <= r; i++) {
          const yy = y + i < 0 ? 0 : y + i >= h ? h - 1 : y + i
          s += k[i + r] * tmp[yy * w + x]
        }
        const x0 = Math.max(0, x - bgR), x1 = Math.min(w, x + bgR + 1)
        const sum = integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1]
          - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0]
        resp[y * w + x] = sign * (s - sum / ((y1 - y0) * (x1 - x0)))
      }
    }
    return resp
  }

  function sampleResponse() {
    const step = Math.max(1, Math.floor(n / 20000))
    const out = []
    for (let i = 0; i < n; i += step) out.push(resp[i])
    return out
  }

  const maxR = Math.max(1, Math.round(headPx * 0.5))
  const minArea = Math.max(3, 0.08 * headPx * headPx)
  const maxArea = 2.5 * headPx * headPx

  function isPeak(x, y, v) {
    for (let dy = -maxR; dy <= maxR; dy++) {
      const yy = y + dy
      if (yy < 0 || yy >= h) continue
      for (let dx = -maxR; dx <= maxR; dx++) {
        const xx = x + dx
        if (xx < 0 || xx >= w || (dx === 0 && dy === 0)) continue
        const u = resp[yy * w + xx]
        // Ties go to the first pixel in scan order so plateaus give one peak.
        if (u > v || (u === v && (dy < 0 || (dy === 0 && dx < 0)))) return false
      }
    }
    return true
  }

  function measure(x, y, v) {
    const level = v / 2
    let top = 0, area = 0, sw = 0, sx = 0, sy = 0
    stamp++
    stack[top++] = y * w + x
    visited[y * w + x] = stamp
    while (top > 0) {
      const p = stack[--top]
      const px = p % w, py = (p - px) / w
      const wt = resp[p] - level + 1e-6
      area++; sw += wt; sx += wt * px; sy += wt * py
      if (area > maxArea) return null
      if (px > 0 && visited[p - 1] !== stamp && resp[p - 1] >= level) { visited[p - 1] = stamp; stack[top++] = p - 1 }
      if (px < w - 1 && visited[p + 1] !== stamp && resp[p + 1] >= level) { visited[p + 1] = stamp; stack[top++] = p + 1 }
      if (py > 0 && visited[p - w] !== stamp && resp[p - w] >= level) { visited[p - w] = stamp; stack[top++] = p - w }
      if (py < h - 1 && visited[p + w] !== stamp && resp[p + w] >= level) { visited[p + w] = stamp; stack[top++] = p + w }
    }
    return area < minArea ? null : { x: sx / sw, y: sy / sw, peak: v, area }
  }

  function findBlobs(threshold) {
    const found = []
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const v = resp[y * w + x]
        if (v < threshold || v < resp[y * w + x - 1] || v < resp[y * w + x + 1]) continue
        if (!isPeak(x, y, v)) continue
        const blob = measure(x, y, v)
        if (blob) found.push(blob)
      }
    }
    found.sort((a, b) => b.peak - a.peak)
    const minD2 = (0.8 * headPx) ** 2
    const kept = []
    for (const b of found) {
      if (kept.every(o => (o.x - b.x) ** 2 + (o.y - b.y) ** 2 >= minD2)) kept.push(b)
    }
    return kept
  }

  // Pick polarity and a single threshold for the clip from a few frames.
  // contrast = fraction of a typical bright head's peak that still counts.
  function calibrate(frames, { polarity = 'auto', contrast = 0.35 } = {}) {
    let sign = polarity === 'dark' ? -1 : 1
    if (polarity === 'auto') {
      let hi = 0, lo = 0
      for (const f of frames) {
        respond(f, 1)
        const s = sampleResponse()
        hi += quantile(s, 0.999); lo -= quantile(s, 0.001)
      }
      sign = hi >= lo ? 1 : -1
    }
    const noises = [], peaks = []
    for (const f of frames) {
      respond(f, sign)
      const s = sampleResponse()
      const med = quantile(s, 0.5)
      const noise = Math.max(0.5, 1.4826 * quantile(s.map(v => Math.abs(v - med)), 0.5))
      noises.push(noise)
      for (const b of findBlobs(5 * noise)) peaks.push(b.peak)
    }
    const floor = 5 * quantile(noises, 0.5)
    const typical = peaks.length ? quantile(peaks, 0.9) : 0
    return { sign, threshold: Math.max(floor, contrast * typical) }
  }

  return {
    calibrate,
    detect(frame, { sign, threshold }) { respond(frame, sign); return findBlobs(threshold) },
  }
}
