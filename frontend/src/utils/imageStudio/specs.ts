// 图片工作台的规格常量。尺寸表与后端 image_billing_size.go 的计费档位一一对应，
// 只允许表内的六个值——例如 1536x1024 会被按最长边计为 2K，因此不能出现在选项里。

export type ImageAspectRatio = '1:1' | '16:9' | '9:16'

export type ImageBillingTier = 'auto' | '1K' | '2K' | '4K'

export type ImageOutputFormat = '' | 'png' | 'jpeg' | 'webp'

export const IMAGE_ASPECT_RATIOS: readonly ImageAspectRatio[] = ['1:1', '16:9', '9:16']

export const IMAGE_BILLING_TIERS: readonly ImageBillingTier[] = ['auto', '1K', '2K', '4K']

// 预设数量；自定义输入允许 1–10（见 clampImageCount）
export const IMAGE_COUNTS: readonly number[] = [1, 2, 4]

// gpt-image 家族可发送的 size；null 表示该比例与档位组合不可用
export const GPT_IMAGE_SIZE_TABLE: Record<
  ImageAspectRatio,
  Record<'1K' | '2K' | '4K', string | null>
> = {
  '1:1': { '1K': '1024x1024', '2K': '2048x2048', '4K': null },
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

export const clampImageCount = (value: number): number => {
  if (!Number.isFinite(value)) return 1
  return Math.min(10, Math.max(1, Math.trunc(value)))
}

export interface ImageStudioDraft {
  model: string
  prompt: string
  count: number
  aspectRatio: ImageAspectRatio
  tier: ImageBillingTier
  backgroundTransparent: boolean
  outputFormat: ImageOutputFormat
}
