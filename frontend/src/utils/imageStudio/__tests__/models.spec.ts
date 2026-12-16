import { describe, expect, it } from 'vitest'
import {
  filterImageModels,
  isImageGenerationModel,
  parseModelCatalog
} from '@/utils/imageStudio/models'

describe('isImageGenerationModel', () => {
  it('recognizes known image model prefixes and -image suffix', () => {
    const positives = [
      'gpt-image-2',
      'gpt-image-1.5',
      'dall-e-3',
      'grok-imagine',
      'nano-banana-3',
      'gemini-3-pro-image',
      'seedream-4-0',
      'flux-pro',
      'qwen-image',
      'cogview-4',
      'doubao-image'
    ]
    positives.forEach((model) => expect(isImageGenerationModel(model)).toBe(true))
  })

  it('rejects non-image models', () => {
    const negatives = ['gpt-6.2-sol', 'claude-sonnet-5', 'deepseek-flash']
    negatives.forEach((model) => expect(isImageGenerationModel(model)).toBe(false))
  })

  it('accepts any model whose id ends with -image even without a known prefix', () => {
    // 不带任何已知前缀、也不带 gemini-，只命中 endsWith('-image') 规则
    expect(isImageGenerationModel('some-custom-image')).toBe(true)
  })

  it('recognizes the remaining catalog prefixes', () => {
    const positives = [
      'kolors-2',
      'hunyuan-image-1',
      'ideogram-v3',
      'recraft-v3',
      'stable-diffusion-3.5',
      'sdxl-1.0',
      'midjourney-v6'
    ]
    positives.forEach((model) => expect(isImageGenerationModel(model)).toBe(true))
  })

  it('lowercases and trims the model name before matching', () => {
    expect(isImageGenerationModel('  GPT-Image-2 ')).toBe(true)
  })

  it('does not treat gemini text models as image models', () => {
    expect(isImageGenerationModel('gemini-3-pro')).toBe(false)
  })
})

describe('parseModelCatalog', () => {
  it('reads data[].id and dedupes by first occurrence', () => {
    expect(parseModelCatalog({ data: [{ id: 'a' }, { id: 'a' }, { id: 'b' }] })).toEqual([
      'a',
      'b'
    ])
  })

  it('reads models[].slug with id fallback', () => {
    expect(parseModelCatalog({ models: [{ slug: 'gpt-image-2' }, { id: 'dall-e-3' }] })).toEqual([
      'gpt-image-2',
      'dall-e-3'
    ])
  })

  it('falls back to id only for a nullish slug', () => {
    expect(parseModelCatalog({ models: [{ slug: null, id: 'dall-e-3' }] })).toEqual(['dall-e-3'])
    expect(parseModelCatalog({ models: [{ id: 'dall-e-3' }] })).toEqual(['dall-e-3'])
  })

  it('drops non-string and whitespace-only ids from data', () => {
    expect(parseModelCatalog({ data: [{ id: 42 }, { id: '  ' }] })).toEqual([])
  })

  // 注意：slug 用 ?? 回退，空字符串不是 nullish，因此 '' 不会回退到 id，而是被丢弃。
  // 若期望「falsy slug 也回退到 id」，需把 models.ts 的 ?? 改为 ||（见 task-8 报告 concern）。
  it('drops an empty-string slug instead of falling back to id', () => {
    expect(parseModelCatalog({ models: [{ slug: '', id: 'dall-e-3' }] })).toEqual([])
  })

  it('returns empty array for null or empty body', () => {
    expect(parseModelCatalog(null)).toEqual([])
    expect(parseModelCatalog({})).toEqual([])
  })
})

describe('filterImageModels', () => {
  it('returns a shallow copy when showAll is true', () => {
    const ids = ['gpt-image-2', 'gpt-6.2-sol']
    const result = filterImageModels(ids, true)
    expect(result).toEqual(ids)
    expect(result).not.toBe(ids)
  })

  it('keeps only image models when showAll is false', () => {
    expect(filterImageModels(['gpt-image-2', 'gpt-6.2-sol'], false)).toEqual(['gpt-image-2'])
  })
})
