import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  dataUrlToBlob,
  extensionForMimeType,
  fetchImageAsBlob,
  parseImageGenerationResponse
} from '@/utils/imageStudio/response'

// jsdom 的 Blob 没有 .text()，与 UseKeyModal.spec.ts 一致地用 FileReader 读内容
function readBlobAsText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => resolve(String(reader.result || '')))
    reader.addEventListener('error', () => reject(reader.error))
    reader.readAsText(blob)
  })
}

describe('parseImageGenerationResponse', () => {
  // 心跳开启后失败也以 200 返回，这里只看响应体里的 error 对象
  it('treats a 200 body with an error object as a gateway failure', () => {
    const result = parseImageGenerationResponse({
      status: 200,
      bodyText: '{"error":{"message":"Image generation is not enabled for this group"}}'
    })
    expect(result).toMatchObject({
      ok: false,
      message: 'Image generation is not enabled for this group',
      reason: 'gateway_error'
    })
  })

  it('parses b64 entries behind leading whitespace and defaults the mime to png', () => {
    const bodyText = `${' '.repeat(200)}{"data":[{"b64_json":"aGk="}]}`
    const result = parseImageGenerationResponse({ status: 200, bodyText })
    expect(result).toEqual({
      ok: true,
      images: [{ source: 'b64', src: 'data:image/png;base64,aGk=', actualSize: null }]
    })
  })

  it('uses the requested output format as the b64 mime and keeps the reported size', () => {
    const result = parseImageGenerationResponse({
      status: 200,
      bodyText: '{"data":[{"b64_json":"aGk=","size":"2048x1152"}]}',
      requestedOutputFormat: 'webp'
    })
    expect(result).toEqual({
      ok: true,
      images: [{ source: 'b64', src: 'data:image/webp;base64,aGk=', actualSize: '2048x1152' }]
    })
  })

  it('keeps remote urls as-is', () => {
    const result = parseImageGenerationResponse({
      status: 200,
      bodyText: '{"data":[{"url":"https://cdn.example.com/a.png"}]}'
    })
    expect(result).toEqual({
      ok: true,
      images: [{ source: 'remote-url', src: 'https://cdn.example.com/a.png', actualSize: null }]
    })
  })

  it('recognizes inline data urls', () => {
    const result = parseImageGenerationResponse({
      status: 200,
      bodyText: '{"data":[{"url":"data:image/jpeg;base64,AAAA"}]}'
    })
    expect(result).toEqual({
      ok: true,
      images: [{ source: 'data-url', src: 'data:image/jpeg;base64,AAAA', actualSize: null }]
    })
  })

  it('keeps only the usable entries of a mixed array, in order', () => {
    const result = parseImageGenerationResponse({
      status: 200,
      bodyText:
        '{"data":[{"b64_json":"aGk="},{"url":"data:image/jpeg;base64,AAAA"},{"url":"ftp://x"},{"size":"2048x1152"}]}'
    })
    expect(result).toEqual({
      ok: true,
      images: [
        { source: 'b64', src: 'data:image/png;base64,aGk=', actualSize: null },
        { source: 'data-url', src: 'data:image/jpeg;base64,AAAA', actualSize: null }
      ]
    })
  })

  it('reports non-2xx plain text bodies as gateway errors', () => {
    const result = parseImageGenerationResponse({ status: 502, bodyText: 'upstream timeout' })
    expect(result).toMatchObject({
      ok: false,
      message: 'HTTP 502: upstream timeout',
      reason: 'gateway_error'
    })
  })

  it('reports empty, non-JSON and image-less bodies as no_images', () => {
    expect(parseImageGenerationResponse({ status: 200, bodyText: '' })).toMatchObject({
      ok: false,
      message: '网关没有返回图片',
      reason: 'no_images'
    })
    expect(parseImageGenerationResponse({ status: 200, bodyText: '<html>' })).toMatchObject({
      ok: false,
      message: '网关没有返回图片：<html>',
      reason: 'no_images'
    })
    expect(parseImageGenerationResponse({ status: 200, bodyText: '{"data":[]}' })).toMatchObject({
      ok: false,
      message: '网关没有返回图片',
      reason: 'no_images'
    })
  })
})

