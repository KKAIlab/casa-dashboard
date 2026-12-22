#!/usr/bin/env node
// Batch CASA analysis of sperm videos on your own computer. Nothing is uploaded.
//
//   node scripts/analyze_videos.mjs <video-or-folder> <out-folder> --um-per-px 0.45 [options]
//
// Requires Node 18+ and ffmpeg/ffprobe on PATH. Uses the same engine as the
// dashboard's Video Analysis page. Writes one <video>_cells.csv per video (upload it
// with "Upload Raw CASA CSV") and summary.csv with one row per video.

import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join, relative } from 'node:path'
import { parseArgs } from 'node:util'
import { analyzeClip, clipWarnings, decodeScale } from '../frontend/src/engine/video/index.js'

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    'um-per-px': { type: 'string' },              // of the original video
    fps: { type: 'string' },                      // override the file's frame rate
    seconds: { type: 'string', default: '10' },
    polarity: { type: 'string', default: 'auto' }, // auto | bright | dark
    contrast: { type: 'string', default: '0.4' },
    'head-um': { type: 'string', default: '4.5' }, // about 8 for mouse
    'correct-drift': { type: 'boolean', default: false },
    tracks: { type: 'boolean', default: false },  // also write trajectories as JSON (opens in the dashboard)
  },
})
const [input, outDir] = positionals
if (!input || !outDir || !(Number(opt['um-per-px']) > 0)) {
  console.error('Usage: node scripts/analyze_videos.mjs <video-or-folder> <out-folder> --um-per-px <µm> [--fps N] [--seconds 10] [--polarity auto|bright|dark] [--contrast 0.4] [--head-um 4.5] [--correct-drift] [--tracks]')
  process.exit(1)
}

const VIDEO = /\.(avi|mp4|mov|m4v|mkv|webm|wmv|mpe?g|tiff?)$/i
const walk = p => statSync(p).isDirectory()
  ? readdirSync(p).filter(f => !f.startsWith('.')).sort().flatMap(f => walk(join(p, f)))
  : VIDEO.test(p) ? [p] : []
const root = statSync(input).isDirectory() ? input : null
const files = walk(input)
if (files.length === 0) { console.error('No video files found.'); process.exit(1) }

const cell = v => (typeof v === 'number' ? (Number.isFinite(v) ? String(v) : '') : /[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
const csv = rows => {
  const keys = [...new Set(rows.flatMap(r => Object.keys(r)))]
  return [keys.join(','), ...rows.map(r => keys.map(k => cell(r[k] ?? '')).join(','))].join('\n') + '\n'
}
const rate = s => { const [a, b] = String(s).split('/').map(Number); return b ? a / b : a }

function decode(file) {
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate,r_frame_rate', '-of', 'json', file]))
  const s = probe.streams?.[0]
  if (!s) throw new Error('no video stream')
  const k = decodeScale({ width: s.width, height: s.height, umPerPx: Number(opt['um-per-px']), headUm: Number(opt['head-um']) })
  const w = Math.round(s.width * k), h = Math.round(s.height * k)
  const frames = execFileSync('ffmpeg', ['-v', 'error', '-noautorotate', '-i', file, '-t', opt.seconds, '-an', '-vf', `scale=${w}:${h}:flags=area,format=gray`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'], { maxBuffer: 2 ** 31 - 1 })
  const fps = Number(opt.fps) || rate(s.avg_frame_rate)
  return {
    clip: { frames, width: w, height: h, count: Math.floor(frames.length / (w * h)) },
    fps, scale: 1 / k,
    uneven: !opt.fps && Math.abs(rate(s.avg_frame_rate) / rate(s.r_frame_rate) - 1) > 0.02,
  }
}

mkdirSync(outDir, { recursive: true })
const summary = []
let failed = 0
for (const [i, file] of files.entries()) {
  // Sub-folder names go into the output name so equal file names cannot collide.
  const name = (root ? relative(root, file) : basename(file)).slice(0, -extname(file).length).replace(/[\\/]/g, '__')
  try {
    const { clip, fps, scale, uneven } = decode(file)
    const options = {
      fps, umPerPx: Number(opt['um-per-px']) * scale, polarity: opt.polarity,
      contrast: Number(opt.contrast), headUm: Number(opt['head-um']), correctDrift: opt['correct-drift'],
    }
    const r = analyzeClip(clip, options)
    const warnings = clipWarnings({ fps, summary: r.summary, correctDrift: options.correctDrift, uneven })
    if (r.cells.length) writeFileSync(join(outDir, `${name}_cells.csv`), csv(r.cells))
    if (opt.tracks) writeFileSync(join(outDir, `${name}_tracks.json`), JSON.stringify({
      name, fps, count: clip.count, width: clip.width, height: clip.height,
      umPerPx: options.umPerPx, tracks: r.tracks, cells: r.cells, summary: r.summary,
    }))
    summary.push({ Video: name, fps, frames: clip.count, ...r.summary, warnings: warnings.join(' | ') })
    console.log(`[${i + 1}/${files.length}] ${name}: ${r.summary.tracks} tracks, motile ${r.summary.motile_pct.toFixed(0)}%, VCL ${r.summary.VCL.toFixed(1)}`)
    warnings.forEach(w => console.log(`    ! ${w}`))
  } catch (err) {
    failed++
    summary.push({ Video: name, warnings: `FAILED: ${err.message.split('\n')[0]}` })
    console.error(`[${i + 1}/${files.length}] ${name}: FAILED ${err.message.split('\n')[0]}`)
  }
}
writeFileSync(join(outDir, 'summary.csv'), csv(summary))
console.log(`Wrote ${join(outDir, 'summary.csv')} (${files.length - failed} ok, ${failed} failed)`)
process.exit(failed ? 2 : 0)
