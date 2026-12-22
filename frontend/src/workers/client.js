// Runs one heavy job in a dedicated worker so the page stays responsive.
export function runJob(job, args, { onProgress, transfer = [] } = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./compute.worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      if ('progress' in data) { onProgress?.(data.progress); return }
      worker.terminate()
      if (data.error) reject(new Error(data.error))
      else resolve(data.result)
    }
    worker.onerror = e => { worker.terminate(); reject(new Error(e.message || 'Background computation failed')) }
    worker.postMessage({ job, args }, transfer)
  })
}
