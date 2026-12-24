import { createDetector, quantile } from './detect.js'
import { linkDetections, stitchTracks } from './track.js'
import { computeKinematics, positionSpread } from './kinematics.js'
import { classifyWHO, isHyperactivated } from '../motility.js'
import { CONFIG } from '../config.js'

export const VIDEO_DEFAULTS = {
  headUm: 4.5,        // human sperm head length
  polarity: 'auto',   // 'auto' | 'bright' | 'dark'
  contrast: 0.4,      // lower = accept fainter heads
  maxSpeed: 300,      // µm/s, linking gate
  minDuration: 0.5,   // s, shorter tracks are discarded
  immotileSpread: 0.6, // µm RMS within 1 s; below = immotile
  correctDrift: false,
}

// Shrink oversampled video before analysis: ~10 px per head is enough for
// sub-pixel centroids, and cost grows steeply with head size in pixels.
export function decodeScale({ width, height, umPerPx, headUm = VIDEO_DEFAULTS.headUm }) {
  return Math.min(1, (10 * umPerPx) / headUm, 1920 / Math.max(width, height))
}

const ZERO = { VCL: 0, VSL: 0, VAP: 0, LIN: 0, STR: 0, WOB: 0, ALH: 0, BCF: 0 }
const round = (v, d = 3) => Math.round(v * 10 ** d) / 10 ** d

/**
 * Detect, track and measure sperm in a grayscale clip.
 * @param {{frames: Uint8Array, width: number, height: number, count: number}} clip
 * @param {{fps: number, umPerPx: number}} options  plus any VIDEO_DEFAULTS override;
 *   umPerPx refers to the pixels of `clip`, i.e. after any downscaling.
 */
export function analyzeClip(clip, options, onProgress) {
  const o = { ...VIDEO_DEFAULTS, ...options }
  const { frames, width, height, count } = clip
  if (!(o.fps > 0)) throw new Error('Frame rate must be greater than 0')
  if (!(o.umPerPx > 0)) throw new Error('Pixel size (µm/px) must be greater than 0')
  const headPx = o.headUm / o.umPerPx
  if (headPx < 3) throw new Error(`A sperm head would span only ${headPx.toFixed(1)} px at this scale. Check µm/pixel, or use a higher magnification.`)
  if (headPx > Math.min(width, height) / 4) throw new Error(`A sperm head would span ${Math.round(headPx)} px at this scale. Check µm/pixel.`)
  const minFrames = Math.max(5, Math.ceil(o.minDuration * o.fps))
  if (count < minFrames) throw new Error(`Clip has ${count} frames; at least ${minFrames} are needed.`)

  const frame = i => frames.subarray(i * width * height, (i + 1) * width * height)
  const detector = createDetector({ width, height, headPx })
  const samples = Array.from({ length: Math.min(6, count) }, (_, i) => frame(Math.floor((i * count) / 6)))
  const cal = detector.calibrate(samples, o)

  const detections = []
  for (let i = 0; i < count; i++) {
    detections.push(detector.detect(frame(i), cal))
    if (onProgress && i % 10 === 0) onProgress(i / count)
  }

  const gatePx = o.maxSpeed / o.fps / o.umPerPx + 0.15 * headPx
  const linked = stitchTracks(linkDetections(detections, { gatePx, headPx }), { fps: o.fps, headPx }).filter(t => t.xs.length >= minFrames)

  // Field drift: median displacement per frame over the slowest half of tracks,
  // which are dominated by immotile cells and debris carried by the fluid.
  const vel = linked.map(t => {
    const m = t.xs.length - 1
    return { vx: (t.xs[m] - t.xs[0]) / m, vy: (t.ys[m] - t.ys[0]) / m }
  }).sort((a, b) => Math.hypot(a.vx, a.vy) - Math.hypot(b.vx, b.vy))
  const slow = vel.slice(0, Math.max(1, Math.ceil(vel.length / 2)))
  const drift = linked.length >= 6
    ? { vx: quantile(slow.map(v => v.vx), 0.5), vy: quantile(slow.map(v => v.vy), 0.5) }
    : { vx: 0, vy: 0 }
  const driftSpeed = Math.hypot(drift.vx, drift.vy) * o.fps * o.umPerPx

  const tracks = [], cells = []
  for (const t of linked) {
    const xs = [], ys = []
    for (let i = 0; i < t.xs.length; i++) {
      const s = o.correctDrift ? i : 0
      xs.push((t.xs[i] - drift.vx * s) * o.umPerPx)
      ys.push((t.ys[i] - drift.vy * s) * o.umPerPx)
    }
    const spread = positionSpread(xs, ys, o.fps)
    const kin = computeKinematics(xs, ys, o.fps, { deadband: 0.15 * o.umPerPx })
    if (!kin) continue
    // Localisation jitter alone gives a static head a non-zero VCL, so the
    // kinematics of immotile cells are reported as 0.
    const motile = spread >= o.immotileSpread && kin.VCL > CONFIG.WHO_IMMOTILE_VCL
    const values = motile ? kin : ZERO
    const id = tracks.length + 1
    const cls = motile ? classifyWHO(values) : 'IM'
    tracks.push({ id, start: t.start, cls, xs: t.xs.map(v => round(v, 2)), ys: t.ys.map(v => round(v, 2)) })
    cells.push({
      ID: id,
      Type: motile ? CONFIG.MOTILE_TYPE : 0,
      ...Object.fromEntries(CONFIG.ALL_CASA_PARAMS.map(p => [p, round(values[p])])),
      Duration_s: round((t.xs.length - 1) / o.fps),
      WHO_Class: cls,
      Hyperactivated: isHyperactivated(values) ? 1 : 0,
    })
  }

  return { tracks, cells, summary: summarize(tracks, cells, count, { driftSpeed, polarity: cal.sign > 0 ? 'bright' : 'dark' }) }
}

