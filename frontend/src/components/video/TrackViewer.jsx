import { useCallback, useEffect, useRef, useState } from 'react'
import { CLASSES } from './classes'

const SPEEDS = [0.25, 0.5, 1]

/**
 * Animated trajectories over the source footage.
 * data: { fps, playbackFps?, count, width, height, umPerPx, tracks }
 * footage: { frames } (decoded grayscale) | { urls } (video files) | null (tracks only)
 */
export default function TrackViewer({ data, footage, classOf, isVisible, selectedId, onSelect }) {
  const canvasRef = useRef(null)
  const videoRef = useRef(null)
  const bufferRef = useRef(null)
  const frameRef = useRef(0)
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const [playing, setPlaying] = useState(!reduced)
  const [frame, setFrame] = useState(0)
  const [speed, setSpeed] = useState(0.5)
  const [trail, setTrail] = useState(1)
  const [showFootage, setShowFootage] = useState(true)
  const [videoFailed, setVideoFailed] = useState(false)

  const { width, height, count, tracks, umPerPx } = data
  const fps = data.playbackFps || data.fps
  const usesVideo = Boolean(footage?.urls) && !videoFailed
  const scale = Math.max(1, 1280 / width)

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    const f = Math.min(count - 1, Math.floor(frameRef.current))
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = '#0c1118'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    if (showFootage && usesVideo && videoRef.current?.readyState >= 2) {
      ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height)
    } else if (showFootage && footage?.frames) {
      if (!bufferRef.current) bufferRef.current = document.createElement('canvas')
      const buf = bufferRef.current
      if (buf.width !== width || buf.height !== height) { buf.width = width; buf.height = height }
      const bctx = buf.getContext('2d')
      const img = bctx.createImageData(width, height)
      const off = f * width * height
      for (let i = 0, p = 0; i < width * height; i++, p += 4) {
        const v = footage.frames[off + i]
        img.data[p] = v; img.data[p + 1] = v; img.data[p + 2] = v; img.data[p + 3] = 255
      }
      bctx.putImageData(img, 0, 0)
      ctx.drawImage(buf, 0, 0, canvas.width, canvas.height)
    }

    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'
    const trailFrames = trail * data.fps
    for (const t of tracks) {
      const i = f - t.start
      const selected = t.id === selectedId
      if (!isVisible(t.id) && !selected) continue
      if (i < 0 || (i - (t.xs.length - 1) > trailFrames && !selected)) continue
      const live = i < t.xs.length
      const to = selected ? t.xs.length - 1 : Math.min(i, t.xs.length - 1)
      const from = selected ? 0 : Math.max(0, Math.floor(i - trailFrames))
      ctx.strokeStyle = selected ? '#ffffff' : CLASSES[classOf(t.id)].glow
      ctx.lineWidth = selected ? 1.4 : 1.1
      ctx.globalAlpha = live || selected ? 0.95 : 0.4
      ctx.beginPath()
      for (let j = from; j <= to; j++) j === from ? ctx.moveTo(t.xs[j] + 0.5, t.ys[j] + 0.5) : ctx.lineTo(t.xs[j] + 0.5, t.ys[j] + 0.5)
      ctx.stroke()
      if (live) {
        ctx.beginPath()
        ctx.arc(t.xs[i] + 0.5, t.ys[i] + 0.5, selected ? 9 : 6, 0, 2 * Math.PI)
        ctx.stroke()
      }
    }
    ctx.globalAlpha = 1

    const bar = 50 / umPerPx
    ctx.fillStyle = 'rgba(0,0,0,.55)'
    ctx.fillRect(width - bar - 18, height - 28, bar + 12, 22)
    ctx.fillStyle = '#fff'
    ctx.fillRect(width - bar - 12, height - 12, bar, 2)
    ctx.font = '10px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('50 µm', width - bar / 2 - 12, height - 16)
  }, [count, data.fps, footage, height, isVisible, classOf, scale, selectedId, showFootage, tracks, trail, umPerPx, usesVideo, width])

  // One clock: the video element when it exists, otherwise wall time.
  useEffect(() => {
    let raf = 0, last = performance.now(), shown = -1
    const video = usesVideo ? videoRef.current : null
    if (video) {
      videoRef.current.playbackRate = speed
      if (playing) video.play().catch(() => {}); else video.pause()
    }
    const tick = now => {
      if (video) frameRef.current = Math.min(count - 1, video.currentTime * fps + 0.01)
      else if (playing) frameRef.current = (frameRef.current + ((now - last) / 1000) * fps * speed) % count
      last = now
      const f = Math.floor(frameRef.current)
      if (f !== shown) { shown = f; setFrame(f) }
      draw()
      if (playing || video) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, speed, usesVideo, count, fps, draw])

  const seek = f => {
    frameRef.current = f
    setFrame(f)
    if (usesVideo && videoRef.current) videoRef.current.currentTime = (f + 0.5) / fps
    else draw()
  }

  const pick = e => {
    const r = canvasRef.current.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * width, y = ((e.clientY - r.top) / r.height) * height
    const f = Math.floor(frameRef.current)
    let best = null, bestD = Math.max(12, (18 / r.width) * width)
    for (const t of tracks) {
      if (!isVisible(t.id)) continue
      const i = f - t.start
      if (i < 0) continue
      // The current head wins over somebody else's trail passing underneath.
      const from = Math.max(0, i - Math.round(trail * data.fps))
      for (let j = from; j <= Math.min(i, t.xs.length - 1); j++) {
        const d = Math.hypot(t.xs[j] - x, t.ys[j] - y) + (j === i ? 0 : 6)
        if (d < bestD) { bestD = d; best = t.id }
      }
    }
    onSelect(best)
  }

  return (
    <div className="rounded-xl overflow-hidden bg-[#0c1118] text-gray-200">
      {footage?.urls && (
        <video ref={videoRef} muted playsInline loop preload="auto" className="hidden">
          {footage.urls.map((u, i) => (
            <source key={u} src={u} type={u.endsWith('.webm') ? 'video/webm' : 'video/mp4'}
              onError={i === footage.urls.length - 1 ? () => setVideoFailed(true) : undefined} />
          ))}
        </video>
      )}
      <canvas ref={canvasRef} width={Math.round(width * scale)} height={Math.round(height * scale)} onClick={pick}
        className="block w-full h-auto cursor-crosshair" role="img"
        aria-label="Sperm trajectories over the microscope recording. Use the cell table below to select cells with the keyboard." />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 text-xs">
        <button className="px-3 py-1.5 rounded bg-white/10 hover:bg-white/20 font-medium w-16" onClick={() => setPlaying(p => !p)}>{playing ? 'Pause' : 'Play'}</button>
        <input type="range" aria-label="Frame" className="flex-1 min-w-32" min={0} max={count - 1} value={frame}
          onChange={e => { setPlaying(false); seek(Number(e.target.value)) }} />
        <span className="tabular-nums w-14 text-right">{(frame / data.fps).toFixed(2)} s</span>
        <div className="flex gap-1" role="group" aria-label="Playback speed">
          {SPEEDS.map(s => (
            <button key={s} aria-pressed={speed === s} className={`px-2 py-1 rounded ${speed === s ? 'bg-white/25 text-white' : 'hover:bg-white/10'}`} onClick={() => setSpeed(s)}>{s}×</button>
          ))}
        </div>
        <label className="flex items-center gap-2">Trail
          <input type="range" className="w-20" min={0.1} max={5} step={0.1} value={trail} onChange={e => setTrail(Number(e.target.value))} />
          <span className="tabular-nums w-8">{trail.toFixed(1)} s</span>
        </label>
        {footage && (
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={showFootage} onChange={e => setShowFootage(e.target.checked)} />Footage</label>
        )}
      </div>
    </div>
  )
}
