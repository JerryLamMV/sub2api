<script setup lang="ts">
/**
 * 生图工作台编排器：底部悬浮玻璃面板（bottom）与左侧工作台（side）。
 * 交互与文案尽量对齐目标站点 /studio/image。
 */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import StudioIcon from './StudioIcon.vue'
import StudioModelPicker from './StudioModelPicker.vue'
import { useAppStore } from '@/stores'
import { filterImageModels } from '@/utils/imageStudio/models'
import { getImageStudioKeyBlockReason } from '@/utils/imageStudio/keys'
import {
  GPT_IMAGE_SIZE_TABLE,
  clampImageCount,
  normalizeImageQualityForModel
} from '@/utils/imageStudio/specs'
import { isGptImageModel } from '@/utils/imageStudio/request'
import type { ImageAspectRatio, ImageBillingTier, ImageQuality, ImageStudioDraft } from '@/utils/imageStudio/specs'
import {
  MAX_STUDIO_REFERENCE_IMAGES,
  blobToStudioDataURL,
  validateStudioReferenceBatch
} from '@/utils/imageStudio/references'
import type { ApiKey } from '@/types'

const props = withDefaults(
  defineProps<{
    layout: 'side' | 'bottom'
    keys: ApiKey[]
    models: string[]
    loadingModels?: boolean
    submitting?: boolean
    pendingCount?: number
  }>(),
  { loadingModels: false, submitting: false, pendingCount: 0 }
)

const emit = defineEmits<{
  (e: 'generate'): void
  (e: 'update:layout', value: 'side' | 'bottom'): void
  (e: 'open-prompt-editor'): void
  (e: 'open-prompt-library'): void
  (e: 'open-assets'): void
  (e: 'pick-gallery'): void
  (e: 'ai-polish'): void
}>()

const draft = defineModel<ImageStudioDraft>('draft', { required: true })
const selectedKeyId = defineModel<number | null>('selectedKeyId', { default: null })
const showAllModels = defineModel<boolean>('showAll', { default: false })

const { t } = useI18n()
const appStore = useAppStore()

const fileInput = ref<HTMLInputElement | null>(null)
const dragOver = ref(false)
const align16 = ref(true)
const promptExpanded = ref(false)
const apiMode = ref<'images' | 'responses' | 'chat'>('images')

const keyOptions = computed(() =>
  props.keys.map((key) => {
    const reason = getImageStudioKeyBlockReason(key)
    const groupName = key.group?.name ?? key.group_id ?? ''
    let suffix = ''
    if (reason === 'image_disabled') suffix = `（${t('imageStudio.key.unusable.imageDisabled')}）`
    else if (reason === 'platform_unsupported') suffix = `（${t('imageStudio.key.unusable.platformUnsupported')}）`
    else if (reason === 'group_missing') suffix = `（${t('imageStudio.key.unusable.groupMissing')}）`
    else if (key.status !== 'active') suffix = `（${t('imageStudio.key.unusable.inactive')}）`
    return {
      value: key.id,
      label: `${key.name} · ${groupName}${suffix}`,
      disabled: reason !== null || key.status !== 'active'
    }
  })
)

const usableKeyCount = computed(() => keyOptions.value.filter((item) => !item.disabled).length)

const isGptImage = computed(() => isGptImageModel(draft.value.model || ''))
const canGenerate = computed(() => Boolean(draft.value.prompt.trim() && draft.value.model.trim()))

const filteredModels = computed(() => filterImageModels(props.models, showAllModels.value))
const pickerModels = computed(() => {
  const list = filteredModels.value
  if (draft.value.model && !list.includes(draft.value.model)) return [draft.value.model, ...list]
  return list
})

// ---- 尺寸：使用后端允许的 1:1 / 16:9 / 9:16 × 1K/2K/4K 表 ----
interface SizeChoice {
  value: string
  label: string
  aspect: ImageAspectRatio | ''
  tier: ImageBillingTier
}

const SIZE_ASPECTS: ImageAspectRatio[] = ['1:1', '16:9', '9:16']

function sizeLabel(aspect: string, tier: string): string {
  return tier === 'auto' ? aspect : `${aspect}(${tier.toLowerCase()})`
}

const sizeValue = computed(() => {
  if (draft.value.tier === 'auto') return `auto`
  return `${draft.value.aspectRatio}|${draft.value.tier}`
})

const sizeChoices = computed<SizeChoice[]>(() => {
  const list: SizeChoice[] = [{ value: 'auto', label: 'auto', aspect: '', tier: 'auto' }]
  for (const aspect of SIZE_ASPECTS) {
    list.push({ value: `${aspect}|auto`, label: aspect, aspect, tier: 'auto' })
    for (const tier of ['1K', '2K', '4K'] as const) {
      const size = GPT_IMAGE_SIZE_TABLE[aspect][tier]
      if (!size) continue
      list.push({ value: `${aspect}|${tier}`, label: sizeLabel(aspect, tier), aspect, tier })
    }
  }
  return list
})