// 判定顺序与设计稿第 7 节一致：空体 → JSON 解析 → error → 状态码 → data 数组 → 逐项
describe('parseImageGenerationResponse decision order', () => {
  it('checks the error object before the status code', () => {
    const result = parseImageGenerationResponse({
      status: 502,
      bodyText: '{"error":{"message":"boom"}}'
    })
    expect(result).toMatchObject({ ok: false, message: 'boom', reason: 'gateway_error' })
  })

  it('prefixes non-2xx statuses even when the body contains data', () => {
    const result = parseImageGenerationResponse({
      status: 502,
      bodyText: '{"data":[{"b64_json":"aGk="}]}'
    })
    expect(result).toMatchObject({
      ok: false,
      message: 'HTTP 502: {"data":[{"b64_json":"aGk="}]}',
      reason: 'gateway_error'
    })
  })

  it('treats empty bodies of error statuses as gateway errors', () => {
    const result = parseImageGenerationResponse({ status: 500, bodyText: '   ' })
    expect(result).toMatchObject({ ok: false, message: 'HTTP 500: ', reason: 'gateway_error' })
  })

  it('stringifies error payloads without a usable message', () => {
    const result = parseImageGenerationResponse({
      status: 200,
      bodyText: '{"error":{"code":"insufficient_quota"}}'
    })
    expect(result).toMatchObject({
      ok: false,
      message: '{"code":"insufficient_quota"}',
      reason: 'gateway_error'
    })
  })

  it('stringifies a primitive error value', () => {
    const result = parseImageGenerationResponse({ status: 200, bodyText: '{"error":"plain string"}' })
    expect(result).toEqual({ ok: false, message: '"plain string"', reason: 'gateway_error' })
  })

  it('skips unusable entries and reports literal null bodies as no_images', () => {
    const result = parseImageGenerationResponse({
      status: 200,
      bodyText: '{"data":[123,{"size":"1024x1024"}]}'
    })
    expect(result).toMatchObject({ ok: false, message: '网关没有返回图片', reason: 'no_images' })
    expect(parseImageGenerationResponse({ status: 200, bodyText: 'null' })).toMatchObject({
      ok: false,
      message: '网关没有返回图片',
      reason: 'no_images'
    })
  })
})

describe('dataUrlToBlob', () => {
  it('decodes the base64 payload with the header mime', async () => {
    const blob = dataUrlToBlob('data:image/png;base64,aGk=')
    expect(await readBlobAsText(blob)).toBe('hi')
    expect(blob.type).toBe('image/png')
  })

  it('falls back to png when the header carries no mime', async () => {
    const blob = dataUrlToBlob('data:;base64,aGk=')
    expect(await readBlobAsText(blob)).toBe('hi')
    expect(blob.type).toBe('image/png')
  })

  it('throws on malformed base64 instead of swallowing it', () => {
    expect(() => dataUrlToBlob('data:image/png;base64,%%%not-base64%%%')).toThrow()
  })
})

describe('fetchImageAsBlob', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns null when fetch throws', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network down')
      })
    )
    await expect(
      fetchImageAsBlob('https://cdn.example.com/a.png', 'image/png')
    ).resolves.toBeNull()
  })

  it('returns null when the response is not ok', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })))
    await expect(
      fetchImageAsBlob('https://cdn.example.com/a.png', 'image/png')
    ).resolves.toBeNull()
  })

  it('returns the blob as-is when it already has a type', async () => {
    const pngBlob = new Blob(['abc'], { type: 'image/png' })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => pngBlob })))
    const blob = await fetchImageAsBlob('https://cdn.example.com/a.png', 'image/webp')
    expect(blob).toBe(pngBlob)
  })

  it('wraps typeless blobs with the fallback mime', async () => {
    const typeless = new Blob(['x'])
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => typeless })))
    const blob = await fetchImageAsBlob('https://cdn.example.com/a.png', 'image/webp')
    expect(blob).not.toBe(typeless)
    expect(blob).not.toBeNull()
    expect(await readBlobAsText(blob as Blob)).toBe('x')
    expect(blob?.type).toBe('image/webp')
  })
})

describe('extensionForMimeType', () => {
  it('maps known mime types and defaults to png', () => {
    expect(extensionForMimeType('image/png')).toBe('png')
    expect(extensionForMimeType('image/jpeg')).toBe('jpg')
    expect(extensionForMimeType('image/webp')).toBe('webp')
    expect(extensionForMimeType('image/gif')).toBe('png')
    expect(extensionForMimeType('')).toBe('png')
  })
})
