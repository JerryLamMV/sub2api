const IMAGE_MODEL_PREFIXES = [
  'gpt-image',
  'dall-e',
  'grok-imagine',
  'nano-banana',
  'seedream',
  'flux',
  'qwen-image',
  'kolors',
  'cogview',
  'hunyuan-image',
  'ideogram',
  'recraft',
  'stable-diffusion',
  'sdxl',
  'midjourney',
  'doubao-image'
]

// gemini- 前缀仅限同时包含 image 的模型名，避免把 gemini-3-pro 等文本模型误判进去
export const isImageGenerationModel = (model: string): boolean => {
  const name = model.toLowerCase().trim()
  if (name.endsWith('-image')) return true
  if (name.startsWith('gemini-')) return name.includes('image')
  return IMAGE_MODEL_PREFIXES.some((prefix) => name.startsWith(prefix))
}

export const parseModelCatalog = (body: unknown): string[] => {
  const ids: string[] = []
  const push = (value: unknown) => {
    if (typeof value !== 'string') return
    const id = value.trim()
    if (id) ids.push(id)
  }
  const data = (body as any)?.data
  if (Array.isArray(data)) data.forEach((item: any) => push(item?.id))
  const models = (body as any)?.models
  if (Array.isArray(models)) models.forEach((item: any) => push(item?.slug ?? item?.id))
  return [...new Set(ids)]
}

export const filterImageModels = (ids: string[], showAll: boolean): string[] =>
  showAll ? [...ids] : ids.filter((id) => isImageGenerationModel(id))
