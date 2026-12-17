import { describe, expect, it } from 'vitest'
import { IMAGE_STYLE_PRESETS, findImageStylePresetId } from '@/utils/imageStudio/styles'
import {
  MAX_STUDIO_REFERENCE_IMAGES,
  validateStudioReferenceBatch
} from '@/utils/imageStudio/references'
import {
  buildDraftFromJob,
  buildDraftFromTemplate,
  draftFromTemplateParams,
  templateParamsFromDraft
} from '@/utils/imageStudio/templateApply'
import { createDefaultDraft } from '@/utils/imageStudio/request'
import { splitImageModelTier, composeImageModelTier } from '@/utils/imageStudio/models'
import type { StudioJob, StudioTemplate } from '@/api/imageStudioServer'

describe('style presets', () => {
  it('exposes eight presets and resolves preset ids from prompts', () => {
    expect(IMAGE_STYLE_PRESETS).toHaveLength(8)
    const preset = IMAGE_STYLE_PRESETS[3]!
    expect(findImageStylePresetId(`  ${preset.prompt}  `)).toBe(preset.id)
    expect(findImageStylePresetId('custom style')).toBeNull()
    expect(findImageStylePresetId('')).toBeNull()
  })
})

describe('reference validation', () => {
  it('rejects too many images', () => {
    const existing = Array.from({ length: MAX_STUDIO_REFERENCE_IMAGES }, () => 'data:image/png;base64,AAAA')
    expect(validateStudioReferenceBatch(existing, [{ type: 'image/png', size: 10 }])).toEqual({
      reason: 'count'
    })
  })

  it('rejects unsupported types and oversized files', () => {
    expect(validateStudioReferenceBatch([], [{ type: 'image/gif', size: 10 }])).toEqual({ reason: 'type' })
    expect(
      validateStudioReferenceBatch([], [{ type: 'image/png', size: 21 * 1024 * 1024 }])
    ).toEqual({ reason: 'size' })
  })

  it('accepts valid images within limits', () => {
    expect(
      validateStudioReferenceBatch(['data:image/png;base64,AAAA'], [
        { type: 'image/jpeg', size: 1024 },
        { type: 'image/webp', size: 2048 }
      ])
    ).toBeNull()
  })
})

describe('template apply helpers', () => {
  it('applies template params, derives size/aspect, normalizes quality and clears references', () => {
    const template: StudioTemplate = {
      id: 1,
      name: '电影感',
      prompt: '山野日出',
      tags: [],
      params: {
        model: 'gpt-image-2',
        count: 3,
        aspect_ratio: '16:9',
        tier: '4K',
        quality: 'max',
        output_format: 'webp',
        style: 'cinematic',
        upscale: '4k'
      },
      favorite: false,
      use_count: 0,
      created_at: '2026-12-17T00:00:00Z',
      updated_at: '2026-12-17T00:00:00Z'
    }
    const current = {
      ...createDefaultDraft('flux-pro'),
      mode: 'edit' as const,
      inputImages: ['data:image/png;base64,AAAA']
    }
    const next = buildDraftFromTemplate(current, template)
    expect(next.model).toBe('gpt-image-2')
    expect(next.prompt).toBe('山野日出')
    expect(next.count).toBe(3)
    expect(next.aspectRatio).toBe('16:9')
    expect(next.tier).toBe('4K')
    expect(next.quality).toBe('high') // gpt-image-2 normalizes max -> high
    expect(next.outputFormat).toBe('webp')
    expect(next.style).toBe('cinematic')
    expect(next.upscale).toBe('4k')
    expect(next.mode).toBe('generate')
    expect(next.inputImages).toEqual([])
  })

  it('derives aspect/tier from explicit size when template omits them', () => {
    const next = draftFromTemplateParams(createDefaultDraft('gpt-image-2'), 'p', {
      size: '2160x3840',
      count: 1
    })
    expect(next.aspectRatio).toBe('9:16')
    expect(next.tier).toBe('4K')
  })

  it('builds an edit-mode draft from a job with reference images', () => {
    const job: Pick<StudioJob, 'model' | 'prompt' | 'params' | 'mode' | 'inputs'> = {
      model: 'gpt-image-2.6-flare',
      prompt: 'change background',
      params: {
        model: 'gpt-image-2.6-flare',
        count: 1,
        aspect_ratio: '1:1',
        tier: '2K',
        quality: 'xhigh',
        upscale: '2k'
      },
      mode: 'edit',
      inputs: [{ index: 0, mime_type: 'image/png', bytes: 10 }]
    }
    const next = buildDraftFromJob(createDefaultDraft('gpt-image-2'), job, ['data:image/png;base64,AAAA'])
    expect(next.model).toBe('gpt-image-2.6-flare')
    expect(next.mode).toBe('edit')
    expect(next.inputImages).toEqual(['data:image/png;base64,AAAA'])
    expect(next.quality).toBe('xhigh')
    expect(next.tier).toBe('2K')
    expect(next.upscale).toBe('2k')
  })

  it('forwards job mode when inputs exist even if mode field says generate', () => {
    const job: Pick<StudioJob, 'model' | 'prompt' | 'params' | 'mode' | 'inputs'> = {
      model: 'gpt-image-2',
      prompt: 'edit',
      params: { count: 1 },
      mode: 'generate',
      inputs: [{ index: 0, mime_type: 'image/png', bytes: 10 }]
    }
    const next = buildDraftFromJob(createDefaultDraft('gpt-image-2'), job, ['data:image/png;base64,AAAA'])
    expect(next.mode).toBe('edit')
    expect(next.inputImages).toHaveLength(1)
  })

  it('serializes draft parameters for templates', () => {
    const draft = {
      ...createDefaultDraft('gpt-image-2.6-flare'),
      count: 2,
      aspectRatio: '9:16' as const,
      tier: '2K' as const,
      quality: 'max' as const,
      outputFormat: 'webp' as const,
      style: 'soft',
      upscale: '2k' as const
    }
    expect(templateParamsFromDraft(draft)).toEqual({
      model: 'gpt-image-2.6-flare',
      count: 2,
      aspect_ratio: '9:16',
      tier: '2K',
      quality: 'max',
      output_format: 'webp',
      style: 'soft',
      upscale: '2k'
    })
  })
})

describe('model tier helpers', () => {
  it('splits and composes tier suffixes', () => {
    expect(splitImageModelTier('gpt-image-2-4k')).toEqual({ baseModel: 'gpt-image-2', tier: '4k' })
    expect(splitImageModelTier('gpt-image-2-2k')).toEqual({ baseModel: 'gpt-image-2', tier: '2k' })
    expect(splitImageModelTier('gpt-image-2.6-flare')).toEqual({
      baseModel: 'gpt-image-2.6-flare',
      tier: null
    })
    expect(composeImageModelTier('gpt-image-2', '1k')).toBe('gpt-image-2')
    expect(composeImageModelTier('gpt-image-2', '4k')).toBe('gpt-image-2-4k')
  })
})
