import { describe, expect, it } from 'vitest'
import type { ApiKey } from '@/types'
import {
  getImageStudioKeyBlockReason,
  hasUsableImageStudioKey,
  IMAGE_STUDIO_PLATFORMS
} from '@/utils/imageStudio/keys'

describe('IMAGE_STUDIO_PLATFORMS', () => {
  it('supports exactly openai, grok and composite', () => {
    expect([...IMAGE_STUDIO_PLATFORMS]).toEqual(['openai', 'grok', 'composite'])
  })
})

describe('getImageStudioKeyBlockReason', () => {
  it('accepts an active key on an image-enabled openai group', () => {
    const key = {
      status: 'active',
      group: { platform: 'openai', allow_image_generation: true }
    } as ApiKey
    expect(getImageStudioKeyBlockReason(key)).toBeNull()
  })

  it('reports image_disabled when the group disallows image generation', () => {
    const key = {
      status: 'active',
      group: { platform: 'openai', allow_image_generation: false }
    } as ApiKey
    expect(getImageStudioKeyBlockReason(key)).toBe('image_disabled')
  })

  it('reports image_disabled when the group object carries no flags at all', () => {
    // 固定当前行为：allow_image_generation !== true 即视为未开启
    const key = { status: 'active', group: {} } as ApiKey
    expect(getImageStudioKeyBlockReason(key)).toBe('image_disabled')
  })

  it('reports platform_unsupported for platforms outside the studio list', () => {
    const key = {
      status: 'active',
      group: { platform: 'gemini', allow_image_generation: true }
    } as ApiKey
    expect(getImageStudioKeyBlockReason(key)).toBe('platform_unsupported')
  })

  it('reports group_missing when the key has no group', () => {
    const key = { status: 'active', group: undefined } as ApiKey
    expect(getImageStudioKeyBlockReason(key)).toBe('group_missing')
  })
})

describe('hasUsableImageStudioKey', () => {
  it('finds an active key that passes all eligibility checks', () => {
    const keys = [
      { status: 'inactive', group: { platform: 'openai', allow_image_generation: true } },
      { status: 'active', group: { platform: 'openai', allow_image_generation: false } },
      { status: 'active', group: { platform: 'grok', allow_image_generation: true } }
    ] as ApiKey[]
    expect(hasUsableImageStudioKey(keys)).toBe(true)
  })

  it('returns false when every key is inactive or blocked', () => {
    const keys = [
      { status: 'quota_exhausted', group: { platform: 'openai', allow_image_generation: true } },
      { status: 'active', group: { platform: 'composite', allow_image_generation: false } }
    ] as ApiKey[]
    expect(hasUsableImageStudioKey(keys)).toBe(false)
    expect(hasUsableImageStudioKey([])).toBe(false)
  })
})
