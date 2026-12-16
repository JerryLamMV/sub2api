<template>
  <div :class="isBottom ? 'flex flex-wrap items-center gap-x-6 gap-y-4' : 'space-y-4'">
    <!-- gpt-image 家族：比例 × 清晰度（bottom 时这对拆成行内项）+ 高级区 -->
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
        <div>
          <p class="input-label mb-2 block">{{ t('imageStudio.specs.tier') }}</p>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="tier in IMAGE_BILLING_TIERS"
              :key="tier"
              type="button"
              :data-testid="`studio-tier-${tier}`"
              :class="chipClass(draft.tier === tier)"
              :disabled="disabled || isTierUnavailable(tier)"
              :title="isTierUnavailable(tier) ? t('imageStudio.specs.tierUnavailable') : undefined"
              :aria-pressed="draft.tier === tier"
              @click="selectTier(tier)"
            >
              {{ tierLabel(tier) }}
            </button>
          </div>
          <p v-if="draft.tier === 'auto'" class="input-hint mt-2">
            {{ t('imageStudio.specs.tierAutoHint') }}
          </p>
        </div>
      </div>
    </template>

    <!-- 非 gpt-image 模型：通用面板，只显示一句说明 -->
    <p v-else class="text-sm text-gray-600 dark:text-gray-300">
      {{ t('imageStudio.specs.genericHint') }}
    </p>

    <!-- 高级区：gpt-image 专属（bottom 时与其它规格行并排） -->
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
          class="flex items-center justify-between gap-3 border-0 p-0"
        >
          <span class="text-sm text-gray-600 dark:text-gray-300">
            {{ t('imageStudio.advanced.transparentBackground') }}
          </span>
          <Toggle
            :model-value="draft.backgroundTransparent"
            data-testid="studio-transparent-toggle"
            @update:model-value="setTransparent"
          />
        </fieldset>
        <fieldset :disabled="disabled" class="border-0 p-0">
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
import {
  GPT_IMAGE_SIZE_TABLE,
  IMAGE_ASPECT_RATIOS,
  IMAGE_BILLING_TIERS,
  IMAGE_COUNTS,
  clampImageCount
} from '@/utils/imageStudio/specs'
import type {
  ImageAspectRatio,
  ImageBillingTier,
  ImageOutputFormat,
  ImageStudioDraft
} from '@/utils/imageStudio/specs'

interface Props {
  model: string
  disabled?: boolean
  /** side = 纵向堆叠；bottom = 贴底面板时各规格行横排 */
  layout?: 'side' | 'bottom'
}

const props = withDefaults(defineProps<Props>(), { layout: 'side' })

const isBottom = computed(() => props.layout === 'bottom')

// 整对象替换更新：draft.value = { ...draft.value, xxx }，保证 update:draft 正常发出
const draft = defineModel<ImageStudioDraft>('draft', { required: true })
const { t } = useI18n()

const isGptImage = computed(() => isGptImageModel(props.model))

// 该比例没有的档置灰（「auto」永远可选：请求里不带 size）
const isTierUnavailable = (tier: ImageBillingTier): boolean =>
  tier !== 'auto' && GPT_IMAGE_SIZE_TABLE[draft.value.aspectRatio][tier] === null

const tierLabel = (tier: ImageBillingTier): string =>
  tier === 'auto' ? t('imageStudio.specs.tierAuto') : tier

const outputFormatOptions = computed<SelectOption[]>(() => [
  { value: '', label: t('imageStudio.advanced.outputFormatDefault') },
  { value: 'png', label: 'PNG' },
  { value: 'jpeg', label: 'JPEG' },
  { value: 'webp', label: 'WebP' }
])

function chipClass(selected: boolean): string[] {
  return [
    'rounded-lg border px-3 py-2 text-sm transition-colors',
    'disabled:cursor-not-allowed disabled:opacity-50',
    selected
      ? 'border-primary-500 bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:text-primary-300'
      : 'border-gray-200 text-gray-700 hover:border-gray-300 dark:border-dark-600 dark:text-gray-200 dark:hover:border-dark-500'
  ]
}

function selectAspect(aspect: ImageAspectRatio): void {
  const next: ImageStudioDraft = { ...draft.value, aspectRatio: aspect }
  // 新比例没有当前档位时回退到 auto，避免界面显示一个不会被发送的档位
  if (next.tier !== 'auto' && GPT_IMAGE_SIZE_TABLE[aspect][next.tier] === null) {
    next.tier = 'auto'
  }
  draft.value = next
}

function selectTier(tier: ImageBillingTier): void {
  if (isTierUnavailable(tier)) return
  draft.value = { ...draft.value, tier }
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
</script>
