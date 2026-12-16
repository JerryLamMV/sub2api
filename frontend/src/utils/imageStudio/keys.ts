import type { ApiKey, Group } from '@/types'

// 图片工作台网关只支持这三个平台分组
export const IMAGE_STUDIO_PLATFORMS = ['openai', 'grok', 'composite'] as const

export type ImageStudioKeyBlockReason = 'group_missing' | 'image_disabled' | 'platform_unsupported'

// 自动创建生图 Key 的候选分组：启用 + 平台支持 + 已允许生图；保持传入顺序
export const listImageStudioGroups = (groups: Group[]): Group[] =>
  groups.filter(
    (group) =>
      group.status === 'active' &&
      (IMAGE_STUDIO_PLATFORMS as readonly string[]).includes(group.platform) &&
      group.allow_image_generation === true
  )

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
