import { runAnalysisPipeline } from '../engine/pipeline.js'
import { coEmbed } from '../engine/crossSpecies.js'
import { analyzeClip } from '../engine/video/index.js'

self.onmessage = ({ data: { job, args } }) => {
  const progress = value => self.postMessage({ progress: value })
  try {
    if (job === 'pipeline') self.postMessage({ result: runAnalysisPipeline(args[0], progress) })
    else if (job === 'coEmbed') self.postMessage({ result: coEmbed(...args) })
    else if (job === 'video') {
      const [clip, options] = args
      const result = analyzeClip(clip, options, progress)
      // Hand the pixel buffer back so the viewer can replay it.
      self.postMessage({ result: { ...result, clip } }, [clip.frames.buffer])
    }
  } catch (err) {
    self.postMessage({ error: err.message })
  }
}
