import type { ApiKey } from '@/types'

// 图片工作台网关只支持这三个平台分组
export const IMAGE_STUDIO_PLATFORMS = ['openai', 'grok', 'composite'] as const

export type ImageStudioKeyBlockReason = 'group_missing' | 'image_disabled' | 'platform_unsupported'

export const getImageStudioKeyBlockReason = (key: ApiKey): ImageStudioKeyBlockReason | null => {
  const group = key.group
  if (!group) return 'group_missing'
  if (group.allow_image_generation !== true) return 'image_disabled'
  if (!(IMAGE_STUDIO_PLATFORMS as readonly string[]).includes(group.platform)) {
    return 'platform_unsupported'
  }
  return null
}

export const hasUsableImageStudioKey = (keys: ApiKey[]): boolean =>
  keys.some((key) => key.status === 'active' && getImageStudioKeyBlockReason(key) === null)