// 侧边面板使用更接近目标站点的宽高比网格（不重复展示 auto 单项）
const aspectChoices = computed(() => sizeChoices.value.filter((choice) => choice.value !== 'auto'))

function applySizeValue(value: string): void {
  if (value === 'auto') {
    draft.value = { ...draft.value, tier: 'auto' }
    return
  }
  const [aspect, tier] = value.split('|') as [ImageAspectRatio, ImageBillingTier]
  if (!aspect) return
  draft.value = { ...draft.value, aspectRatio: aspect, tier: tier || 'auto' }
}

const resolvedSize = computed(() => {
  if (draft.value.tier === 'auto') return ''
  return GPT_IMAGE_SIZE_TABLE[draft.value.aspectRatio]?.[draft.value.tier] ?? ''
})

const sizeWidth = computed(() => (resolvedSize.value ? resolvedSize.value.split('x')[0] : ''))
const sizeHeight = computed(() => (resolvedSize.value ? resolvedSize.value.split('x')[1] : ''))

function swapAspect(): void {
  if (draft.value.aspectRatio === '16:9') draft.value = { ...draft.value, aspectRatio: '9:16' }
  else if (draft.value.aspectRatio === '9:16') draft.value = { ...draft.value, aspectRatio: '16:9' }
}

// ---- 质量 ----
const qualityChoices = computed(() => {
  const base: { value: ImageQuality; label: string; tier?: ImageBillingTier }[] = [
    { value: 'auto', label: t('imageStudio.specs.qualityOptions.auto') },
    { value: 'high', label: `${t('imageStudio.specs.qualityOptions.high')} · 4K`, tier: '4K' },
    { value: 'medium', label: `${t('imageStudio.specs.qualityOptions.medium')} · 2K`, tier: '2K' },
    { value: 'low', label: `${t('imageStudio.specs.qualityOptions.low')} · 1K`, tier: '1K' }
  ]
  const current = draft.value.quality
  if ((current === 'xhigh' || current === 'max') && !base.some((item) => item.value === current)) {
    base.push({ value: current, label: t(`imageStudio.specs.qualityOptions.${current}`) })
  }
  return base
})

const qualitySelectValue = computed(() => {
  const values = ['auto', 'low', 'medium', 'high', 'xhigh', 'max']
  return values.includes(draft.value.quality) ? draft.value.quality : 'auto'
})

function setQuality(value: ImageQuality, tier?: ImageBillingTier): void {
  const next = normalizeImageQualityForModel(value, draft.value.model)
  draft.value = tier
    ? { ...draft.value, quality: next, tier }
    : { ...draft.value, quality: next }
}

function onQualitySelect(value: string): void {
  const next = normalizeImageQualityForModel(value as ImageQuality, draft.value.model)
  draft.value = { ...draft.value, quality: next }
}

function isQualityActive(value: ImageQuality, tier?: ImageBillingTier): boolean {
  if (value === 'auto') return draft.value.quality === 'auto' && (tier === undefined || draft.value.tier === 'auto')
  return draft.value.quality === value && (!tier || draft.value.tier === tier)
}

// ---- 数量 ----
function setCount(value: number): void {
  draft.value = { ...draft.value, count: clampImageCount(value) }
}

function onCountInput(event: Event): void {
  const value = Number((event.target as HTMLInputElement).value)
  setCount(value)
}

// ---- 模型 ----
function setModel(model: string): void {
  draft.value = {
    ...draft.value,
    model,
    quality: normalizeImageQualityForModel(draft.value.quality, model)
  }
}

function setPrompt(value: string): void {
  draft.value = { ...draft.value, prompt: value }
}

function clearPrompt(): void {
  draft.value = { ...draft.value, prompt: '' }
}

async function pastePrompt(): Promise<void> {
  try {
    const text = (await navigator.clipboard.readText()).trim()
    if (!text) {
      appStore.showWarning(t('imageStudio.composer.clipboardEmpty'))
      return
    }
    draft.value = { ...draft.value, prompt: text }
    appStore.showSuccess(t('imageStudio.composer.promptPasted'))
  } catch {
    appStore.showError(t('imageStudio.composer.clipboardFailed'))
  }
}

// ---- 参考图 ----
function setReferences(images: string[]): void {
  draft.value = {
    ...draft.value,
    inputImages: images,
    mode: images.length > 0 ? 'edit' : 'generate'
  }
}

