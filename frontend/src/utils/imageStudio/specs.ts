// 图片工作台的规格常量。尺寸表与后端 image_billing_size.go 的计费档位一一对应，
// 只允许表内的六个值——例如 1536x1024 会被按最长边计为 2K，因此不能出现在选项里。

export type ImageAspectRatio = '1:1' | '16:9' | '9:16'

export type ImageBillingTier = 'auto' | '1K' | '2K' | '4K'

export type ImageOutputFormat = '' | 'png' | 'jpeg' | 'webp'

export type ImageStudioMode = 'generate' | 'edit'

export type ImageQuality = '' | 'auto' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export type ImageUpscale = '' | '2k' | '4k'

export const IMAGE_ASPECT_RATIOS: readonly ImageAspectRatio[] = ['1:1', '16:9', '9:16']

export const IMAGE_BILLING_TIERS: readonly ImageBillingTier[] = ['auto', '1K', '2K', '4K']

// 预设数量；自定义输入允许 1–10（见 clampImageCount）
export const IMAGE_COUNTS: readonly number[] = [1, 2, 4]

// gpt-image 家族可发送的 size；null 表示该比例与档位组合不可用
export const GPT_IMAGE_SIZE_TABLE: Record<
  ImageAspectRatio,
  Record<'1K' | '2K' | '4K', string | null>
> = {
  '1:1': { '1K': '1024x1024', '2K': '2048x2048', '4K': '2880x2880' },
  '16:9': { '1K': null, '2K': '2048x1152', '4K': '3840x2160' },
  '9:16': { '1K': null, '2K': '1152x2048', '4K': '2160x3840' }
}

// 「自动」= 请求里不带 size
export const resolveGptImageSize = (
  aspect: ImageAspectRatio,
  tier: ImageBillingTier
): string | null => {
  if (tier === 'auto') return null
  return GPT_IMAGE_SIZE_TABLE[aspect][tier]
}

export const isTierAvailableForAspect = (aspect: ImageAspectRatio, tier: ImageBillingTier): boolean =>
  tier === 'auto' || GPT_IMAGE_SIZE_TABLE[aspect][tier] !== null

export const clampImageCount = (value: number): number => {
  if (!Number.isFinite(value)) return 1
  return Math.min(10, Math.max(1, Math.trunc(value)))
}

const IMAGE_25_MODEL_REGEX = /^(gpt-image-2\.[56]-(?:flare|sunburst)|gpt-image-2\.6)(-\d{4}-\d{2}-\d{2})?$/

export const isImage25Model = (model: string): boolean => {
  const normalized = model
    .trim()
    .toLowerCase()
    .replace(/-(2k|4k)$/, '')
  return IMAGE_25_MODEL_REGEX.test(normalized)
}

export const imageQualityOptionsForModel = (model: string): ImageQuality[] => {
  const values: ImageQuality[] = ['auto', 'low', 'medium', 'high']
  if (isImage25Model(model)) values.push('xhigh', 'max')
  return values
}

export const normalizeImageQualityForModel = (quality: ImageQuality, model: string): ImageQuality => {
  if ((quality === 'xhigh' || quality === 'max') && !isImage25Model(model)) return 'high'
  return quality
}

export const IMAGE_UPSCALE_OPTIONS: readonly ImageUpscale[] = ['', '2k', '4k']

export interface ImageStudioDraft {
  model: string
  prompt: string
  count: number
  aspectRatio: ImageAspectRatio
  tier: ImageBillingTier
  backgroundTransparent: boolean
  outputFormat: ImageOutputFormat
  mode: ImageStudioMode
  inputImages: string[]
  style: string
  quality: ImageQuality
  upscale: ImageUpscale
}
