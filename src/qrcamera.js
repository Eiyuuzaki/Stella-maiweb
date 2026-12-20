// 屏幕取景扫码。
//
// 之前依赖浏览器原生 BarcodeDetector，Chrome 155 这类内核没有它，
// 按钮直接被藏掉。现在用 jsQR 解码，只要浏览器能分享屏幕就显示按钮。
import jsQR from 'jsqr'

export function isScreenCaptureSupported() {
  return typeof window !== 'undefined'
    && !!navigator.mediaDevices?.getDisplayMedia
}

/**
 * 弹出浏览器的「选择要共享的屏幕/窗口」，在该画面里持续找二维码。
 * 命中后返回二维码内容字符串，并停止共享。
 */
export async function scanScreen(signal) {
  const abortError = () => new DOMException('已取消', 'AbortError')
  if (signal?.aborted) throw abortError()

  const ctrl = new AbortController()
  let stream = null
  let video = null
  let timer = null
  let settled = false
  let trackEndedHandler = null
  let externalAbortHandler = null
  let controllerAbortHandler = null

  const finish = (cleanup) => {
    if (settled) return
    settled = true

    if (timer !== null) {
      clearInterval(timer)
      timer = null
    }

    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop()
        if (trackEndedHandler) {
          track.removeEventListener('ended', trackEndedHandler)
        }
      }
    }

    if (video) video.srcObject = null

    if (signal && externalAbortHandler) {
      signal.removeEventListener('abort', externalAbortHandler)
    }
    if (ctrl.signal && controllerAbortHandler) {
      ctrl.signal.removeEventListener('abort', controllerAbortHandler)
    }

    cleanup?.()
  }

  externalAbortHandler = () => ctrl.abort()
  signal?.addEventListener('abort', externalAbortHandler, { once: true })

  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 10 },
      audio: false,
    })
  } catch (error) {
    finish()
    throw error
  }

  if (ctrl.signal.aborted) {
    finish()
    throw abortError()
  }

  video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.srcObject = stream

  trackEndedHandler = () => ctrl.abort()
  for (const track of stream.getVideoTracks()) {
    track.addEventListener('ended', trackEndedHandler, { once: true })
    // 监听挂上之前 track 可能已经 ended（事件不会重发），补查一次状态
    if (track.readyState === 'ended') ctrl.abort()
  }

  try {
    await video.play()
  } catch (error) {
    finish()
    throw error
  }

  if (ctrl.signal.aborted) {
    finish()
    throw abortError()
  }

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    finish()
    throw new Error('无法获取画布上下文')
  }

  return new Promise((resolve, reject) => {
    controllerAbortHandler = () => finish(() => reject(abortError()))
    ctrl.signal.addEventListener('abort', controllerAbortHandler, { once: true })

    if (ctrl.signal.aborted) {
      finish(() => reject(abortError()))
      return
    }

    timer = setInterval(() => {
      try {
        if (ctrl.signal.aborted) {
          finish(() => reject(abortError()))
          return
        }

        const w = video.videoWidth
        const h = video.videoHeight
        if (!w || !h) return

        canvas.width = w
        canvas.height = h
        ctx.drawImage(video, 0, 0, w, h)
        const image = ctx.getImageData(0, 0, w, h)
        const code = jsQR(image.data, w, h, { inversionAttempts: 'dontInvert' })

        if (code?.data) {
          finish(() => resolve(code.data))
        }
      } catch (error) {
        finish(() => reject(error))
      }
    }, 250)
  })
}