async function addReferenceFiles(files: File[]): Promise<void> {
  if (files.length === 0) return
  const images = files.filter((file) => file.type.startsWith('image/'))
  if (images.length === 0) return
  const validation = validateStudioReferenceBatch(
    draft.value.inputImages,
    images.map((file) => ({ size: file.size, type: file.type }))
  )
  if (validation) {
    const msg =
      validation.reason === 'count'
        ? t('imageStudio.references.errors.count', { max: MAX_STUDIO_REFERENCE_IMAGES })
        : validation.reason === 'type'
          ? t('imageStudio.references.errors.type')
          : t('imageStudio.references.errors.size')
    appStore.showError(msg)
    return
  }
  try {
    const dataUrls: string[] = []
    for (const file of images) dataUrls.push(await blobToStudioDataURL(file))
    setReferences([...draft.value.inputImages, ...dataUrls])
    appStore.showSuccess(t('imageStudio.composer.referencesAdded', { count: dataUrls.length }))
  } catch {
    appStore.showError(t('imageStudio.references.errors.invalid'))
  }
}

async function addReferencesFromClipboard(): Promise<void> {
  try {
    const clipboard = navigator.clipboard as Clipboard & {
      read?: () => Promise<Array<{ types: string[]; getType: (type: string) => Promise<Blob> }>>
    }
    if (typeof clipboard.read !== 'function') {
      appStore.showWarning(t('imageStudio.composer.clipboardNoImage'))
      return
    }
    const items = await clipboard.read()
    const files: File[] = []
    for (const item of items) {
      for (const type of item.types.filter((candidate) => candidate.startsWith('image/'))) {
        const blob = await item.getType(type)
        files.push(new File([blob], 'clipboard-image.png', { type }))
      }
    }
    if (files.length === 0) {
      appStore.showWarning(t('imageStudio.composer.clipboardNoImage'))
      return
    }
    await addReferenceFiles(files)
  } catch {
    appStore.showError(t('imageStudio.references.errors.invalid'))
  }
}

function openFilePicker(): void {
  fileInput.value?.click()
}

function onFileInputChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const files = input.files ? Array.from(input.files) : []
  void addReferenceFiles(files)
  input.value = ''
}

function onDrop(event: DragEvent): void {
  dragOver.value = false
  const files = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : []
  void addReferenceFiles(files)
}

function removeReference(index: number): void {
  setReferences(draft.value.inputImages.filter((_, i) => i !== index))
}

function setApiMode(mode: 'images' | 'responses' | 'chat'): void {
  if (mode !== 'images') {
    appStore.showInfo(t('imageStudio.composer.interfaceModeUnavailable'))
    return
  }
  apiMode.value = mode
}

function triggerGenerate(): void {
  if (props.submitting) return
  if (!canGenerate.value) {
    if (!draft.value.prompt.trim()) appStore.showError(t('imageStudio.errors.promptRequired'))
    else if (!draft.value.model.trim()) appStore.showError(t('imageStudio.errors.modelRequired'))
    return
  }
  emit('generate')
}

function generateLabel(): string {
  if (props.submitting) return t('imageStudio.actions.submitting')
  return t('imageStudio.actions.generate')
}

function sideGenerateLabel(): string {
  if (props.submitting) return t('imageStudio.actions.submitting')
  if (props.pendingCount > 0) return t('imageStudio.actions.continueSubmit', { count: props.pendingCount })
  return t('imageStudio.actions.generateSide')
}

function keySelectVisible(): boolean {
  return keyOptions.value.length > 0
}
</script>

