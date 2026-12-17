import { describe, expect, it } from 'vitest'
import {
  buildImageGenerationPayload,
  buildStudioJobRequest,
  createDefaultDraft,
  isGptImageModel
} from '@/utils/imageStudio/request'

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
      outputFormat: '',
      mode: 'generate',
      inputImages: [],
      style: '',
      quality: 'auto',
      upscale: ''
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

  it('supports the 4K square tier and omits size for auto', () => {
    const square4k = buildImageGenerationPayload({
      ...createDefaultDraft('gpt-image-2'),
      aspectRatio: '1:1',
      tier: '4K'
    })
    expect(square4k.size).toBe('2880x2880')
    const auto = buildImageGenerationPayload(createDefaultDraft('gpt-image-2'))
    expect('size' in auto).toBe(false)
  })

  it('appends style, quality, background and output_format when set', () => {
    const payload = buildImageGenerationPayload({
      ...createDefaultDraft('gpt-image-2.6-flare'),
      prompt: '猫',
      style: 'cinematic',
      tier: '1K',
      quality: 'max',
      backgroundTransparent: true,
      outputFormat: 'webp'
    })
    expect(payload).toEqual({
      model: 'gpt-image-2.6-flare',
      prompt: '猫\n\ncinematic',
      n: 1,
      response_format: 'b64_json',
      size: '1024x1024',
      quality: 'max',
      background: 'transparent',
      output_format: 'webp'
    })
  })

  it('sends only model, prompt and n for non-gpt-image models', () => {
    const payload = buildImageGenerationPayload({
      ...createDefaultDraft('flux-pro'),
      style: 'soft',
      backgroundTransparent: true,
      outputFormat: 'png',
      tier: '2K'
    })
    expect(payload).toEqual({ model: 'flux-pro', prompt: 'soft', n: 1 })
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

describe('buildStudioJobRequest', () => {
  it('builds the server queue payload for gpt-image models', () => {
    const payload = buildStudioJobRequest(
      {
        ...createDefaultDraft('gpt-image-2.6-flare'),
        prompt: '  cat ',
        count: 2,
        aspectRatio: '16:9',
        tier: '4K',
        quality: 'xhigh',
        backgroundTransparent: true,
        outputFormat: 'webp',
        style: 'cinematic',
        upscale: '4k'
      },
      11,
      7
    )
    expect(payload).toEqual({
      api_key_id: 11,
      mode: 'generate',
      model: 'gpt-image-2.6-flare',
      prompt: 'cat',
      count: 2,
      style: 'cinematic',
      upscale: '4k',
      aspect_ratio: '16:9',
      tier: '4K',
      size: '3840x2160',
      quality: 'xhigh',
      background_transparent: true,
      output_format: 'webp',
      template_id: 7
    })
  })

  it('strips gpt-only params for non-gpt models and keeps style', () => {
    const payload = buildStudioJobRequest(
      {
        ...createDefaultDraft('flux-pro'),
        prompt: 'cat',
        tier: '2K',
        quality: 'high',
        upscale: '2k',
        style: 'soft'
      },
      5
    )
    expect(payload).toEqual({
      api_key_id: 5,
      mode: 'generate',
      model: 'flux-pro',
      prompt: 'cat',
      count: 1,
      style: 'soft',
      upscale: ''
    })
  })

  it('switches to edit mode with reference images', () => {
    const payload = buildStudioJobRequest(
      {
        ...createDefaultDraft('gpt-image-2'),
        prompt: 'edit it',
        mode: 'edit',
        inputImages: ['data:image/png;base64,AAAA'],
        aspectRatio: '1:1',
        tier: 'auto'
      },
      9
    )
    expect(payload.mode).toBe('edit')
    expect(payload.input_images).toEqual(['data:image/png;base64,AAAA'])
    expect(payload.tier).toBe('')
    expect('size' in payload).toBe(false)
    expect(payload.quality).toBeUndefined()
  })

  it('keeps generate mode when edit has no references', () => {
    const payload = buildStudioJobRequest(
      { ...createDefaultDraft('gpt-image-2'), prompt: 'cat', mode: 'edit' },
      1
    )
    expect(payload.mode).toBe('generate')
    expect(payload.input_images).toBeUndefined()
  })
})