// Percentages are weighted by track length: a fast cell that leaves and re-enters
// the field becomes several short tracks and would otherwise be over-counted.
export function summarize(tracks, cells, count, extra = {}) {
  const time = { PR: 0, NP: 0, IM: 0 }
  tracks.forEach(t => { time[t.cls] += t.xs.length })
  const total = time.PR + time.NP + time.IM
  const pct = v => (total ? (100 * v) / total : 0)
  const motile = cells.filter(c => c.Type === CONFIG.MOTILE_TYPE)
  const mean = p => (motile.length ? motile.reduce((s, c) => s + c[p], 0) / motile.length : NaN)
  return {
    tracks: tracks.length,
    motileTracks: motile.length,
    cellsPerField: total / count,
    PR_pct: pct(time.PR), NP_pct: pct(time.NP), IM_pct: pct(time.IM),
    motile_pct: pct(time.PR + time.NP),
    hyperactivated: motile.filter(c => c.Hyperactivated).length,
    ...Object.fromEntries(CONFIG.ALL_CASA_PARAMS.map(p => [p, mean(p)])),
    ...extra,
  }
}

// Conditions that make the numbers less trustworthy, in words for the user.
export function clipWarnings({ fps, summary, correctDrift, uneven }) {
  const w = []
  if (fps < 49) w.push(`${fps} fps is below the 50 fps usually recommended for CASA: VCL, ALH and BCF will be underestimated.`)
  if (uneven) w.push('The file reports a variable or ambiguous frame rate; confirm the true acquisition rate.')
  if (summary.driftSpeed > 5 && !correctDrift) w.push(`The whole field drifts at about ${summary.driftSpeed.toFixed(0)} µm/s; turn on drift correction or immotile cells may count as motile.`)
  if (summary.tracks === 0) w.push('No sperm were tracked. Check µm/pixel and the head polarity, or lower the contrast threshold.')
  else if (summary.tracks < 20) w.push(`Only ${summary.tracks} tracks; percentages from so few cells are unstable.`)
  return w
}
