import type { StudioJob, StudioJobParams, StudioTemplate } from '@/api/imageStudioServer'
import {
  GPT_IMAGE_SIZE_TABLE,
  IMAGE_ASPECT_RATIOS,
  clampImageCount,
  normalizeImageQualityForModel
} from '@/utils/imageStudio/specs'
import type {
  ImageAspectRatio,
  ImageBillingTier,
  ImageOutputFormat,
  ImageQuality,
  ImageStudioDraft,
  ImageUpscale
} from '@/utils/imageStudio/specs'

const sanitizeAspect = (value: unknown): ImageAspectRatio => {
  const raw = typeof value === 'string' ? value.trim() : ''
  return (IMAGE_ASPECT_RATIOS as readonly string[]).includes(raw) ? (raw as ImageAspectRatio) : '1:1'
}

const sanitizeTier = (value: unknown): ImageBillingTier => {
  const raw = typeof value === 'string' ? value.trim().toUpperCase() : ''
  if (raw === '1K' || raw === '2K' || raw === '4K') return raw
  return 'auto'
}

const deriveAspectAndTierFromSize = (size: unknown): { aspect: ImageAspectRatio; tier: ImageBillingTier } | null => {
  const raw = typeof size === 'string' ? size.trim().toLowerCase() : ''
  if (!raw) return null
  for (const aspect of IMAGE_ASPECT_RATIOS) {
    for (const tier of ['1K', '2K', '4K'] as const) {
      if (GPT_IMAGE_SIZE_TABLE[aspect][tier] === raw) {
        return { aspect, tier }
      }
    }
  }
  return null
}

const sanitizeQuality = (value: unknown): ImageQuality => {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (raw === 'low' || raw === 'medium' || raw === 'high' || raw === 'xhigh' || raw === 'max') return raw
  return 'auto'
}

const sanitizeOutputFormat = (value: unknown): ImageOutputFormat =>
  value === 'png' || value === 'jpeg' || value === 'webp' ? value : ''

const sanitizeUpscale = (value: unknown): ImageUpscale =>
  value === '2k' || value === '4k' ? value : ''

export const draftFromTemplateParams = (
  current: ImageStudioDraft,
  prompt: string,
  params: Partial<StudioJobParams> | undefined
): ImageStudioDraft => {
  const source = params ?? {}
  let aspect = sanitizeAspect(source.aspect_ratio)
  let tier = sanitizeTier(source.tier)
  const derived = deriveAspectAndTierFromSize(source.size)
  if (derived) {
    if (!source.aspect_ratio) aspect = derived.aspect
    if (!source.tier || source.tier === 'auto') tier = derived.tier
  }
  const model = typeof source.model === 'string' && source.model.trim() ? source.model.trim() : current.model
  return {
    ...current,
    model,
    prompt,
    style: typeof source.style === 'string' ? source.style : '',
    count: clampImageCount(source.count ?? 1),
    aspectRatio: aspect,
    tier,
    quality: normalizeImageQualityForModel(sanitizeQuality(source.quality), model),
    backgroundTransparent: Boolean(source.background_transparent),
    outputFormat: sanitizeOutputFormat(source.output_format),
    upscale: sanitizeUpscale(source.upscale),
    mode: 'generate',
    inputImages: []
  }
}

export const buildDraftFromTemplate = (current: ImageStudioDraft, template: StudioTemplate): ImageStudioDraft =>
  draftFromTemplateParams(current, template.prompt, template.params)

export const buildDraftFromJob = (
  current: ImageStudioDraft,
  job: Pick<StudioJob, 'model' | 'prompt' | 'params' | 'mode' | 'inputs'>,
  inputImages: string[]
): ImageStudioDraft => {
  const params = job.params ?? { count: 1 }
  const base = draftFromTemplateParams(current, job.prompt, params)
  const model = job.model?.trim() || base.model
  const isEdit = job.mode === 'edit' || inputImages.length > 0 || (job.inputs?.length ?? 0) > 0
  return {
    ...base,
    model,
    quality: normalizeImageQualityForModel(base.quality, model),
    mode: isEdit ? 'edit' : 'generate',
    inputImages: isEdit ? inputImages : []
  }
}

export const templateParamsFromDraft = (draft: ImageStudioDraft): Partial<StudioJobParams> => ({
  model: draft.model.trim(),
  count: clampImageCount(draft.count),
  aspect_ratio: draft.aspectRatio,
  tier: draft.tier === 'auto' ? '' : draft.tier,
  quality: draft.quality === 'auto' ? '' : draft.quality,
  output_format: draft.outputFormat,
  style: draft.style.trim(),
  upscale: draft.upscale
})
