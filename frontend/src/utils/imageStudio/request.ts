// 图片工作台的请求体构造：纯函数，不发请求。
import { clampImageCount, resolveGptImageSize } from '@/utils/imageStudio/specs'
import type { ImageStudioDraft } from '@/utils/imageStudio/specs'

export const isGptImageModel = (model: string): boolean => /^gpt-image(-|$)/i.test(model)

export const createDefaultDraft = (model = ''): ImageStudioDraft => ({
  model,
  prompt: '',
  count: 1,
  aspectRatio: '1:1',
  tier: 'auto',
  backgroundTransparent: false,
  outputFormat: ''
})

// 仅 gpt-image 家族接收 response_format/size/background/output_format；
// 其余模型的请求体只含 model、prompt、n。prompt 为空由页面拦截，这里不抛错。
export const buildImageGenerationPayload = (draft: ImageStudioDraft): Record<string, unknown> => {
  const payload: Record<string, unknown> = {
    model: draft.model.trim(),
    prompt: draft.prompt.trim(),
    n: clampImageCount(draft.count)
  }
  if (!isGptImageModel(draft.model)) return payload
  payload.response_format = 'b64_json'
  const size = resolveGptImageSize(draft.aspectRatio, draft.tier)
  if (size !== null) payload.size = size
  if (draft.backgroundTransparent) payload.background = 'transparent'
  if (draft.outputFormat !== '') payload.output_format = draft.outputFormat
  return payload
}