<template>
  <div v-if="layout === 'bottom'" class="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center px-5 sm:bottom-7 sm:px-10 lg:px-16">
    <div
      class="st-glass pointer-events-auto w-full max-w-5xl rounded-[24px] p-4 ring-1"
      data-testid="studio-composer"
    >
      <div class="flex flex-col gap-3">
        <div class="flex items-center justify-between gap-2">
          <span class="text-sm font-medium">{{ t('imageStudio.prompt.label') }}</span>
          <button
            type="button"
            class="st-btn st-btn-sm shrink-0"
            :aria-label="t('imageStudio.promptDialog.expandAria')"
            @click="emit('open-prompt-editor')"
          >
            <StudioIcon name="maximize-2" :size="14" />
            {{ t('imageStudio.promptDialog.expand') }}
          </button>
        </div>
        <div class="grid gap-2 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
          <textarea
            :value="draft.prompt"
            class="st-textarea min-h-[54px] rounded-2xl"
            rows="2"
            :placeholder="t('imageStudio.prompt.workbenchPlaceholder')"
            data-testid="studio-prompt-input"
            @input="setPrompt(($event.target as HTMLTextAreaElement).value)"
            @keydown.enter.exact.prevent="canGenerate && emit('generate')"
          ></textarea>
          <div class="flex shrink-0 flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              class="st-btn st-btn-icon"
              :aria-label="t('imageStudio.prompt.clear')"
              :title="t('imageStudio.prompt.clear')"
              data-testid="studio-prompt-clear"
              @click="clearPrompt"
            >
              <StudioIcon name="trash-2" :size="16" />
            </button>
            <button
              type="button"
              class="st-btn st-btn-icon"
              :aria-label="t('imageStudio.composer.aiPolish')"
              :title="t('imageStudio.composer.aiPolish')"
              data-testid="studio-ai-polish"
              @click="emit('ai-polish')"
            >
              <StudioIcon name="sparkles" :size="16" />
            </button>
            <button
              type="button"
              class="st-btn st-btn-icon"
              :aria-label="t('imageStudio.composer.promptLibrary')"
              :title="t('imageStudio.composer.promptLibrary')"
              data-testid="studio-open-prompt-library"
              @click="emit('open-prompt-library')"
            >
              <StudioIcon name="book-open" :size="16" />
            </button>
            <button
              type="button"
              class="st-btn st-btn-icon"
              :aria-label="t('imageStudio.composer.myAssets')"
              :title="t('imageStudio.composer.myAssets')"
              data-testid="studio-open-assets"
              @click="emit('open-assets')"
            >
              <StudioIcon name="folder-plus" :size="16" />
            </button>
            <button
              type="button"
              class="st-btn st-btn-icon lg:hidden"
              :aria-label="t('imageStudio.composer.params')"
              :title="t('imageStudio.composer.params')"
              data-testid="studio-params-toggle"
              @click="promptExpanded = !promptExpanded"
            >
              <StudioIcon name="settings" :size="16" />
            </button>
            <button
              type="button"
              class="st-btn st-btn-icon"
              :aria-label="t('imageStudio.layout.switchToSide')"
              :title="t('imageStudio.layout.switchToSide')"
              data-testid="studio-switch-side"
              @click="emit('update:layout', 'side')"
            >
              <StudioIcon name="panel-left" :size="16" />
            </button>
            <button
              v-if="layout === 'bottom'"
              type="button"
              class="st-btn st-btn-primary st-btn-lg font-medium lg:hidden"
              :disabled="!canGenerate || submitting"
              @click="triggerGenerate"
            >
              <StudioIcon name="sparkles" :size="16" />
              {{ generateLabel() }}
            </button>
          </div>
        </div>

        <div
          class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-[1.3fr_1.1fr_0.9fr_0.9fr_0.85fr_0.8fr_auto_auto]"
          :class="promptExpanded ? 'grid' : 'hidden lg:grid'"
        >
          <label class="grid gap-1 text-xs text-stone-500 dark:text-stone-400">
            {{ t('imageStudio.model.label') }}
            <StudioModelPicker
              :model-value="draft.model"
              :models="pickerModels"
              :loading="loadingModels"
              :show-all-models="showAllModels"
              compact
              @update:model-value="setModel"
              @update:show-all-models="showAllModels = $event"
            >
              <template #footer>
                <div v-if="keySelectVisible()" class="space-y-1">
                  <div class="text-[11px] text-stone-500 dark:text-stone-400">
                    {{ t('imageStudio.key.label') }}
                  </div>
                  <select
                    id="studio-key-select"
                    class="h-8 w-full rounded-md border border-stone-200 bg-white px-2 text-xs text-stone-800 outline-none dark:border-stone-800 dark:bg-stone-950 dark:text-stone-200"
                    :value="selectedKeyId ?? ''"
                    :aria-label="t('imageStudio.key.label')"
                    @change="selectedKeyId = Number(($event.target as HTMLSelectElement).value) || null"
                  >
                    <option
                      v-for="opt in keyOptions"
                      :key="opt.value"
                      :value="opt.value"
                      :disabled="opt.disabled"
                    >
                      {{ opt.label }}
                    </option>
                  </select>
                </div>
              </template>
            </StudioModelPicker>
          </label>

          <label class="grid gap-1 text-xs text-stone-500 dark:text-stone-400">
            {{ t('imageStudio.composer.interfaceMode') }}
            <div class="flex h-11 items-center rounded-xl border border-stone-200 bg-[var(--st-bg)] px-2.5 dark:border-stone-800">
              <div class="st-segment w-full" role="radiogroup" :aria-label="t('imageStudio.composer.interfaceMode')">
                <button
                  v-for="mode in ['images', 'responses', 'chat']"
                  :key="mode"
                  type="button"
                  class="st-segment-item"
                  :class="{ 'is-active': apiMode === mode }"
                  :disabled="mode !== 'images'"
                  :title="mode !== 'images' ? t('imageStudio.composer.interfaceModeUnavailable') : mode"
                  @click="setApiMode(mode as 'images' | 'responses' | 'chat')"
                >
                  {{ mode }}
                </button>
              </div>
            </div>
          </label>

          <label class="grid gap-1 text-xs text-stone-500 dark:text-stone-400">
            {{ t('imageStudio.specs.size') }}
            <select
              class="st-select"
              :value="sizeValue"
              :aria-label="t('imageStudio.specs.size')"
              data-testid="studio-size-select"
              @change="applySizeValue(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="choice in sizeChoices" :key="choice.value" :value="choice.value">
                {{ choice.label }}
              </option>
            </select>
          </label>

          <label class="grid gap-1 text-xs text-stone-500 dark:text-stone-400">
            {{ t('imageStudio.specs.quality') }}
            <select
              class="st-select"
              :value="qualitySelectValue"
              :aria-label="t('imageStudio.specs.quality')"
              data-testid="studio-quality-select"
              @change="onQualitySelect(($event.target as HTMLSelectElement).value)"
            >
              <option value="auto">{{ t('imageStudio.specs.qualityOptions.auto') }}</option>
              <option value="high">{{ t('imageStudio.specs.qualityOptions.high') }}</option>
              <option value="medium">{{ t('imageStudio.specs.qualityOptions.medium') }}</option>
              <option value="low">{{ t('imageStudio.specs.qualityOptions.low') }}</option>
              <option v-if="isGptImage && (draft.quality === 'xhigh' || draft.quality === 'max')" :value="draft.quality">
                {{ t(`imageStudio.specs.qualityOptions.${draft.quality}`) }}
              </option>
            </select>
          </label>

          <label class="grid gap-1 text-xs text-stone-500 dark:text-stone-400">
            {{ t('imageStudio.composer.count') }}
            <input
              class="st-input"
              type="number"
              min="1"
              max="10"
              :value="draft.count"
              :aria-label="t('imageStudio.composer.count')"
              data-testid="studio-count-input"
              @change="onCountInput"
            />
          </label>

          <div class="flex h-11 items-center gap-1 rounded-xl border border-stone-200 bg-[var(--st-bg)] px-2 dark:border-stone-800">
            <button
              v-if="draft.inputImages.length > 0"
              type="button"
              class="flex items-center gap-1"
              :title="t('imageStudio.references.label')"
              @click="emit('pick-gallery')"
            >
              <img :src="draft.inputImages[0]" alt="" class="size-7 rounded object-cover" />
              <span class="min-w-7 text-xs text-stone-500">{{ draft.inputImages.length }}</span>
            </button>
            <button
              type="button"
              class="st-btn st-btn-text st-btn-icon"
              :aria-label="t('imageStudio.composer.uploadReference')"
              :title="t('imageStudio.composer.uploadReference')"
              data-testid="studio-upload-reference"
              @click="openFilePicker"
            >
              <StudioIcon name="upload" :size="14" />
            </button>
          </div>

          <button
            type="button"
            class="st-btn st-btn-primary st-btn-lg hidden min-w-28 lg:inline-flex"
            :disabled="!canGenerate || submitting"
            data-testid="studio-generate"
            @click="triggerGenerate"
          >
            <StudioIcon name="sparkles" :size="16" />
            {{ pendingCount > 0 ? t('imageStudio.actions.generatingCount', { count: pendingCount }) : generateLabel() }}
          </button>
        </div>

        <!-- 参考图条 -->
        <div
          v-if="draft.inputImages.length > 0"
          class="mt-1 flex min-h-14 w-full min-w-0 gap-2 overflow-x-auto rounded-lg border border-dashed border-stone-300 p-2 dark:border-stone-700"
        >
          <div
            v-for="(src, index) in draft.inputImages"
            :key="`${index}-${src.slice(0, 24)}`"
            class="group relative size-12 shrink-0 overflow-hidden rounded-md border border-stone-200 dark:border-stone-800"
          >
            <img :src="src" alt="" class="size-full object-cover" />
            <button
              type="button"
              class="absolute right-1 top-1 z-10 hidden size-5 items-center justify-center rounded bg-black/60 text-white group-hover:flex"
              :aria-label="t('imageStudio.references.remove')"
              @click="removeReference(index)"
            >
              <StudioIcon name="x" :size="11" />
            </button>
          </div>
        </div>
      </div>
      <input
        ref="fileInput"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        class="hidden"
        @change="onFileInputChange"
      />
    </div>
  </div>

  <!-- 侧边工作台 -->
  <div
    v-else
    class="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-stone-200 bg-[var(--st-card)] shadow-sm dark:border-stone-800"
    data-testid="studio-side-panel"
  >
    <div class="shrink-0 p-4 pb-3">
      <div class="flex items-center justify-between gap-3">
        <h1 class="truncate text-xl font-semibold text-stone-900 dark:text-stone-100">
          {{ t('imageStudio.title') }}
        </h1>
        <div class="flex shrink-0 rounded-lg border border-stone-200 bg-stone-50 p-1 dark:border-stone-800 dark:bg-stone-900">
          <button
            type="button"
            class="st-btn st-btn-sm"
            :class="'st-btn-primary'"
            :aria-pressed="true"
            data-testid="studio-layout-side"
            @click="emit('update:layout', 'side')"
          >
            <StudioIcon name="panel-left" :size="13" />
            {{ t('imageStudio.layout.side') }}
          </button>
          <button
            type="button"
            class="st-btn st-btn-sm st-btn-text"
            :aria-pressed="false"
            data-testid="studio-layout-bottom"
            @click="emit('update:layout', 'bottom')"
          >
            <StudioIcon name="panel-bottom" :size="13" />
            {{ t('imageStudio.layout.bottom') }}
          </button>
        </div>
      </div>
    </div>

    <div class="st-scroll min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-3">
      <!-- 提示词 -->
      <section class="overflow-hidden rounded-lg border border-stone-200 bg-[var(--st-bg)] dark:border-stone-800">
        <div class="flex items-center justify-between gap-2 px-3 py-2">
          <span class="text-sm font-medium">{{ t('imageStudio.prompt.label') }}</span>
          <button
            type="button"
            class="st-btn st-btn-sm"
            :aria-label="t('imageStudio.promptDialog.expandAria')"
            @click="emit('open-prompt-editor')"
          >
            <StudioIcon name="maximize-2" :size="13" />
            {{ t('imageStudio.promptDialog.expand') }}
          </button>
        </div>
        <div class="space-y-2 border-t border-stone-200 p-3 dark:border-stone-800">
          <div class="flex flex-wrap gap-1.5">
            <button type="button" class="st-btn st-btn-sm" @click="pastePrompt">
              <StudioIcon name="clipboard-paste" :size="13" />
              {{ t('imageStudio.composer.readClipboard') }}
            </button>
            <button type="button" class="st-btn st-btn-sm" @click="clearPrompt">
              <StudioIcon name="trash-2" :size="13" />
              {{ t('imageStudio.prompt.clear') }}
            </button>
            <button type="button" class="st-btn st-btn-sm" @click="emit('ai-polish')">
              <StudioIcon name="sparkles" :size="13" />
              {{ t('imageStudio.composer.aiPolish') }}
            </button>
            <button type="button" class="st-btn st-btn-sm" @click="emit('open-prompt-library')">
              <StudioIcon name="book-open" :size="13" />
              {{ t('imageStudio.composer.promptLibrary') }}
            </button>
            <button type="button" class="st-btn st-btn-sm" @click="emit('open-assets')">
              <StudioIcon name="folder-plus" :size="13" />
              {{ t('imageStudio.composer.myAssets') }}
            </button>
          </div>
          <textarea
            :value="draft.prompt"
            class="st-textarea h-40 w-full"
            :placeholder="t('imageStudio.prompt.sidePlaceholder')"
            data-testid="studio-prompt-input-side"
            @input="setPrompt(($event.target as HTMLTextAreaElement).value)"
            @keydown.enter.exact.prevent="canGenerate && emit('generate')"
          ></textarea>
        </div>
      </section>

      <!-- 参考图 -->
      <section class="overflow-hidden rounded-lg border border-stone-200 bg-[var(--st-bg)] dark:border-stone-800">
        <div class="flex items-center gap-2 px-3 py-2">
          <span class="text-sm font-medium">{{ t('imageStudio.references.label') }}</span>
          <span class="st-tag">{{ draft.inputImages.length }}</span>
        </div>
        <div class="space-y-2 border-t border-stone-200 p-3 dark:border-stone-800">
          <div class="flex flex-wrap gap-1.5">
            <button type="button" class="st-btn st-btn-sm" @click="addReferencesFromClipboard">
              <StudioIcon name="clipboard-paste" :size="13" />
              {{ t('imageStudio.composer.clipboard') }}
            </button>
            <button type="button" class="st-btn st-btn-sm" @click="openFilePicker">
              <StudioIcon name="upload" :size="13" />
              {{ t('imageStudio.references.add') }}
            </button>
            <button type="button" class="st-btn st-btn-sm" @click="emit('pick-gallery')">
              <StudioIcon name="images" :size="13" />
              {{ t('imageStudio.composer.fromAssets') }}
            </button>
            <button type="button" class="st-btn st-btn-sm" @click="emit('open-prompt-library')">
              <StudioIcon name="book-open" :size="13" />
              {{ t('imageStudio.composer.fromPromptLibrary') }}
            </button>
          </div>
          <div
            data-testid="studio-reference-dropzone"
            class="flex min-h-24 cursor-pointer flex-wrap content-start gap-2 rounded-lg border border-dashed p-2 transition-colors"
            :class="dragOver
              ? 'border-sky-400 bg-sky-50/60 dark:border-sky-500 dark:bg-sky-900/20'
              : 'border-stone-300 dark:border-stone-700'"
            @dragover.prevent="dragOver = true"
            @dragleave.prevent="dragOver = false"
            @drop.prevent="onDrop"
            @click="openFilePicker"
          >
            <div
              v-for="(src, index) in draft.inputImages"
              :key="`side-${index}-${src.slice(0, 24)}`"
              class="group relative size-16 shrink-0 overflow-hidden rounded-md border border-stone-200 dark:border-stone-800"
              @click.stop
            >
              <img :src="src" alt="" class="size-full object-cover" />
              <button
                type="button"
                class="absolute right-1 top-1 z-10 hidden size-5 items-center justify-center rounded bg-black/60 text-white group-hover:flex"
                :aria-label="t('imageStudio.references.remove')"
                @click="removeReference(index)"
              >
                <StudioIcon name="x" :size="11" />
              </button>
            </div>
            <div
              v-if="draft.inputImages.length === 0"
              class="flex min-w-full items-center justify-center py-6 text-sm text-stone-500 dark:text-stone-400"
            >
              {{ t('imageStudio.references.none') }}
            </div>
          </div>
        </div>
      </section>

      <!-- 模型 -->
      <section class="relative rounded-lg border border-stone-200 bg-[var(--st-bg)] dark:border-stone-800">
        <div class="px-3 py-2 text-sm font-medium">{{ t('imageStudio.model.label') }}</div>
        <div class="space-y-2 border-t border-stone-200 p-3 dark:border-stone-800">
          <StudioModelPicker
            :model-value="draft.model"
            :models="pickerModels"
            :loading="loadingModels"
            :show-all-models="showAllModels"
            compact
            @update:model-value="setModel"
            @update:show-all-models="showAllModels = $event"
          />
          <div v-if="keySelectVisible()" class="grid gap-1">
            <span class="text-[11px] text-stone-500 dark:text-stone-400">
              {{ t('imageStudio.key.label') }}
              <span v-if="usableKeyCount === 0" class="text-red-500">（{{ t('imageStudio.emptyKeys.title') }}）</span>
            </span>
            <select
              id="studio-key-select-side"
              class="st-select !h-9 !rounded-lg !text-xs"
              :value="selectedKeyId ?? ''"
              :aria-label="t('imageStudio.key.label')"
              @change="selectedKeyId = Number(($event.target as HTMLSelectElement).value) || null"
            >
              <option
                v-for="opt in keyOptions"
                :key="opt.value"
                :value="opt.value"
                :disabled="opt.disabled"
              >
                {{ opt.label }}
              </option>
            </select>
          </div>
          <div class="flex items-center justify-between gap-3 pt-1">
            <div class="text-xs text-stone-500 opacity-75 dark:text-stone-400">
              {{ t('imageStudio.composer.interfaceMode') }}
            </div>
            <div class="st-segment w-40">
              <button
                v-for="mode in ['images', 'responses', 'chat']"
                :key="mode"
                type="button"
                class="st-segment-item"
                :class="{ 'is-active': apiMode === mode }"
                :disabled="mode !== 'images'"
                :title="mode !== 'images' ? t('imageStudio.composer.interfaceModeUnavailable') : mode"
                @click="setApiMode(mode as 'images' | 'responses' | 'chat')"
              >
                {{ mode }}
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- 质量 -->
      <section class="overflow-hidden rounded-lg border border-stone-200 bg-[var(--st-bg)] dark:border-stone-800">
        <div class="px-3 py-2 text-sm font-medium">{{ t('imageStudio.specs.quality') }}</div>
        <div class="border-t border-stone-200 p-3 dark:border-stone-800">
          <div class="grid grid-cols-4 gap-2">
            <button
              v-for="choice in qualityChoices"
              :key="choice.value"
              type="button"
              class="st-btn h-9 justify-center !rounded-full text-xs"
              :class="isQualityActive(choice.value, choice.tier) ? 'st-btn-primary' : ''"
              :data-testid="`studio-quality-${choice.value}`"
              @click="setQuality(choice.value, choice.tier)"
            >
              {{ choice.label }}
            </button>
          </div>
        </div>
      </section>

      <!-- 尺寸 -->
      <section class="overflow-hidden rounded-lg border border-stone-200 bg-[var(--st-bg)] dark:border-stone-800">
        <div class="px-3 py-2 text-sm font-medium">{{ t('imageStudio.specs.size') }}</div>
        <div class="space-y-3 border-t border-stone-200 p-3 dark:border-stone-800">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs text-stone-500 dark:text-stone-400">
              {{ t('imageStudio.specs.align16') }}
            </span>
            <button
              type="button"
              role="switch"
              :aria-checked="align16"
              class="relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors"
              :class="align16 ? 'bg-stone-900 dark:bg-stone-100' : 'bg-stone-300 dark:bg-stone-700'"
              @click="align16 = !align16"
            >
              <span
                class="inline-block size-3 rounded-full bg-white transition-transform dark:bg-stone-900"
                :class="align16 ? 'translate-x-3.5' : 'translate-x-0.5'"
              ></span>
            </button>
          </div>
          <div class="flex items-center gap-2">
            <div class="flex h-9 flex-1 items-center gap-2 rounded-lg bg-stone-100 px-2 dark:bg-stone-900">
              <span class="text-xs text-stone-500">W</span>
              <span class="min-w-0 flex-1 truncate text-sm tabular-nums">
                {{ sizeWidth || 'auto' }}
              </span>
            </div>
            <button
              type="button"
              class="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-stone-500 transition hover:bg-stone-100 dark:hover:bg-stone-800"
              :aria-label="t('imageStudio.specs.swapAspect')"
              :title="t('imageStudio.specs.swapAspect')"
              @click="swapAspect"
            >
              <StudioIcon name="arrow-up-down" :size="13" />
            </button>
            <div class="flex h-9 flex-1 items-center gap-2 rounded-lg bg-stone-100 px-2 dark:bg-stone-900">
              <span class="text-xs text-stone-500">H</span>
              <span class="min-w-0 flex-1 truncate text-sm tabular-nums">
                {{ sizeHeight || 'auto' }}
              </span>
            </div>
          </div>
          <div>
            <div class="mb-1.5 text-xs text-stone-500 dark:text-stone-400">
              {{ t('imageStudio.specs.aspectRatio') }}
            </div>
            <div class="grid grid-cols-4 gap-2">
              <button
                v-for="choice in aspectChoices"
                :key="choice.value"
                type="button"
                class="st-btn h-9 justify-center !rounded-lg px-1 text-xs"
                :class="sizeValue === choice.value ? 'st-btn-primary' : ''"
                :data-testid="`studio-size-${choice.value}`"
                @click="applySizeValue(choice.value)"
              >
                {{ choice.label }}
              </button>
            </div>
            <button
              type="button"
              class="mt-2 flex h-8 w-full items-center justify-center rounded-md border border-dashed border-stone-300 text-xs text-stone-500 transition hover:border-stone-400 hover:text-stone-700 dark:border-stone-700 dark:text-stone-400"
              :class="sizeValue === 'auto' ? 'border-stone-500 text-stone-800 dark:border-stone-400 dark:text-stone-100' : ''"
              @click="applySizeValue('auto')"
            >
              auto
            </button>
          </div>
        </div>
      </section>

      <!-- 生成张数 -->
      <section class="overflow-hidden rounded-lg border border-stone-200 bg-[var(--st-bg)] dark:border-stone-800">
        <div class="px-3 py-2 text-sm font-medium">{{ t('imageStudio.specs.generationCount') }}</div>
        <div class="border-t border-stone-200 p-3 dark:border-stone-800">
          <div class="grid grid-cols-5 gap-2">
            <button
              v-for="n in 10"
              :key="n"
              type="button"
              class="st-btn h-9 justify-center !rounded-lg text-xs"
              :class="draft.count === n ? 'st-btn-primary' : ''"
              :data-testid="`studio-count-${n}`"
              @click="setCount(n)"
            >
              {{ t('imageStudio.specs.countOption', { count: n }) }}
            </button>
          </div>
        </div>
      </section>
    </div>

    <div class="shrink-0 border-t border-stone-200 p-4 dark:border-stone-800">
      <button
        type="button"
        class="st-btn st-btn-primary st-btn-lg st-btn-block"
        :disabled="!canGenerate || submitting"
        data-testid="studio-generate-side"
        @click="triggerGenerate"
      >
        <StudioIcon name="sparkles" :size="16" />
        {{ sideGenerateLabel() }}
      </button>
    </div>
    <input
      ref="fileInput"
      type="file"
      accept="image/png,image/jpeg,image/webp"
      multiple
      class="hidden"
      @change="onFileInputChange"
    />
  </div>
</template>
