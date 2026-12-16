import { describe, expect, it } from 'vitest'
import {
  buildImageGenerationPayload,
  createDefaultDraft,
  isGptImageModel
} from '@/utils/imageStudio/request'
import { resolveGptImageSize } from '@/utils/imageStudio/specs'

describe('isGptImageModel', () => {
  it('matches the gpt-image family', () => {
    expect(isGptImageModel('gpt-image-2')).toBe(true)
    expect(isGptImageModel('gpt-image')).toBe(true)
    expect(isGptImageModel('GPT-Image-1.5')).toBe(true)
  })

  it('rejects other models and partial matches', () => {
    expect(isGptImageModel('flux-pro')).toBe(false)
    expect(isGptImageModel('dall-e-3')).toBe(false)
    expect(isGptImageModel('gpt-imagefoo')).toBe(false)
    expect(isGptImageModel('my-gpt-image-2')).toBe(false)
  })

  it('does not normalize whitespace before matching', () => {
    expect(isGptImageModel(' gpt-image-2')).toBe(false)
  })
})

describe('createDefaultDraft', () => {
  it('fills the defaults for a given model', () => {
    expect(createDefaultDraft('gpt-image-2')).toEqual({
      model: 'gpt-image-2',
      prompt: '',
      count: 1,
      aspectRatio: '1:1',
      tier: 'auto',
      backgroundTransparent: false,
      outputFormat: ''
    })
  })

  it('defaults the model to an empty string', () => {
    expect(createDefaultDraft().model).toBe('')
  })
})

describe('buildImageGenerationPayload', () => {
  it('sends gpt-image fields with a resolved size', () => {
    const payload = buildImageGenerationPayload({
      ...createDefaultDraft('gpt-image-2'),
      prompt: '  猫  ',
      aspectRatio: '1:1',
      tier: '1K'
    })
    expect(payload).toEqual({
      model: 'gpt-image-2',
      prompt: '猫',
      n: 1,
      response_format: 'b64_json',
      size: '1024x1024'
    })
  })

  it('omits size for auto tier and for unavailable combos', () => {
    expect(resolveGptImageSize('1:1', '4K')).toBeNull()
    const auto = buildImageGenerationPayload(createDefaultDraft('gpt-image-2'))
    expect('size' in auto).toBe(false)
    const unavailable = buildImageGenerationPayload({
      ...createDefaultDraft('gpt-image-2'),
      aspectRatio: '1:1',
      tier: '4K'
    })
    expect('size' in unavailable).toBe(false)
  })

  it('appends background and output_format when set, in contract order', () => {
    const payload = buildImageGenerationPayload({
      ...createDefaultDraft('gpt-image-2'),
      tier: '1K',
      backgroundTransparent: true,
      outputFormat: 'webp'
    })
    expect(payload).toEqual({
      model: 'gpt-image-2',
      prompt: '',
      n: 1,
      response_format: 'b64_json',
      size: '1024x1024',
      background: 'transparent',
      output_format: 'webp'
    })
    expect(Object.keys(payload)).toEqual([
      'model',
      'prompt',
      'n',
      'response_format',
      'size',
      'background',
      'output_format'
    ])
  })

  it('sends only model, prompt and n for non-gpt-image models', () => {
    const payload = buildImageGenerationPayload({
      ...createDefaultDraft('flux-pro'),
      backgroundTransparent: true,
      outputFormat: 'png',
      tier: '2K'
    })
    expect(payload).toEqual({ model: 'flux-pro', prompt: '', n: 1 })
    expect(Object.keys(payload)).toEqual(['model', 'prompt', 'n'])
  })

  it('clamps n through clampImageCount', () => {
    const payload = buildImageGenerationPayload({
      ...createDefaultDraft('gpt-image-2'),
      count: 99
    })
    expect(payload.n).toBe(10)
  })

  it('trims a whitespace-only prompt to an empty string', () => {
    expect(
      buildImageGenerationPayload({ ...createDefaultDraft('gpt-image-2'), prompt: '   ' }).prompt
    ).toBe('')
    expect(
      buildImageGenerationPayload({ ...createDefaultDraft('flux-pro'), prompt: '\n\t ' }).prompt
    ).toBe('')
  })
})
