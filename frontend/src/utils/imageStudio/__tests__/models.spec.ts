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
