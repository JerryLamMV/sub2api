<template>
  <BaseDialog
    :show="show"
    :title="template ? t('imageStudio.templates.editTemplate') : t('imageStudio.templates.newTemplate')"
    width="wide"
    @close="emit('close')"
  >
    <div class="space-y-4">
      <div>
        <label class="input-label mb-1.5 block" for="studio-template-name">
          {{ t('imageStudio.templates.dialog.name') }}
        </label>
        <input
          id="studio-template-name"
          v-model="name"
          type="text"
          class="input w-full"
          maxlength="100"
          data-testid="studio-template-name"
          :placeholder="t('imageStudio.templates.dialog.namePlaceholder')"
        />
      </div>
      <div>
        <label class="input-label mb-1.5 block" for="studio-template-prompt">
          {{ t('imageStudio.templates.dialog.prompt') }}
        </label>
        <textarea
          id="studio-template-prompt"
          v-model="prompt"
          rows="5"
          class="input w-full"
          data-testid="studio-template-prompt"
          :placeholder="t('imageStudio.templates.dialog.promptPlaceholder')"
        />
      </div>
      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label class="input-label mb-1.5 block" for="studio-template-tags">
            {{ t('imageStudio.templates.dialog.tags') }}
          </label>
          <input
            id="studio-template-tags"
            v-model="tagsInput"
            type="text"
            class="input w-full"
            data-testid="studio-template-tags"
            :placeholder="t('imageStudio.templates.dialog.tagsPlaceholder')"
          />
        </div>
        <div>
          <label class="input-label mb-1.5 block">{{ t('imageStudio.model.label') }}</label>
          <Select
            :model-value="model"
            :options="modelOptions"
            :aria-label="t('imageStudio.model.label')"
            @update:model-value="onModelChange"
          />
        </div>
      </div>

      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label class="input-label mb-1.5 block">{{ t('imageStudio.specs.aspectRatio') }}</label>
          <Select
            :model-value="aspectRatio"
            :options="aspectOptions"
            :aria-label="t('imageStudio.specs.aspectRatio')"
            @update:model-value="onAspectChange"
          />
        </div>
        <div>
          <label class="input-label mb-1.5 block">{{ t('imageStudio.model.tier') }}</label>
          <Select
            :model-value="tier"
            :options="tierOptions"
            :aria-label="t('imageStudio.model.tier')"
            @update:model-value="onTierChange"
          />
        </div>
        <div>
          <label class="input-label mb-1.5 block">{{ t('imageStudio.specs.quality') }}</label>
          <Select
            :model-value="quality"
            :options="qualityOptions"
            :aria-label="t('imageStudio.specs.quality')"
            @update:model-value="onQualityChange"
          />
        </div>
        <div>
          <label class="input-label mb-1.5 block">{{ t('imageStudio.advanced.outputFormat') }}</label>
          <Select
            :model-value="outputFormat"
            :options="formatOptions"
            :aria-label="t('imageStudio.advanced.outputFormat')"
            @update:model-value="onOutputFormatChange"
          />
        </div>
        <div>
          <label class="input-label mb-1.5 block">{{ t('imageStudio.specs.upscale') }}</label>
          <Select
            :model-value="upscale"
            :options="upscaleOptions"
            :aria-label="t('imageStudio.specs.upscale')"
            @update:model-value="onUpscaleChange"
          />
        </div>
        <div>
          <label class="input-label mb-1.5 block">{{ t('imageStudio.specs.count') }}</label>
          <input
            v-model.number="count"
            type="number"
            min="1"
            max="10"
            class="input w-full"
            :aria-label="t('imageStudio.specs.count')"
          />
        </div>
      </div>

      <div>
        <label class="input-label mb-1.5 block" for="studio-template-style">
          {{ t('imageStudio.specs.stylePlaceholder') }}
        </label>
        <input
          id="studio-template-style"
          v-model="style"
          type="text"
          class="input w-full"
          :placeholder="t('imageStudio.specs.stylePlaceholder')"
        />
      </div>

      <label class="flex cursor-pointer items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
        <input v-model="favorite" type="checkbox" class="h-4 w-4 accent-primary-600" />
        {{ t('imageStudio.templates.dialog.favorite') }}
      </label>
    </div>
    <template #footer>
      <div class="flex justify-end gap-3">
        <button type="button" class="btn btn-secondary" :disabled="saving" @click="emit('close')">
          {{ t('imageStudio.actions.cancel') }}
        </button>
        <button
          type="button"
          class="btn btn-primary"
          data-testid="studio-template-save"
          :disabled="saving"
          @click="handleSubmit"
        >
          {{ saving ? t('imageStudio.templates.dialog.saving') : t('imageStudio.templates.dialog.save') }}
        </button>
      </div>
    </template>
  </BaseDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseDialog from '@/components/common/BaseDialog.vue'
import Select from '@/components/common/Select.vue'
import type { SelectOption } from '@/components/common/Select.vue'
import type { StudioJobParams, StudioTemplate, StudioTemplateInput } from '@/api/imageStudioServer'
import {
  IMAGE_ASPECT_RATIOS,
  IMAGE_BILLING_TIERS,
  IMAGE_UPSCALE_OPTIONS,
  clampImageCount,
  imageQualityOptionsForModel,
  normalizeImageQualityForModel
} from '@/utils/imageStudio/specs'
import type {
  ImageAspectRatio,
  ImageBillingTier,
  ImageOutputFormat,
  ImageQuality,
  ImageUpscale
} from '@/utils/imageStudio/specs'

