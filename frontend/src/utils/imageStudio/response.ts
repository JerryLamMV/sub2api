// 图片工作台的响应解析：把 /v1/images/generations 的原始返回解析成图片列表或失败信息。
// 网关开启非流式 keepalive 心跳后 HTTP 状态码被锁定为 200，后续失败只会以 200 + {"error":{...}}
// 的形式出现，因此成功与否只看响应体，不看状态码。本模块除类型外不依赖其他代码。
import type { ImageOutputFormat } from '@/utils/imageStudio/specs'

export interface RawImageEntry {
  b64_json?: string
  url?: string
  size?: string
}

export interface ParsedImage {
  source: 'b64' | 'data-url' | 'remote-url'
  src: string
  actualSize: string | null
}

export type ImageResponseResult =
  | { ok: true; images: ParsedImage[] }
  | { ok: false; message: string; reason: 'no_images' | 'gateway_error' }

const NO_IMAGES_MESSAGE = '网关没有返回图片'

export const parseImageGenerationResponse = (input: {
  status: number
  bodyText: string
  requestedOutputFormat?: ImageOutputFormat
}): ImageResponseResult => {
  const { status, bodyText } = input
  const requestedOutputFormat = input.requestedOutputFormat ?? ''
  const trimmed = bodyText.trim()
  const excerpt = trimmed.slice(0, 300)

  // (a) 空响应体
  if (trimmed === '') {
    if (status >= 400) {
      return { ok: false, message: `HTTP ${status}: ${excerpt}`, reason: 'gateway_error' }
    }
    return { ok: false, message: NO_IMAGES_MESSAGE, reason: 'no_images' }
  }

  // (b) 非 JSON：错误状态附截断原文，否则提示没有图片
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    if (status >= 400) {
      return { ok: false, message: `HTTP ${status}: ${excerpt}`, reason: 'gateway_error' }
    }
    return { ok: false, message: `${NO_IMAGES_MESSAGE}：${excerpt}`, reason: 'no_images' }
  }

  // (c) 心跳开启时失败也是 200 + {"error":{...}}，这里不看状态码
  const maybeError = (parsed as { error?: unknown } | null)?.error
  if (maybeError !== null && maybeError !== undefined) {
    const errorMessage = (maybeError as { message?: unknown }).message
    const message =
      typeof errorMessage === 'string' && errorMessage !== ''
        ? errorMessage
        : JSON.stringify(maybeError)
    return { ok: false, message, reason: 'gateway_error' }
  }

  // (d) 非 2xx
  if (status < 200 || status >= 300) {
    return { ok: false, message: `HTTP ${status}: ${excerpt}`, reason: 'gateway_error' }
  }

  // (e) data 不是非空数组就没有图片
  const entries = (parsed as { data?: unknown } | null)?.data
  if (!Array.isArray(entries) || entries.length === 0) {
    return { ok: false, message: NO_IMAGES_MESSAGE, reason: 'no_images' }
  }

  // (f) 逐项解析；b64 的 MIME 由请求的输出格式决定，data URL 的 MIME 内在于 URL 本身
  const mime = requestedOutputFormat !== '' ? `image/${requestedOutputFormat}` : 'image/png'
  const images: ParsedImage[] = []
  for (const entry of entries) {
    if (typeof entry !== 'object' || entry === null) continue
    const item = entry as RawImageEntry
    const actualSize =
      typeof item.size === 'string' && item.size.trim() !== '' ? item.size.trim() : null
    if (typeof item.b64_json === 'string' && item.b64_json !== '') {
      images.push({ source: 'b64', src: `data:${mime};base64,${item.b64_json}`, actualSize })
      continue
    }
    if (typeof item.url !== 'string') continue
    if (item.url.startsWith('data:')) {
      images.push({ source: 'data-url', src: item.url, actualSize })
      continue
    }
    if (item.url.startsWith('http://') || item.url.startsWith('https://')) {
      images.push({ source: 'remote-url', src: item.url, actualSize })
    }
  }

  // (g) 一项都没解析出
  if (images.length === 0) {
    return { ok: false, message: NO_IMAGES_MESSAGE, reason: 'no_images' }
  }
  return { ok: true, images }
}

// fetch(dataUrl).then(r => r.blob()) 的同步替代；base64 非法时让 atob 直接抛错
export const dataUrlToBlob = (dataUrl: string): Blob => {
  const commaIndex = dataUrl.indexOf(',')
  const header = commaIndex === -1 ? dataUrl : dataUrl.slice(0, commaIndex)
  const base64 = commaIndex === -1 ? '' : dataUrl.slice(commaIndex + 1)
  const mime = /^data:([^;]*)/.exec(header)?.[1]?.trim() || 'image/png'
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return new Blob([bytes], { type: mime })
}

// 下载远端图片；失败统一返回 null，不做重试
export const fetchImageAsBlob = async (
  url: string,
  fallbackMimeType: string
): Promise<Blob | null> => {
  try {
    const response = await fetch(url)
    if (!response.ok) return null
    const blob = await response.blob()
    if (blob.type !== '') return blob
    return new Blob([blob], { type: fallbackMimeType })
  } catch {
    return null
  }
}

const MIME_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp'
}

export const extensionForMimeType = (mimeType: string): string => MIME_EXTENSIONS[mimeType] ?? 'png'
