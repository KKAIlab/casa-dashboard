import { describe, it, expect } from 'vitest'
import { analyzeClip, clipWarnings } from '../../src/engine/video/index.js'
import { computeKinematics } from '../../src/engine/video/kinematics.js'
import { linkDetections, stitchTracks } from '../../src/engine/video/track.js'

const W = 320, H = 240, FPS = 60, UM = 0.5

// Renders heads (Gaussian blobs) at known µm positions, plus deterministic noise.
function render(cells, count, { sign = 1, base = 90 } = {}) {
  const frames = new Uint8Array(W * H * count)
  let seed = 7
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
  for (let f = 0; f < count; f++) {
    const img = new Float32Array(W * H).fill(base)
    for (const c of cells) {
      const p = c(f / FPS)
      const x = p.x / UM, y = p.y / UM
      for (let yy = Math.max(0, Math.floor(y - 14)); yy < Math.min(H, y + 15); yy++) {
        for (let xx = Math.max(0, Math.floor(x - 14)); xx < Math.min(W, x + 15); xx++) {
          if (p.disc) { if (Math.hypot(xx - x, yy - y) <= p.disc) img[yy * W + xx] += sign * 80; continue }
          img[yy * W + xx] += sign * (p.amp ?? 80) * Math.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * (p.s ?? 2.2) ** 2))
        }
      }
    }
    for (let i = 0; i < img.length; i++) frames[f * W * H + i] = Math.max(0, Math.min(255, img[i] + (rnd() - 0.5) * 8))
  }
  return { frames, width: W, height: H, count }
}
const swim = (x0, y0, v, amp, hz) => t => ({ x: x0 + v * t, y: y0 + amp * Math.sin(2 * Math.PI * hz * t) })
const still = (x, y) => () => ({ x, y })

describe('kinematics', () => {
  it('straight swimmer: VCL = VSL = VAP, no beat', () => {
    const xs = Array.from({ length: 61 }, (_, i) => i), ys = xs.map(() => 0)
    const k = computeKinematics(xs, ys, 60)
    expect(k.VCL).toBeCloseTo(60); expect(k.VSL).toBeCloseTo(60); expect(k.VAP).toBeCloseTo(60)
    expect(k.LIN).toBeCloseTo(1); expect(k.BCF).toBe(0); expect(k.ALH).toBeCloseTo(0)
  })
  it('recovers amplitude and crossing rate of a sinusoidal path', () => {
    const t = Array.from({ length: 121 }, (_, i) => i / 60)
    const k = computeKinematics(t.map(s => 50 * s), t.map(s => 2 * Math.sin(2 * Math.PI * 6 * s)), 60)
    expect(k.ALH).toBeGreaterThan(3.2); expect(k.ALH).toBeLessThan(4.8) // 2 × amplitude = 4
    expect(k.BCF).toBeGreaterThan(10.5); expect(k.BCF).toBeLessThan(13) // two crossings per cycle
    expect(k.VSL).toBeCloseTo(50, 0)
    expect(k.VAP).toBeLessThan(k.VCL)
  })
})

describe('linking', () => {
  it('bridges a missed detection and keeps crossing cells apart', () => {
    const dets = Array.from({ length: 30 }, (_, f) => [{ x: 10 + 3 * f, y: 50 }, { x: 97 - 3 * f, y: 56 }])
    dets[8] = [dets[8][1]]
    const tracks = linkDetections(dets, { gatePx: 8, headPx: 9 })
    expect(tracks).toHaveLength(2)
    for (const t of tracks) {
      expect(t.xs).toHaveLength(30)
      expect(Math.abs(t.xs[29] - t.xs[0])).toBeCloseTo(87)
    }
  })
})

describe('linking fast zigzag swimmers', () => {
  it('keeps one track through sharp reversals of the head', () => {
    // 4-frame half-beats of 8 px/frame sideways: constant velocity overshoots at each turn.
    let y = 50
    const dets = Array.from({ length: 60 }, (_, f) => {
      if (f) y += Math.floor((f - 1) / 4) % 2 ? -8 : 8
      return [{ x: 20 + 2 * f, y }, { x: 200, y: 200 }]
    })
    const tracks = linkDetections(dets, { gatePx: 13, headPx: 9 })
    expect(tracks.map(t => t.xs.length)).toEqual([60, 60])
  })
})

