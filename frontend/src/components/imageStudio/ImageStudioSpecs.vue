<template>
  <div :class="isBottom ? 'flex flex-wrap items-start gap-x-6 gap-y-4' : 'space-y-4'">
    <!-- gpt-image 家族：比例 / 质量 / 本地放大 / 高级 -->
    <template v-if="isGptImage">
      <div :class="isBottom ? 'contents' : 'grid gap-4 sm:grid-cols-2'">
        <div>
          <p class="input-label mb-2 block">{{ t('imageStudio.specs.aspectRatio') }}</p>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="aspect in IMAGE_ASPECT_RATIOS"
              :key="aspect"
              type="button"
              :data-testid="`studio-aspect-${aspect}`"
              :class="chipClass(draft.aspectRatio === aspect)"
              :disabled="disabled"
              :aria-pressed="draft.aspectRatio === aspect"
              @click="selectAspect(aspect)"
            >
              {{ aspect }}
            </button>
          </div>
        </div>

        <div class="space-y-4">
          <div>
            <label class="input-label mb-1.5 block" :for="`studio-quality-${uid}`">
              {{ t('imageStudio.specs.quality') }}
            </label>
            <Select
              :id="`studio-quality-${uid}`"
              :model-value="draft.quality"
              :options="qualityOptions"
              :disabled="disabled"
              :aria-label="t('imageStudio.specs.quality')"
              @update:model-value="setQuality"
            />
          </div>
          <div>
            <label class="input-label mb-1.5 block" :for="`studio-upscale-${uid}`">
              {{ t('imageStudio.specs.upscale') }}
            </label>
            <Select
              :id="`studio-upscale-${uid}`"
              :model-value="draft.upscale"
              :options="upscaleOptions"
              :disabled="disabled"
              :aria-label="t('imageStudio.specs.upscale')"
              @update:model-value="setUpscale"
            />
            <p v-if="draft.upscale !== ''" class="input-hint mt-1.5">
              {{ t('imageStudio.specs.upscaleHint') }}
            </p>
          </div>
        </div>
      </div>
    </template>

    <p v-else class="text-sm text-gray-600 dark:text-gray-300">
      {{ t('imageStudio.specs.genericHint') }}
    </p>

    <!-- 风格预设：所有模型都可用，服务端会附加到提示词末尾 -->
    <div>
      <div class="mb-2 flex items-center justify-between gap-2">
        <p class="input-label">{{ t('imageStudio.specs.style') }}</p>
        <button
          v-if="draft.style !== ''"
          type="button"
          class="btn btn-ghost btn-sm"
          data-testid="studio-style-clear"
          :disabled="disabled"
          @click="setStyle('')"
        >
          {{ t('imageStudio.specs.styleClear') }}
        </button>
      </div>
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <button
          v-for="preset in IMAGE_STYLE_PRESETS"
          :key="preset.id"
          type="button"
          :data-testid="`studio-style-${preset.id}`"
          :class="styleChipClass(draft.style === preset.prompt)"
          :disabled="disabled"
          :aria-pressed="draft.style === preset.prompt"
          @click="toggleStylePreset(preset.prompt)"
        >
          <span
            class="h-3 w-3 flex-shrink-0 rounded-full ring-1 ring-black/10"
            :style="{ background: swatchFor(preset.id) }"
          />
          <span class="truncate">{{ t(`imageStudio.specs.styles.${preset.id}`) }}</span>
        </button>
      </div>
      <input
        type="text"
        class="input mt-2 w-full"
        data-testid="studio-style-input"
        :value="draft.style"
        :placeholder="t('imageStudio.specs.stylePlaceholder')"
        :aria-label="t('imageStudio.specs.stylePlaceholder')"
        :disabled="disabled"
        @input="setStyle(($event.target as HTMLInputElement).value)"
      />
      <p class="input-hint mt-1">
        {{ t('imageStudio.specs.styleHint') }}
      </p>
    </div>

    <!-- 高级区：gpt-image 专属 -->
    <details v-if="isGptImage" class="rounded-xl border border-gray-200 dark:border-dark-600">
      <summary
        class="cursor-pointer select-none px-4 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-200"
      >
        {{ t('imageStudio.advanced.title') }}
      </summary>
      <div class="space-y-3 border-t border-gray-100 px-4 py-3 dark:border-dark-700">
        <fieldset
          :disabled="disabled"
          data-testid="studio-advanced-transparent"
          class="flex items-center justify-between gap-3 border-0 p-0 disabled:opacity-60"
        >
          <span class="text-sm text-gray-600 dark:text-gray-300">
            {{ t('imageStudio.advanced.transparentBackground') }}
          </span>
          <Toggle :model-value="draft.backgroundTransparent" @update:model-value="setTransparent" />
        </fieldset>
        <fieldset :disabled="disabled" class="border-0 p-0 disabled:opacity-60">
          <label class="input-label mb-1.5 block">{{ t('imageStudio.advanced.outputFormat') }}</label>
          <Select
            :model-value="draft.outputFormat"
            :options="outputFormatOptions"
            :disabled="disabled"
            :aria-label="t('imageStudio.advanced.outputFormat')"
            @update:model-value="setOutputFormat"
          />
        </fieldset>
      </div>
    </details>

    <!-- 张数：所有模型都显示 -->
    <div>
      <p class="input-label mb-2 block">{{ t('imageStudio.specs.count') }}</p>
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-for="count in IMAGE_COUNTS"
          :key="count"
          type="button"
          :data-testid="`studio-count-${count}`"
          :class="chipClass(draft.count === count)"
          :disabled="disabled"
          :aria-pressed="draft.count === count"
          @click="selectCount(count)"
        >
          {{ count }}
        </button>
        <input
          type="number"
          min="1"
          max="10"
          :value="draft.count"
          :placeholder="t('imageStudio.specs.customCount')"
          :aria-label="t('imageStudio.specs.count')"
          :disabled="disabled"
          data-testid="studio-count-input"
          class="input w-24"
          @change="onCountChange"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import Select from '@/components/common/Select.vue'
