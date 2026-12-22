// In-browser decoding with ffmpeg compiled to WebAssembly. Unlike <video>, it
// opens microscope formats (AVI/MJPEG, TIFF, ...) and returns every stored frame.
import { decodeScale } from './index.js'

const MAX_BYTES = 400e6

let loading = null
let queue = Promise.resolve()

async function getFFmpeg() {
  if (!loading) {
    loading = (async () => {
      const [{ FFmpeg }, core, wasm] = await Promise.all([
        import('@ffmpeg/ffmpeg'),
        import('@ffmpeg/core?url'),
        import('@ffmpeg/core/wasm?url'),
      ])
      const ff = new FFmpeg()
      await ff.load({ coreURL: new URL(core.default, location.href).href, wasmURL: new URL(wasm.default, location.href).href })
      return ff
    })().catch(err => { loading = null; throw new Error(`Could not load the video decoder: ${err?.message || err}`) })
  }
  return loading
}

export function parseProbe(log) {
  const line = log.split('\n').find(l => /Stream #0.*Video:/.test(l))
  if (!line) return null
  const dim = line.match(/[ ,](\d{2,5})x(\d{2,5})/)
  if (!dim) return null
  const num = re => { const m = line.match(re); return m ? Number(m[1]) * (m[2] === 'k' ? 1000 : 1) : null }
  const fps = num(/([\d.]+)(k?) fps/), tbr = num(/([\d.]+)(k?) tbr/)
  return { width: Number(dim[1]), height: Number(dim[2]), fps: fps || tbr, uneven: Boolean(fps && tbr && Math.abs(fps / tbr - 1) > 0.02) }
}

// One job at a time: the wasm instance and its log are shared.
function withFile(file, job) {
  const run = queue.then(async () => {
    const ff = await getFFmpeg()
    const ext = (file.name.match(/\.[a-z0-9]+$/i) || ['.avi'])[0]
    const lines = []
    const onLog = ({ message }) => lines.push(message)
    ff.on('log', onLog)
    await ff.createDir('/in').catch(() => {})
    await ff.mount('WORKERFS', { files: [new File([file], `input${ext}`)] }, '/in')
    try {
      return await job(ff, `/in/input${ext}`, () => lines.join('\n'))
    } finally {
      ff.off('log', onLog)
      await ff.unmount('/in').catch(() => {})
    }
  })
  queue = run.catch(() => {})
  return run
}

export async function decodeVideo(file, { umPerPx, headUm, seconds }) {
  return withFile(file, async (ff, path, log) => {
    await ff.exec(['-hide_banner', '-i', path])
    const info = parseProbe(log())
    if (!info) throw new Error('No readable video stream in this file')
    const k = decodeScale({ ...info, umPerPx, headUm })
    const w = Math.round(info.width * k), h = Math.round(info.height * k)
    const cap = Math.floor(MAX_BYTES / (w * h))
    try {
      const code = await ff.exec(['-hide_banner', '-noautorotate', '-i', path, '-t', String(seconds), '-an',
        '-vf', `scale=${w}:${h}:flags=area,format=gray`, '-fps_mode', 'passthrough', '-frames:v', String(cap), '-f', 'rawvideo', '-y', 'out.gray'])
      if (code !== 0) throw new Error('The video could not be decoded')
      const frames = await ff.readFile('out.gray')
      const count = Math.floor(frames.length / (w * h))
      return { clip: { frames, width: w, height: h, count }, info, umPerPx: umPerPx / k, truncated: count === cap }
    } finally {
      await ff.deleteFile('out.gray').catch(() => {})
    }
  })
}
