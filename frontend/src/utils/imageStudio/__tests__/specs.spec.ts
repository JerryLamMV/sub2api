import { describe, expect, it } from 'vitest'
import {
  IMAGE_ASPECT_RATIOS,
  IMAGE_BILLING_TIERS,
  IMAGE_COUNTS,
  GPT_IMAGE_SIZE_TABLE,
  resolveGptImageSize,
  clampImageCount,
  imageQualityOptionsForModel,
  isImage25Model,
  isTierAvailableForAspect,
  normalizeImageQualityForModel
} from '@/utils/imageStudio/specs'

describe('spec constants', () => {
  it('exposes the fixed aspect ratio, tier and count options', () => {
    expect([...IMAGE_ASPECT_RATIOS]).toEqual(['1:1', '16:9', '9:16'])
    expect([...IMAGE_BILLING_TIERS]).toEqual(['auto', '1K', '2K', '4K'])
    expect([...IMAGE_COUNTS]).toEqual([1, 2, 4])
  })
})

describe('GPT_IMAGE_SIZE_TABLE', () => {
  it('contains the billing sizes the backend accepts', () => {
    expect(GPT_IMAGE_SIZE_TABLE).toEqual({
      '1:1': { '1K': '1024x1024', '2K': '2048x2048', '4K': '2880x2880' },
      '16:9': { '1K': null, '2K': '2048x1152', '4K': '3840x2160' },
      '9:16': { '1K': null, '2K': '1152x2048', '4K': '2160x3840' }
    })
  })

  // 直接复刻后端 image_billing_size.go 规则，防止上游改规则时静默错账
  it('anchors every non-null size to the backend billing rules', () => {
    const cases: Array<[string, string]> = [
      ['1024x1024', '1K'],
      ['2048x2048', '2K'],
      ['2048x1152', '2K'],
      ['1152x2048', '2K'],
      ['3840x2160', '4K'],
      ['2160x3840', '4K'],
      ['2880x2880', '4K']
    ]
    const caseTiers = new Map(cases)
    const backendTier = (size: string): string => {
      const [width = 0, height = 0] = size.split('x').map(Number)
      const longest = Math.max(width, height)
      if (longest <= 1024) return '1K'
      if (longest <= 2048) return '2K'
      return '4K'
    }
    const sizeTiers: Array<'1K' | '2K' | '4K'> = ['1K', '2K', '4K']
    IMAGE_ASPECT_RATIOS.forEach((aspect) => {
      sizeTiers.forEach((tier) => {
        const size = GPT_IMAGE_SIZE_TABLE[aspect][tier]
        if (size === null) return
        expect(caseTiers.has(size)).toBe(true)
        expect(caseTiers.get(size)).toBe(tier)
        expect(backendTier(size)).toBe(tier)
      })
    })
  })
})

describe('resolveGptImageSize', () => {
  it('maps available aspect and tier combos to their table size', () => {
    expect(resolveGptImageSize('1:1', '1K')).toBe('1024x1024')
    expect(resolveGptImageSize('1:1', '2K')).toBe('2048x2048')
    expect(resolveGptImageSize('1:1', '4K')).toBe('2880x2880')
    expect(resolveGptImageSize('16:9', '2K')).toBe('2048x1152')
    expect(resolveGptImageSize('16:9', '4K')).toBe('3840x2160')
    expect(resolveGptImageSize('9:16', '2K')).toBe('1152x2048')
    expect(resolveGptImageSize('9:16', '4K')).toBe('2160x3840')
  })

  it('returns null for auto and for unavailable combos', () => {
    expect(resolveGptImageSize('1:1', 'auto')).toBeNull()
    expect(resolveGptImageSize('16:9', '1K')).toBeNull()
    expect(resolveGptImageSize('9:16', '1K')).toBeNull()
  })
})

describe('tier availability', () => {
  it('marks unavailable tier/aspect combinations', () => {
    expect(isTierAvailableForAspect('1:1', 'auto')).toBe(true)
    expect(isTierAvailableForAspect('1:1', '4K')).toBe(true)
    expect(isTierAvailableForAspect('16:9', '1K')).toBe(false)
    expect(isTierAvailableForAspect('9:16', '2K')).toBe(true)
  })
})

describe('image quality tiers', () => {
  it('detects gpt-image 2.5/2.6 models for xhigh/max quality', () => {
    expect(isImage25Model('gpt-image-2.6-flare')).toBe(true)
    expect(isImage25Model('gpt-image-2.5-sunburst')).toBe(true)
    expect(isImage25Model('gpt-image-2.6')).toBe(true)
    expect(isImage25Model('gpt-image-2.6-flare-4k')).toBe(true)
    expect(isImage25Model('gpt-image-2')).toBe(false)
    expect(isImage25Model('gpt-image-1.5')).toBe(false)
  })

  it('only exposes xhigh/max for 2.5+ models and normalizes legacy models to high', () => {
    expect(imageQualityOptionsForModel('gpt-image-2')).toEqual(['auto', 'low', 'medium', 'high'])
    expect(imageQualityOptionsForModel('gpt-image-2.6-flare')).toEqual([
      'auto',
      'low',
      'medium',
      'high',
      'xhigh',
      'max'
    ])
    expect(normalizeImageQualityForModel('max', 'gpt-image-2')).toBe('high')
    expect(normalizeImageQualityForModel('xhigh', 'gpt-image-2.6-flare')).toBe('xhigh')
  })
})

describe('clampImageCount', () => {
  it('clamps to the 1-10 range', () => {
    expect(clampImageCount(0)).toBe(1)
    expect(clampImageCount(99)).toBe(10)
    expect(clampImageCount(-3)).toBe(1)
    expect(clampImageCount(1)).toBe(1)
    expect(clampImageCount(10)).toBe(10)
  })

  it('maps non-finite values to 1 and truncates decimals', () => {
    expect(clampImageCount(NaN)).toBe(1)
    expect(clampImageCount(Infinity)).toBe(1)
    expect(clampImageCount(3.7)).toBe(3)
  })
})