import Toggle from '@/components/common/Toggle.vue'
import type { SelectOption } from '@/components/common/Select.vue'
import { isGptImageModel } from '@/utils/imageStudio/request'
import { IMAGE_STYLE_PRESETS } from '@/utils/imageStudio/styles'
import {
  IMAGE_ASPECT_RATIOS,
  IMAGE_COUNTS,
  IMAGE_UPSCALE_OPTIONS,
  clampImageCount,
  imageQualityOptionsForModel,
  isTierAvailableForAspect,
  normalizeImageQualityForModel
} from '@/utils/imageStudio/specs'
import type {
  ImageAspectRatio,
  ImageOutputFormat,
  ImageQuality,
  ImageStudioDraft,
  ImageUpscale
} from '@/utils/imageStudio/specs'

interface Props {
  model: string
  disabled?: boolean
  layout?: 'side' | 'bottom'
}

const props = withDefaults(defineProps<Props>(), { layout: 'side' })
const isBottom = computed(() => props.layout === 'bottom')
const draft = defineModel<ImageStudioDraft>('draft', { required: true })
const { t } = useI18n()

const uid = Math.random().toString(36).slice(2, 10)

const isGptImage = computed(() => isGptImageModel(props.model))

const qualityOptions = computed<SelectOption[]>(() =>
  imageQualityOptionsForModel(props.model).map((quality) => ({
    value: quality,
    label: t(`imageStudio.specs.qualityOptions.${quality === '' ? 'auto' : quality}`)
  }))
)

const upscaleOptions = computed<SelectOption[]>(() =>
  IMAGE_UPSCALE_OPTIONS.map((option) => ({
    value: option,
    label:
      option === ''
        ? t('imageStudio.specs.upscaleOptions.none')
        : t(`imageStudio.specs.upscaleOptions.${option}`)
  }))
)

const outputFormatOptions = computed<SelectOption[]>(() => [
  { value: '', label: t('imageStudio.advanced.outputFormatDefault') },
  { value: 'png', label: 'PNG' },
  { value: 'jpeg', label: 'JPEG' },
  { value: 'webp', label: 'WebP' }
])

const STYLE_SWATCHES: Record<string, string> = {
  cinematic: 'linear-gradient(135deg,#1f2937,#b45309,#fde68a)',
  commerce: 'linear-gradient(135deg,#e5e7eb,#9ca3af,#374151)',
  sticker: 'linear-gradient(135deg,#f472b6,#facc15,#38bdf8)',
  toy: 'linear-gradient(135deg,#c084fc,#f9a8d4,#fef3c7)',
  icon: 'linear-gradient(135deg,#0ea5e9,#22d3ee,#a7f3d0)',
  poster: 'linear-gradient(135deg,#b45309,#dc2626,#1e3a8a)',
  anime: 'linear-gradient(135deg,#60a5fa,#f0abfc,#fef9c3)',
  wallpaper: 'linear-gradient(135deg,#0f172a,#334155,#e2e8f0)'
}

function swatchFor(id: string): string {
  return STYLE_SWATCHES[id] ?? '#9ca3af'
}

function chipClass(selected: boolean): string[] {
  return [
    'rounded-lg border px-3 py-2 text-sm transition-colors',
    'disabled:cursor-not-allowed disabled:opacity-50',
    selected
      ? 'border-primary-500 bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:text-primary-300'
      : 'border-gray-200 text-gray-700 hover:border-gray-300 dark:border-dark-600 dark:text-gray-200 dark:hover:border-dark-500'
  ]
}

function styleChipClass(selected: boolean): string[] {
  return [
    'flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors',
    'disabled:cursor-not-allowed disabled:opacity-50',
    selected
      ? 'border-primary-500 bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:text-primary-300'
      : 'border-gray-200 text-gray-700 hover:border-gray-300 dark:border-dark-600 dark:text-gray-200 dark:hover:border-dark-500'
  ]
}

function selectAspect(aspect: ImageAspectRatio): void {
  const next: ImageStudioDraft = { ...draft.value, aspectRatio: aspect }
  if (!isTierAvailableForAspect(aspect, next.tier)) {
    next.tier = 'auto'
  }
  draft.value = next
}

function selectCount(count: number): void {
  draft.value = { ...draft.value, count }
}

function onCountChange(event: Event): void {
  const value = Number((event.target as HTMLInputElement).value)
  draft.value = { ...draft.value, count: clampImageCount(value) }
}

function setTransparent(value: boolean): void {
  draft.value = { ...draft.value, backgroundTransparent: value }
}

function setOutputFormat(value: string | number | boolean | null): void {
  draft.value = { ...draft.value, outputFormat: (value as ImageOutputFormat) ?? '' }
}

function setQuality(value: string | number | boolean | null): void {
  const raw = (value as ImageQuality) ?? 'auto'
  draft.value = {
    ...draft.value,
    quality: normalizeImageQualityForModel(raw, draft.value.model)
  }
}

function setUpscale(value: string | number | boolean | null): void {
  draft.value = { ...draft.value, upscale: ((value as ImageUpscale) ?? '') }
}

function setStyle(value: string): void {
  draft.value = { ...draft.value, style: value }
}

function toggleStylePreset(prompt: string): void {
  setStyle(draft.value.style === prompt ? '' : prompt)
}
</script>