const props = defineProps<{
  show: boolean
  template: StudioTemplate | null
  models: string[]
  saving: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'submit', payload: StudioTemplateInput): void
}>()

const { t } = useI18n()

const name = ref('')
const prompt = ref('')
const tagsInput = ref('')
const favorite = ref(false)
const model = ref('')
const aspectRatio = ref<ImageAspectRatio>('1:1')
const tier = ref<ImageBillingTier>('2K')
const quality = ref<ImageQuality>('auto')
const outputFormat = ref<ImageOutputFormat>('')
const upscale = ref<ImageUpscale>('')
const style = ref('')
const count = ref(1)

const modelOptions = computed<SelectOption[]>(() => {
  const options: SelectOption[] = [{ value: '', label: t('imageStudio.model.followCurrent') }]
  for (const item of props.models) options.push({ value: item, label: item })
  if (model.value && !options.some((option) => option.value === model.value)) {
    options.push({ value: model.value, label: model.value })
  }
  return options
})

const aspectOptions = computed<SelectOption[]>(() =>
  IMAGE_ASPECT_RATIOS.map((item) => ({ value: item, label: item }))
)
const tierOptions = computed<SelectOption[]>(() =>
  IMAGE_BILLING_TIERS.map((item) => ({
    value: item,
    label: item === 'auto' ? t('imageStudio.specs.tierAuto') : item
  }))
)
const qualityOptions = computed<SelectOption[]>(() =>
  imageQualityOptionsForModel(model.value).map((item) => ({
    value: item,
    label: t(`imageStudio.specs.qualityOptions.${item === '' ? 'auto' : item}`)
  }))
)
const formatOptions = computed<SelectOption[]>(() => [
  { value: '', label: t('imageStudio.advanced.outputFormatDefault') },
  { value: 'png', label: 'PNG' },
  { value: 'jpeg', label: 'JPEG' },
  { value: 'webp', label: 'WebP' }
])
const upscaleOptions = computed<SelectOption[]>(() =>
  IMAGE_UPSCALE_OPTIONS.map((item) => ({
    value: item,
    label:
      item === ''
        ? t('imageStudio.specs.upscaleOptions.none')
        : t(`imageStudio.specs.upscaleOptions.${item}`)
  }))
)

watch(
  [() => props.show, () => props.template],
  ([show, template]) => {
    if (!show) return
    const params: Partial<StudioJobParams> = template?.params ?? {}
    name.value = template?.name ?? ''
    prompt.value = template?.prompt ?? ''
    tagsInput.value = (template?.tags ?? []).join(', ')
    favorite.value = template?.favorite ?? false
    model.value = params.model ?? ''
    aspectRatio.value = (params.aspect_ratio as ImageAspectRatio) || '1:1'
    tier.value = (params.tier as ImageBillingTier) || '2K'
    quality.value = normalizeImageQualityForModel((params.quality as ImageQuality) || 'auto', model.value || 'gpt-image-2')
    outputFormat.value = (params.output_format as ImageOutputFormat) || ''
    upscale.value = (params.upscale as ImageUpscale) || ''
    style.value = params.style ?? ''
    count.value = clampImageCount(params.count ?? 1)
  },
  { immediate: true }
)

function onModelChange(value: string | number | boolean | null): void {
  model.value = typeof value === 'string' ? value : ''
  quality.value = normalizeImageQualityForModel(quality.value, model.value || 'gpt-image-2')
}

function onQualityChange(value: string | number | boolean | null): void {
  quality.value = normalizeImageQualityForModel((value as ImageQuality) ?? 'auto', model.value || 'gpt-image-2')
}

function onAspectChange(value: string | number | boolean | null): void {
  aspectRatio.value = (String(value ?? '1:1') as ImageAspectRatio) || '1:1'
}

function onTierChange(value: string | number | boolean | null): void {
  tier.value = (String(value ?? 'auto') as ImageBillingTier) || 'auto'
}

function onOutputFormatChange(value: string | number | boolean | null): void {
  outputFormat.value = String(value ?? '') as ImageOutputFormat
}

function onUpscaleChange(value: string | number | boolean | null): void {
  upscale.value = String(value ?? '') as ImageUpscale
}

function handleSubmit(): void {
  const seenTags = new Set<string>()
  const tags = tagsInput.value
    .split(/[,，]/)
    .map((tag) => tag.trim())
    .filter((tag) => {
      if (!tag) return false
      const key = tag.toLowerCase()
      if (seenTags.has(key)) return false
      seenTags.add(key)
      return true
    })
  const params: StudioJobParams = {
    model: model.value,
    count: clampImageCount(count.value),
    aspect_ratio: aspectRatio.value,
    tier: tier.value === 'auto' ? '' : tier.value,
    quality: quality.value === 'auto' ? '' : quality.value,
    output_format: outputFormat.value,
    style: style.value.trim(),
    upscale: upscale.value
  }
  emit('submit', {
    name: name.value.trim(),
    prompt: prompt.value.trim(),
    tags,
    favorite: favorite.value,
    params
  })
}
</script>
