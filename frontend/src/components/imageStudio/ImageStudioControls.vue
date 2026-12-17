<template>
  <div :class="isBottom ? 'flex flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-start lg:gap-6' : 'space-y-4'">
    <!-- 提示词 -->
    <div :class="isBottom ? 'min-w-[280px] flex-1' : ''">
      <TextArea
        :model-value="draft.prompt"
        :label="t('imageStudio.prompt.label')"
        :placeholder="t('imageStudio.prompt.placeholder')"
        required
        :rows="5"
        @update:model-value="setPrompt"
        @keydown="onPromptKeydown"
      />
      <div class="mt-1 flex items-center justify-between gap-2">
        <div v-if="templates.length > 0" class="min-w-0 flex-1">
          <Select
            :model-value="selectedTemplateId ?? ''"
            :options="templateOptions"
            :aria-label="t('imageStudio.templates.quickLabel')"
            data-testid="studio-quick-template"
            @update:model-value="onTemplateSelected"
          />
        </div>
        <button
          type="button"
          class="btn btn-ghost btn-sm ml-auto"
          data-testid="studio-prompt-clear"
          @click="clearPrompt"
        >
          {{ t('imageStudio.prompt.clear') }}
        </button>
      </div>

      <!-- 创作方式：文生图 / 图生图 -->
      <div class="mt-4">
        <p class="input-label mb-2 block">{{ t('imageStudio.mode.label') }}</p>
        <div class="flex gap-2">
          <button
            type="button"
            data-testid="studio-mode-generate"
            :class="modeButtonClass(draft.mode === 'generate')"
            :aria-pressed="draft.mode === 'generate'"
            :disabled="submitting"
            @click="setMode('generate')"
          >
            {{ t('imageStudio.mode.generate') }}
          </button>
          <button
            type="button"
            data-testid="studio-mode-edit"
            :class="modeButtonClass(draft.mode === 'edit')"
            :aria-pressed="draft.mode === 'edit'"
            :disabled="submitting"
            @click="setMode('edit')"
          >
            {{ t('imageStudio.mode.edit') }}
          </button>
        </div>
        <ImageStudioReferencePanel
          v-if="draft.mode === 'edit'"
          class="mt-3"
          :model-value="draft.inputImages"
          :disabled="submitting"
          @update:model-value="setInputImages"
          @pick-gallery="emit('pick-gallery')"
        />
        <p v-else class="input-hint mt-1.5">
          {{ t('imageStudio.references.hint') }}
        </p>
      </div>
    </div>

    <!-- Key + 模型 + 清晰度档位 -->
    <div :class="isBottom ? 'space-y-4 lg:w-72' : 'space-y-4'">
      <div>
        <label class="input-label mb-1.5 block" for="studio-key-select">
          {{ t('imageStudio.key.label') }}
        </label>
        <Select
          id="studio-key-select"
          v-model="selectedKeyId"
          :options="keyOptions"
          :aria-label="t('imageStudio.key.label')"
        />
      </div>

      <div>
        <label class="input-label mb-1.5 block" for="studio-model-select">
          {{ t('imageStudio.model.label') }}
        </label>
        <div class="flex items-center gap-3">
          <div class="min-w-0 flex-1">
            <Select
              id="studio-model-select"
              :model-value="draft.model || null"
              :options="modelOptions"
              :loading="loadingModels"
              :aria-label="t('imageStudio.model.label')"
              @update:model-value="setModel"
            />
          </div>
          <label class="flex flex-shrink-0 cursor-pointer items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
            <Toggle v-model="showAll" data-testid="studio-show-all-toggle" />
            {{ t('imageStudio.model.showAll') }}
          </label>
        </div>
        <p v-if="showModelEmptyHint" class="input-hint mt-1.5">
          {{ t('imageStudio.model.empty') }}
        </p>
      </div>

      <!-- 多档清晰度模型：基础模型 + 1K/2K/4K 档位 -->
      <div v-if="isGptImage">
        <div class="mb-2 flex items-center justify-between gap-2">
          <p class="input-label">{{ t('imageStudio.model.tier') }}</p>
          <span v-if="draft.tier !== 'auto'" class="text-xs font-medium uppercase text-primary-600 dark:text-primary-300">
            {{ draft.tier }}
          </span>
        </div>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="tier in IMAGE_BILLING_TIERS"
            :key="tier"
            type="button"
            :data-testid="`studio-tier-${tier}`"
            :class="tierButtonClass(draft.tier === tier)"
            :disabled="submitting || isTierUnavailable(tier)"
            :title="isTierUnavailable(tier) ? t('imageStudio.specs.tierUnavailable') : tierTitle(tier)"
            :aria-pressed="draft.tier === tier"
            @click="selectTier(tier)"
          >
            {{ tier === 'auto' ? t('imageStudio.specs.tierAuto') : tier }}
          </button>
        </div>
        <p class="input-hint mt-1.5">
          {{ draft.tier === 'auto' ? t('imageStudio.specs.tierAutoHint') : tierTitle(draft.tier) }}
        </p>
      </div>
    </div>

    <!-- 规格面板 -->
    <div :class="isBottom ? 'lg:min-w-[360px] lg:flex-1' : ''">
      <ImageStudioSpecs v-model:draft="draft" :model="draft.model" :disabled="submitting" :layout="layout" />
    </div>

    <!-- 生成 -->
    <div :class="isBottom ? 'space-y-2 lg:w-56 lg:shrink-0' : 'space-y-2'">
      <button
        type="button"
        class="btn btn-primary w-full"
        data-testid="studio-generate"
        :disabled="submitting"
        @click="emit('generate')"
      >
        <Icon v-if="submitting" name="refresh" size="sm" class="mr-1 animate-spin" />
        {{ submitting ? t('imageStudio.actions.submitting') : t('imageStudio.actions.generate', { count: draft.count }) }}
      </button>
      <p class="input-hint">
        {{ t('imageStudio.queue.waitHint') }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import Icon from '@/components/icons/Icon.vue'
import ImageStudioReferencePanel from '@/components/imageStudio/ImageStudioReferencePanel.vue'
import ImageStudioSpecs from '@/components/imageStudio/ImageStudioSpecs.vue'
import Select from '@/components/common/Select.vue'
import TextArea from '@/components/common/TextArea.vue'
import Toggle from '@/components/common/Toggle.vue'
import type { SelectOption } from '@/components/common/Select.vue'
import type { StudioTemplate } from '@/api/imageStudioServer'
import type { ApiKey } from '@/types'
import { filterImageModels } from '@/utils/imageStudio/models'
import { isGptImageModel } from '@/utils/imageStudio/request'
import { getImageStudioKeyBlockReason } from '@/utils/imageStudio/keys'
import type { ImageStudioKeyBlockReason } from '@/utils/imageStudio/keys'
import {
  IMAGE_BILLING_TIERS,
  isTierAvailableForAspect,
  normalizeImageQualityForModel
} from '@/utils/imageStudio/specs'
import type { ImageBillingTier, ImageStudioDraft } from '@/utils/imageStudio/specs'

interface Props {
  keys: ApiKey[]
  models: string[]
  loadingModels: boolean
  submitting: boolean
  templates?: StudioTemplate[]
  selectedTemplateId?: number | null
  /** side = 面板内纵向堆叠；bottom = 面板贴底时排成一行 */
  layout?: 'side' | 'bottom'
}

const props = withDefaults(defineProps<Props>(), {
  layout: 'side',
  templates: () => [],
  selectedTemplateId: null
})

const isBottom = computed(() => props.layout === 'bottom')

const emit = defineEmits<{
  (e: 'generate'): void
  (e: 'apply-template', templateId: number): void
  (e: 'pick-gallery'): void
}>()

const draft = defineModel<ImageStudioDraft>('draft', { required: true })
const selectedKeyId = defineModel<number | null>('selectedKeyId', { required: true })
const showAll = defineModel<boolean>('showAll', { required: true })

const { t } = useI18n()
const isGptImage = computed(() => isGptImageModel(draft.value.model))

const KEY_BLOCK_REASON_KEYS: Record<ImageStudioKeyBlockReason, string> = {
  group_missing: 'imageStudio.key.unusable.groupMissing',
  image_disabled: 'imageStudio.key.unusable.imageDisabled',
  platform_unsupported: 'imageStudio.key.unusable.platformUnsupported'
}

const keyOptions = computed<SelectOption[]>(() =>
  props.keys.map((key) => {
    const reason = getImageStudioKeyBlockReason(key)
    const groupLabel = key.group?.name || key.group_id
    const baseLabel = groupLabel ? `${key.name} · ${groupLabel}` : key.name
    if (reason === null) {
      return { value: key.id, label: baseLabel, disabled: false }
    }
    return {
      value: key.id,
      label: `${baseLabel} — ${t(KEY_BLOCK_REASON_KEYS[reason])}`,
      disabled: true
    }
  })
)

const templateOptions = computed<SelectOption[]>(() => [
  { value: '', label: t('imageStudio.templates.noneSelected') },
  ...props.templates.map((template) => ({
    value: template.id,
    label: template.favorite ? `★ ${template.name}` : template.name
  }))
])

const modelOptions = computed<SelectOption[]>(() => {
  const options = filterImageModels(props.models, showAll.value).map((id) => ({ value: id, label: id }))
  const current = draft.value.model
  if (current && !options.some((option) => option.value === current)) {
    options.unshift({ value: current, label: current })
  }
  return options
})

const showModelEmptyHint = computed(
  () => props.models.length > 0 && modelOptions.value.length === 0
)

function isTierUnavailable(tier: ImageBillingTier): boolean {
  if (tier === 'auto') return false
  return !isTierAvailableForAspect(draft.value.aspectRatio, tier)
}

function tierTitle(tier: ImageBillingTier): string {
  if (tier === '1K') return t('imageStudio.model.tierHints.tier1K')
  if (tier === '2K') return t('imageStudio.model.tierHints.tier2K')
  if (tier === '4K') return t('imageStudio.model.tierHints.tier4K')
  return t('imageStudio.specs.tierAutoHint')
}

function modeButtonClass(selected: boolean): string[] {
  return [
    'flex-1 rounded-lg border px-3 py-2 text-sm transition-colors',
    'disabled:cursor-not-allowed disabled:opacity-50',
    selected
      ? 'border-primary-500 bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:text-primary-300'
      : 'border-gray-200 text-gray-700 hover:border-gray-300 dark:border-dark-600 dark:text-gray-200 dark:hover:border-dark-500'
  ]
}

function tierButtonClass(selected: boolean): string[] {
  return [
    'rounded-lg border px-3 py-1.5 text-sm transition-colors',
    'disabled:cursor-not-allowed disabled:opacity-50',
    selected
      ? 'border-primary-500 bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:text-primary-300'
      : 'border-gray-200 text-gray-700 hover:border-gray-300 dark:border-dark-600 dark:text-gray-200 dark:hover:border-dark-500'
  ]
}

function setPrompt(value: string): void {
  draft.value = { ...draft.value, prompt: value }
}

function clearPrompt(): void {
  draft.value = { ...draft.value, prompt: '' }
}

function setMode(mode: ImageStudioDraft['mode']): void {
  draft.value = { ...draft.value, mode }
}

function setInputImages(inputImages: string[]): void {
  draft.value = { ...draft.value, inputImages }
}

function setModel(value: string | number | boolean | null): void {
  const model = typeof value === 'string' ? value : ''
  draft.value = {
    ...draft.value,
    model,
    quality: normalizeImageQualityForModel(draft.value.quality, model)
  }
}

function selectTier(tier: ImageBillingTier): void {
  if (isTierUnavailable(tier)) return
  draft.value = { ...draft.value, tier }
}

function onTemplateSelected(value: string | number | boolean | null): void {
  const id = typeof value === 'number' ? value : Number(value)
  emit('apply-template', Number.isFinite(id) ? id : 0)
}

function onPromptKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter') return
  if (!(event.ctrlKey || event.metaKey)) return
  if (props.submitting) return
  emit('generate')
}
</script>