describe('stitchTracks', () => {
  const seg = (start, n, x0, y0, vx, vy = 0) => ({
    start, xs: Array.from({ length: n }, (_, i) => x0 + vx * i), ys: Array.from({ length: n }, (_, i) => y0 + vy * i),
  })
  const opts = { fps: 50, headPx: 9 }
  it('joins two fragments of one swimmer and fills the gap', () => {
    const out = stitchTracks([seg(0, 40, 10, 50, 2), seg(42, 40, 100, 56, 2)], opts)
    expect(out).toHaveLength(1)
    expect(out[0].xs).toHaveLength(82)
  })
  it('does not join a swimmer to a still cell, or to one swimming the other way', () => {
    expect(stitchTracks([seg(0, 40, 10, 50, 2), seg(41, 40, 90, 50, 0)], opts)).toHaveLength(2)
    expect(stitchTracks([seg(0, 40, 10, 50, 2), seg(41, 40, 90, 50, -2)], opts)).toHaveLength(2)
  })
  it('does not join a still cell to one beating on the spot beside it', () => {
    const beating = { start: 41, xs: Array.from({ length: 40 }, (_, i) => 10 + 0.3 * i), ys: Array.from({ length: 40 }, (_, i) => 50 + 9 * Math.sin(i)) }
    expect(stitchTracks([seg(0, 40, 10, 50, 0), beating], opts)).toHaveLength(2)
  })
  it('does not join across a long gap', () => {
    expect(stitchTracks([seg(0, 40, 10, 50, 2), seg(60, 40, 128, 50, 2)], opts)).toHaveLength(2)
  })
})

describe('analyzeClip', () => {
  const cells = [swim(10, 25, 60, 1.5, 6), swim(15, 60, 35, 1, 5), still(40, 95), still(120, 100), still(80, 85)]

  it.each([['bright', 1], ['dark', -1]])('tracks and classifies %s heads against ground truth', (name, sign) => {
    const r = analyzeClip(render(cells, 90, { sign, base: sign > 0 ? 60 : 170 }), { fps: FPS, umPerPx: UM })
    expect(r.summary.polarity).toBe(name)
    expect(r.cells).toHaveLength(5)
    const motile = r.cells.filter(c => c.Type === 99).sort((a, b) => b.VSL - a.VSL)
    expect(motile).toHaveLength(2)
    expect(Math.abs(motile[0].VSL - 60)).toBeLessThan(2)
    expect(Math.abs(motile[1].VSL - 35)).toBeLessThan(2)
    expect(motile.every(c => c.WHO_Class === 'PR')).toBe(true)
    expect(r.cells.filter(c => c.WHO_Class === 'IM').every(c => c.VCL === 0)).toBe(true)
    expect(r.summary.motile_pct).toBeCloseTo(40, 0)
  })

  it('rejects round cells and specks by size', () => {
    const r = analyzeClip(render([still(40, 40), () => ({ x: 100, y: 60, disc: 11 }), () => ({ x: 120, y: 100, s: 0.5 })], 60), { fps: FPS, umPerPx: UM })
    expect(r.cells).toHaveLength(1)
  })

  it('removes field drift when asked, and warns when not', () => {
    const drifting = Array.from({ length: 8 }, (_, i) => t => ({ x: 20 + (i % 4) * 28 + 12 * t, y: 30 + Math.floor(i / 4) * 50 }))
    const clip = render(drifting, 90)
    const raw = analyzeClip(clip, { fps: FPS, umPerPx: UM })
    expect(raw.summary.driftSpeed).toBeCloseTo(12, 0)
    expect(clipWarnings({ fps: FPS, summary: raw.summary }).join()).toMatch(/drift/)
    expect(analyzeClip(clip, { fps: FPS, umPerPx: UM, correctDrift: true }).summary.motile_pct).toBe(0)
  })

  it('returns no cells for an empty field', () => {
    expect(analyzeClip(render([], 60), { fps: FPS, umPerPx: UM }).cells).toHaveLength(0)
  })

  it('refuses an impossible scale', () => {
    expect(() => analyzeClip(render([], 60), { fps: FPS, umPerPx: 5 })).toThrow(/µm\/pixel/)
    expect(() => analyzeClip(render([], 60), { fps: FPS, umPerPx: 0 })).toThrow(/greater than 0/)
  })
})
