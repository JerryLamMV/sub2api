// 图片工作台的请求体构造：纯函数，不发请求。
import {
  clampImageCount,
  normalizeImageQualityForModel,
  resolveGptImageSize
} from '@/utils/imageStudio/specs'
import type { ImageStudioDraft } from '@/utils/imageStudio/specs'
import type { CreateStudioJobPayload } from '@/api/imageStudioServer'

export const isGptImageModel = (model: string): boolean => /^gpt-image(-|$)/i.test(model)

export const createDefaultDraft = (model = ''): ImageStudioDraft => ({
  model,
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

// 仅 gpt-image 家族接收 response_format/size/background/output_format/quality；
// 其余模型的请求体只含 model、prompt、n。prompt 为空由页面拦截，这里不抛错。
export const buildImageGenerationPayload = (draft: ImageStudioDraft): Record<string, unknown> => {
  const effectivePrompt = [draft.prompt.trim(), draft.style.trim()].filter(Boolean).join('\n\n')
  const payload: Record<string, unknown> = {
    model: draft.model.trim(),
    prompt: effectivePrompt,
    n: clampImageCount(draft.count)
  }
  if (!isGptImageModel(draft.model)) return payload
  payload.response_format = 'b64_json'
  const size = resolveGptImageSize(draft.aspectRatio, draft.tier)
  if (size !== null) payload.size = size
  const quality = normalizeImageQualityForModel(draft.quality, draft.model)
  if (quality !== '' && quality !== 'auto') payload.quality = quality
  if (draft.backgroundTransparent) payload.background = 'transparent'
  if (draft.outputFormat !== '') payload.output_format = draft.outputFormat
  return payload
}

// 工作台任务提交载荷：生成交由服务端持久化队列执行，浏览器不再直连网关。
export const buildStudioJobRequest = (
  draft: ImageStudioDraft,
  apiKeyId: number,
  templateId = 0
): CreateStudioJobPayload => {
  const isGptImage = isGptImageModel(draft.model)
  const mode = draft.mode === 'edit' && draft.inputImages.length > 0 ? 'edit' : 'generate'
  const size = isGptImage ? resolveGptImageSize(draft.aspectRatio, draft.tier) : null
  const quality = isGptImage ? normalizeImageQualityForModel(draft.quality, draft.model) : 'auto'
  const payload: CreateStudioJobPayload = {
    api_key_id: apiKeyId,
    mode,
    model: draft.model.trim(),
    prompt: draft.prompt.trim(),
    count: clampImageCount(draft.count),
    style: draft.style.trim(),
    upscale: isGptImage ? draft.upscale : ''
  }
  if (isGptImage) {
    payload.aspect_ratio = draft.aspectRatio
    payload.tier = draft.tier === 'auto' ? '' : draft.tier
    if (size !== null) payload.size = size
    if (quality !== '' && quality !== 'auto') payload.quality = quality
    if (draft.backgroundTransparent) payload.background_transparent = true
    if (draft.outputFormat !== '') payload.output_format = draft.outputFormat
  }
  if (templateId > 0) payload.template_id = templateId
  if (mode === 'edit') payload.input_images = [...draft.inputImages]
  return payload
}
