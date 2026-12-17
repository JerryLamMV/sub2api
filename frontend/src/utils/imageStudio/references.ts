export const MAX_STUDIO_REFERENCE_IMAGES = 4
export const MAX_STUDIO_REFERENCE_BYTES = 20 * 1024 * 1024
export const MAX_STUDIO_REFERENCE_TOTAL_BYTES = 32 * 1024 * 1024
export const STUDIO_REFERENCE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const

export const isSupportedStudioReferenceFile = (file: File): boolean =>
  (STUDIO_REFERENCE_MIME_TYPES as readonly string[]).includes(file.type)

export const blobToStudioDataURL = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error ?? new Error('failed to read image'))
    reader.readAsDataURL(blob)
  })

export const extractImageFilesFromClipboard = (event: ClipboardEvent): File[] => {
  const items = event.clipboardData?.items
  if (!items) return []
  const files: File[] = []
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]
    if (item.kind !== 'file' || !item.type.startsWith('image/')) continue
    const file = item.getAsFile()
    if (file) files.push(file)
  }
  return files
}

export interface StudioReferenceAddError {
  reason: 'count' | 'type' | 'size' | 'invalid'
  message?: string
}

// 校验待添加的参考图：数量、类型、单张与总大小均需满足限制。
export const validateStudioReferenceBatch = (
  existingDataURLs: string[],
  candidates: Array<{ size: number; type: string }>
): StudioReferenceAddError | null => {
  if (existingDataURLs.length + candidates.length > MAX_STUDIO_REFERENCE_IMAGES) {
    return { reason: 'count' }
  }
  const existingBytes = existingDataURLs.reduce((total, value) => total + Math.floor((value.length * 3) / 4), 0)
  let total = existingBytes
  for (const candidate of candidates) {
    if (!(STUDIO_REFERENCE_MIME_TYPES as readonly string[]).includes(candidate.type)) {
      return { reason: 'type' }
    }
    if (candidate.size > MAX_STUDIO_REFERENCE_BYTES) {
      return { reason: 'size' }
    }
    total += candidate.size
    if (total > MAX_STUDIO_REFERENCE_TOTAL_BYTES) {
      return { reason: 'size' }
    }
  }
  return null
}
