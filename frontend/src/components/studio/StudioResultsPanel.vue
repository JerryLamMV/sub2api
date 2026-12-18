<script setup lang="ts">
/**
 * 结果面板：全部结果 / 分类展示、选择与批量操作、生成中/失败/图片卡片、分类卡片。
 */
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import StudioIcon from './StudioIcon.vue'
import type { StudioAsset, StudioJob } from '@/api/imageStudioServer'
import type { StudioCategory } from '@/utils/imageStudio/workbench'

const props = withDefaults(
  defineProps<{
    layout: 'side' | 'bottom'
    assets: StudioAsset[]
    urls: Record<number, string>
    pendingJobs: StudioJob[]
    failedJobs: StudioJob[]
    categories: StudioCategory[]
    assetCategories: Record<number, string[]>
    viewMode: 'all' | 'category'
    activeCategoryId: string | null
    selectedIds: Set<number>
    loading?: boolean
    now?: number
  }>(),
  { loading: false, now: 0 }
)

const emit = defineEmits<{
  (e: 'update:viewMode', value: 'all' | 'category'): void
  (e: 'update:activeCategoryId', value: string | null): void
  (e: 'update:selectedIds', value: Set<number>): void
  (e: 'new-session'): void
  (e: 'create-category', name: string): void
  (e: 'rename-category', id: string, name: string): void
  (e: 'delete-category', id: string): void
  (e: 'toggle-category', assetId: number, categoryId: string): void
  (e: 'delete-selected', ids: number[]): void
  (e: 'download-selected', ids: number[]): void
  (e: 'download-asset', asset: StudioAsset): void
  (e: 'delete-asset', asset: StudioAsset): void
  (e: 'preview', payload: { assets: StudioAsset[]; index: number }): void
  (e: 'copy-prompt', asset: StudioAsset): void
  (e: 'use-reference', asset: StudioAsset): void
  (e: 'reuse', asset: StudioAsset): void
  (e: 'cancel-job', job: StudioJob): void
  (e: 'cancel-all'): void
  (e: 'retry-job', job: StudioJob): void
  (e: 'delete-job', job: StudioJob): void
}>()

const { t } = useI18n()

const creatingCategory = ref(false)
const categoryName = ref('')
const categoryError = ref('')
const categoryInputRef = ref<HTMLInputElement | null>(null)
const editingCategoryId = ref<string | null>(null)
const editingName = ref('')
const assigningAssetId = ref<number | null>(null)

const assetCategoriesMap = computed(() => props.assetCategories)

const activeCategory = computed<StudioCategory | null>(
  () => props.categories.find((c) => c.id === props.activeCategoryId) ?? null
)

function categoriesOf(assetId: number): string[] {
  return assetCategoriesMap.value[assetId] ?? []
}

const categoryPreviewAssets = computed(() => {
  const map: Record<string, StudioAsset[]> = {}
  for (const category of props.categories) map[category.id] = []
  for (const asset of props.assets) {
    for (const catId of categoriesOf(asset.id)) {
      if (map[catId]) map[catId].push(asset)
    }
  }
  return map
})

const uncategorizedAssets = computed(() =>
  props.assets.filter((asset) => categoriesOf(asset.id).length === 0)
)

const visibleAssets = computed<StudioAsset[]>(() => {
  if (props.viewMode !== 'category') return props.assets
  if (!props.activeCategoryId) return uncategorizedAssets.value
  return props.assets.filter((asset) => categoriesOf(asset.id).includes(props.activeCategoryId as string))
})

const visibleAssetIdSet = computed(() => new Set(visibleAssets.value.map((asset) => asset.id)))

const allVisibleSelected = computed(() => {
  const ids = visibleAssets.value.map((a) => a.id)
  return ids.length > 0 && ids.every((id) => props.selectedIds.has(id))
})

const selectedInViewIds = computed(() =>
  visibleAssets.value.filter((a) => props.selectedIds.has(a.id)).map((a) => a.id)
)

const title = computed(() =>
  props.viewMode === 'category' && activeCategory.value
    ? activeCategory.value.name
    : t('imageStudio.results.allResults')
)

const totalCount = computed(() => {
  if (props.viewMode === 'category' && !props.activeCategoryId) {
    return props.categories.length + uncategorizedAssets.value.length
  }
  return visibleAssets.value.length
})

const shouldShowGrid = computed(
  () =>
    totalCount.value > 0 ||
    props.pendingJobs.length > 0 ||
    props.failedJobs.length > 0
)

function selectAllVisible(): void {
  const next = new Set(props.selectedIds)
  for (const id of visibleAssetIdSet.value) next.add(id)
  emit('update:selectedIds', next)
}

function clearSelectedInView(): void {
  const next = new Set(props.selectedIds)
  for (const id of visibleAssetIdSet.value) next.delete(id)
  emit('update:selectedIds', next)
}

function toggleAll(): void {
  if (allVisibleSelected.value) clearSelectedInView()
  else selectAllVisible()
}

function toggleSelect(assetId: number): void {
  const next = new Set(props.selectedIds)
  if (next.has(assetId)) next.delete(assetId)
  else next.add(assetId)
  emit('update:selectedIds', next)
}

function setViewMode(mode: 'all' | 'category'): void {
  if (mode === props.viewMode) return
  emit('update:viewMode', mode)
  if (mode === 'all') emit('update:activeCategoryId', null)
}

function onPrimaryAction(): void {
  if (props.viewMode === 'category') openCreateCategory()
  else emit('new-session')
}

function openCreateCategory(): void {
  categoryName.value = ''
  categoryError.value = ''
  creatingCategory.value = true
  void nextTick(() => categoryInputRef.value?.focus())
}

function submitCreateCategory(): void {
  const name = categoryName.value.trim()
  if (!name) {
    categoryError.value = t('imageStudio.categories.nameRequired')
    return
  }
  if (props.categories.some((c) => c.name === name)) {
    categoryError.value = t('imageStudio.categories.nameExists')
    return
  }
  emit('create-category', name)
  creatingCategory.value = false
  categoryName.value = ''
}

function startRename(category: StudioCategory): void {
  editingCategoryId.value = category.id
  editingName.value = category.name
}

function saveRename(category: StudioCategory): void {
  const name = editingName.value.trim()
  if (name && name !== category.name) emit('rename-category', category.id, name)
  editingCategoryId.value = null
}

function confirmDeleteCategory(category: StudioCategory): void {
  if (window.confirm(t('imageStudio.categories.deleteConfirm', { name: category.name }))) {
    emit('delete-category', category.id)
  }
}

function confirmDeleteSelected(): void {
  if (selectedInViewIds.value.length === 0) return
  if (window.confirm(t('imageStudio.results.deleteSelectedConfirm', { count: selectedInViewIds.value.length }))) {
    emit('delete-selected', selectedInViewIds.value)
  }
}

function downloadSelected(): void {
  if (selectedInViewIds.value.length === 0) return
  emit('download-selected', selectedInViewIds.value)
}

function confirmCancelAll(): void {
  const count = props.pendingJobs.length
  if (count === 0) return
  if (window.confirm(t('imageStudio.results.cancelAllConfirm', { count }))) emit('cancel-all')
}

function deleteFailedJob(job: StudioJob): void {
  emit('delete-job', job)
}

function previewAsset(asset: StudioAsset): void {
  const list = visibleAssets.value
  const index = list.findIndex((item) => item.id === asset.id)
  emit('preview', { assets: list, index: index >= 0 ? index : 0 })
}

function toggleCategory(assetId: number, categoryId: string): void {
  emit('toggle-category', assetId, categoryId)
}

function elapsedSeconds(job: StudioJob): number {
  if (!props.now) return 0
  const created = new Date(job.created_at).getTime()
  if (Number.isNaN(created)) return 0
  return Math.max(0, Math.floor((props.now - created) / 1000))
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}m ${s}s`
}

function formatDate(value: string): string {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(
    d.getHours()
  ).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function assetPrompt(asset: StudioAsset): string {
  return asset.job_prompt || asset.revised_prompt || ''
}

function assetModel(asset: StudioAsset): string {
  return asset.job_model || asset.model || ''
}

function assetSize(asset: StudioAsset): string {
  return asset.actual_size || asset.requested_size || `${asset.width}x${asset.height}`
}

const assigningAsset = computed<StudioAsset | null>(() =>
  assigningAssetId.value === null
    ? null
    : props.assets.find((asset) => asset.id === assigningAssetId.value) ?? null
)

function openAssignDialog(asset: StudioAsset): void {
  assigningAssetId.value = asset.id
}

function closeAssignDialog(): void {
  assigningAssetId.value = null
}

function isRecentlyCreated(asset: StudioAsset): boolean {
  const created = new Date(asset.created_at).getTime()
  if (Number.isNaN(created)) return false
  return Math.abs(Date.now() - created) < 30 * 60 * 1000
}
</script>

<template>
  <div
    class="st-scroll rounded-lg border border-stone-200 bg-[var(--st-card)] p-4 shadow-sm dark:border-stone-800 lg:min-h-0 lg:overflow-y-auto lg:p-5"
    :class="layout === 'bottom' ? 'min-h-[360px] flex-1 pb-40 lg:pb-44' : 'min-h-0 flex-1'"
    data-testid="studio-results-panel"
  >
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div class="flex min-w-0 items-center gap-2">
        <StudioIcon name="history" :size="16" class="shrink-0 text-stone-400" />
        <h2 class="truncate text-xl font-semibold text-stone-900 dark:text-stone-100">{{ title }}</h2>
        <span class="st-tag m-0">{{ totalCount }}</span>
        <span v-if="pendingJobs.length > 0" class="st-tag m-0 px-2 py-1">
          {{ t('imageStudio.results.generatingCount', { count: pendingJobs.length }) }}
        </span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-if="activeCategory"
          type="button"
          class="st-btn st-btn-sm"
          data-testid="studio-back-categories"
          @click="emit('update:activeCategoryId', null)"
        >
          {{ t('imageStudio.categories.back') }}
        </button>
        <div class="flex shrink-0 rounded-lg border border-stone-200 bg-stone-50 p-1 dark:border-stone-800 dark:bg-stone-900">
          <button
            type="button"
            class="st-btn st-btn-sm"
            :class="viewMode === 'all' ? 'st-btn-primary' : 'st-btn-text'"
            :aria-pressed="viewMode === 'all'"
            data-testid="studio-view-mode-all"
            @click="setViewMode('all')"
          >
            {{ t('imageStudio.results.viewAll') }}
          </button>
          <button
            type="button"
            class="st-btn st-btn-sm"
            :class="viewMode === 'category' ? 'st-btn-primary' : 'st-btn-text'"
            :aria-pressed="viewMode === 'category'"
            data-testid="studio-view-mode-category"
            @click="setViewMode('category')"
          >
            {{ t('imageStudio.results.viewCategory') }}
          </button>
        </div>
        <button
          v-if="pendingJobs.length > 0"
          type="button"
          class="st-btn st-btn-sm"
          data-testid="studio-cancel-all"
          @click="confirmCancelAll"
        >
          {{ t('imageStudio.results.cancelAll') }}
        </button>
        <button type="button" class="st-btn st-btn-sm" data-testid="studio-new" @click="onPrimaryAction">
          <StudioIcon name="plus" :size="13" />
          {{ viewMode === 'category' ? t('imageStudio.categories.new') : t('imageStudio.results.new') }}
        </button>
        <button
          type="button"
          class="st-btn st-btn-sm"
          :disabled="visibleAssets.length === 0"
          data-testid="studio-select-all"
          @click="toggleAll"
        >
          <StudioIcon name="square-check-big" :size="13" />
          {{ allVisibleSelected ? t('imageStudio.actions.cancel') : t('imageStudio.results.selectAll') }}
        </button>
        <button
          type="button"
          class="st-btn st-btn-sm"
          :disabled="selectedInViewIds.length === 0"
          data-testid="studio-download-selected"
          @click="downloadSelected"
        >
          <StudioIcon name="download" :size="13" />
          {{ t('imageStudio.actions.download') }}
        </button>
        <button
          type="button"
          class="st-btn st-btn-sm st-btn-dangerous"
          :disabled="selectedInViewIds.length === 0"
          data-testid="studio-delete-selected"
          @click="confirmDeleteSelected"
        >
          <StudioIcon name="trash-2" :size="13" />
          {{ t('imageStudio.actions.delete') }}
        </button>
      </div>
    </div>

    <div
      v-if="shouldShowGrid"
      class="grid gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5"
    >
      <!-- 生成中 -->
      <div
        v-for="job in pendingJobs"
        :key="`pending-${job.id}`"
        class="overflow-hidden rounded-lg border border-dashed border-stone-300 bg-stone-50 dark:border-stone-700 dark:bg-stone-900"
        data-testid="studio-queue"
      >
        <div class="relative aspect-[4/3]">
          <div
            class="absolute inset-0 opacity-60"
            style="
              background-image: radial-gradient(circle, rgba(120, 113, 108, 0.35) 1.4px, transparent 1.6px);
              background-size: 16px 16px;
            "
          ></div>
          <div class="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-stone-500 dark:text-stone-400">
            <StudioIcon name="loader-circle" :size="24" class="animate-spin" />
            <span>{{ t('imageStudio.results.generating') }}</span>
            <span class="rounded-full bg-white/80 px-2 py-1 text-xs text-stone-600 shadow-sm dark:bg-stone-950/70 dark:text-stone-300">
              {{ formatDuration(elapsedSeconds(job)) }}
            </span>
          </div>
        </div>
        <div class="space-y-2 border-t border-stone-200 px-3 py-2.5 text-xs dark:border-stone-800">
          <p class="line-clamp-2 min-w-0 text-stone-600 dark:text-stone-300" :title="job.prompt">
            {{ job.prompt }}
          </p>
          <div class="flex items-center justify-between gap-2 text-stone-500 dark:text-stone-400">
            <span class="truncate">{{ job.model }}</span>
            <button
              type="button"
              class="st-btn st-btn-sm st-btn-dangerous shrink-0"
              data-testid="studio-focused-cancel"
              :title="t('imageStudio.results.cancelJobHint')"
              @click="emit('cancel-job', job)"
            >
              {{ t('imageStudio.queue.cancel') }}
            </button>
          </div>
        </div>
      </div>

      <!-- 失败 -->
      <div
        v-for="job in failedJobs"
        :key="`failed-${job.id}`"
        class="overflow-hidden rounded-lg border border-red-200 bg-red-50 dark:border-red-950 dark:bg-red-950/20"
        data-testid="studio-focused-failed"
      >
        <div class="relative flex aspect-[4/3] flex-col items-center justify-center gap-2 p-4 text-center">
          <StudioIcon name="circle-alert" :size="24" class="text-red-500" />
          <span class="text-sm font-medium text-red-600 dark:text-red-300">
            {{ t('imageStudio.gallery.failed') }}
          </span>
          <span class="line-clamp-2 min-w-0 text-xs text-red-500 dark:text-red-300/90" :title="job.error_message || ''">
            {{ job.error_message || t('imageStudio.errors.generic') }}
          </span>
        </div>
        <div class="flex items-center justify-between gap-2 border-t border-red-200 px-3 py-2 dark:border-red-950">
          <span class="truncate text-[11px] text-stone-500 dark:text-stone-400">{{ formatDate(job.created_at) }}</span>
          <div class="flex shrink-0 gap-1">
            <button
              type="button"
              class="st-btn st-btn-sm"
              data-testid="studio-failed-retry"
              @click="emit('retry-job', job)"
            >
              {{ t('imageStudio.actions.retry') }}
            </button>
            <button
              type="button"
              class="st-btn st-btn-sm st-btn-dangerous"
              data-testid="studio-failed-delete"
              @click="deleteFailedJob(job)"
            >
              {{ t('imageStudio.actions.delete') }}
            </button>
          </div>
        </div>
      </div>

      <!-- 分类卡片 -->
      <template v-if="viewMode === 'category' && !activeCategoryId">
        <div
          v-for="category in categories"
          :key="`cat-${category.id}`"
          class="group relative min-h-[360px] overflow-hidden rounded-lg border border-stone-200 bg-stone-100/60 dark:border-stone-800 dark:bg-stone-900/60 sm:min-h-[420px]"
          data-testid="studio-category-card"
        >
          <button
            type="button"
            class="absolute inset-0 z-0 text-left"
            :aria-label="t('imageStudio.categories.openAria', { name: category.name })"
            @click="emit('update:activeCategoryId', category.id)"
          ></button>
          <div class="pointer-events-none absolute inset-0 overflow-hidden">
            <template v-if="(categoryPreviewAssets[category.id] || []).length > 0">
              <img
                v-for="(asset, index) in (categoryPreviewAssets[category.id] || []).slice(0, 6)"
                :key="`${asset.id}-${index}`"
                :src="urls[asset.id] || ''"
                alt=""
                class="absolute object-cover shadow-xl transition-transform duration-200 group-hover:scale-[1.02]"
                :class="(categoryPreviewAssets[category.id] || []).length === 1
                  ? 'inset-0 size-full rounded-none border-0'
                  : 'h-[92%] w-[86%] rounded-lg border border-white/80 dark:border-stone-900'"
                :style="(categoryPreviewAssets[category.id] || []).length === 1
                  ? { left: '0', top: '0', zIndex: index + 1 }
                  : {
                      left: `${3 + index * 4}%`,
                      top: `${4 + index * 3}%`,
                      transform: `rotate(${(index - 2) * 4}deg)`,
                      zIndex: index + 1
                    }"
              />
            </template>
            <div v-else class="flex size-full items-center justify-center text-sm text-stone-500">
              {{ t('imageStudio.categories.noImages') }}
            </div>
          </div>
          <div class="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/80 via-black/45 to-transparent p-3 pt-10 text-white">
            <input
              v-if="editingCategoryId === category.id"
              v-model="editingName"
              class="w-full rounded border border-white/40 bg-black/40 px-2 py-1 text-sm text-white outline-none"
              @keydown.enter.prevent="saveRename(category)"
              @blur="saveRename(category)"
            />
            <div v-else class="truncate text-sm font-semibold">{{ category.name }}</div>
          </div>
          <div class="absolute right-1.5 top-1.5 z-10 flex gap-1">
            <span class="st-tag m-0 text-[10px]">
              {{ t('imageStudio.categories.imageCount', { count: (categoryPreviewAssets[category.id] || []).length }) }}
            </span>
          </div>
          <div class="absolute bottom-2 right-2 z-20 flex gap-1">
            <button
              type="button"
              class="st-btn st-btn-icon st-btn-sm"
              :title="t('imageStudio.categories.rename')"
              :aria-label="t('imageStudio.categories.rename')"
              data-testid="studio-category-rename"
              @click.stop="startRename(category)"
            >
              <StudioIcon name="pen-line" :size="13" />
            </button>
            <button
              type="button"
              class="st-btn st-btn-icon st-btn-sm st-btn-dangerous"
              :title="t('imageStudio.actions.delete')"
              :aria-label="t('imageStudio.actions.delete')"
              data-testid="studio-category-delete"
              @click.stop="confirmDeleteCategory(category)"
            >
              <StudioIcon name="trash-2" :size="13" />
            </button>
          </div>
        </div>
      </template>

      <!-- 图片卡片 -->
      <article
        v-for="asset in visibleAssets"
        :key="`asset-${asset.id}`"
        class="group overflow-hidden rounded-lg border bg-[var(--st-bg)] transition-colors dark:bg-[var(--st-bg)]"
        :class="selectedIds.has(asset.id)
          ? 'border-stone-500 ring-1 ring-stone-400 dark:border-stone-400'
          : 'border-stone-200 dark:border-stone-800'"
        data-testid="studio-asset-card"
      >
        <div class="relative aspect-[4/3] bg-stone-100 dark:bg-stone-900">
          <img
            v-if="urls[asset.id]"
            :src="urls[asset.id]"
            :alt="assetPrompt(asset) || assetModel(asset) || 'generated image'"
            class="aspect-[4/3] h-full w-full cursor-pointer object-cover"
            loading="lazy"
            @click="previewAsset(asset)"
          />
          <div
            v-else
            class="flex size-full flex-col items-center justify-center gap-2 text-xs text-stone-500"
          >
            <StudioIcon name="loader-circle" :size="20" class="animate-spin" />
            {{ t('imageStudio.gallery.loading') }}
          </div>

          <button
            type="button"
            class="absolute left-1.5 top-1.5 z-20 flex size-5 items-center justify-center rounded border transition"
            :class="selectedIds.has(asset.id)
              ? 'border-stone-900 bg-stone-900 text-white dark:border-stone-100 dark:bg-stone-100 dark:text-stone-900'
              : 'border-white/80 bg-white/85 text-transparent opacity-0 hover:text-stone-500 group-hover:opacity-100 dark:border-stone-700 dark:bg-stone-950/80'"
            :aria-label="t('imageStudio.results.select')"
            :aria-pressed="selectedIds.has(asset.id)"
            @click="toggleSelect(asset.id)"
          >
            <StudioIcon name="check" :size="12" />
          </button>

          <span
            v-if="isRecentlyCreated(asset)"
            class="st-tag st-tag-blue absolute right-1.5 top-1.5 z-10 m-0 text-[10px]"
          >
            {{ t('imageStudio.results.newGenerated') }}
          </span>

          <div
            class="absolute inset-0 z-10 flex items-center justify-center gap-1.5 bg-black/45 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
          >
            <button
              type="button"
              class="st-btn st-btn-icon st-btn-sm !bg-white/90 !text-stone-900 hover:!bg-white"
              data-testid="studio-asset-preview"
              :title="t('imageStudio.preview.title')"
              @click="previewAsset(asset)"
            >
              <StudioIcon name="eye" :size="14" />
            </button>
            <button
              type="button"
              class="st-btn st-btn-icon st-btn-sm !bg-white/90 !text-stone-900 hover:!bg-white"
              data-testid="studio-asset-use-reference"
              :title="t('imageStudio.actions.useAsReference')"
              @click="emit('use-reference', asset)"
            >
              <StudioIcon name="image-plus" :size="14" />
            </button>
            <button
              type="button"
              class="st-btn st-btn-icon st-btn-sm !bg-white/90 !text-stone-900 hover:!bg-white"
              data-testid="studio-asset-download"
              :title="t('imageStudio.actions.download')"
              @click="emit('download-asset', asset)"
            >
              <StudioIcon name="download" :size="14" />
            </button>
          </div>
        </div>

        <div class="space-y-1 px-3 py-2">
          <p
            class="line-clamp-2 min-w-0 text-xs leading-5 text-stone-700 dark:text-stone-200"
            :title="assetPrompt(asset)"
          >
            {{ assetPrompt(asset) || t('imageStudio.results.noPrompt') }}
          </p>
          <div class="flex min-w-0 flex-wrap gap-x-1.5 gap-y-1 text-[10px] text-stone-500 dark:text-stone-400">
            <span>{{ assetSize(asset) }}</span>
            <span v-if="assetModel(asset)">{{ assetModel(asset) }}</span>
            <span>{{ formatBytes(asset.bytes) }}</span>
            <span v-if="asset.upscaled">{{ t('imageStudio.gallery.upscaled') }}</span>
          </div>
        </div>

        <div class="relative flex items-center justify-between gap-2 border-t border-stone-200 px-2.5 py-2 dark:border-stone-800">
          <div class="flex min-w-0 flex-wrap gap-1">
            <button
              type="button"
              class="st-btn st-btn-icon st-btn-sm"
              :title="t('imageStudio.actions.copyPrompt')"
              :aria-label="t('imageStudio.actions.copyPrompt')"
              data-testid="studio-asset-copy-prompt"
              @click="emit('copy-prompt', asset)"
            >
              <StudioIcon name="copy" :size="13" />
            </button>
            <button
              type="button"
              class="st-btn st-btn-icon st-btn-sm"
              :title="t('imageStudio.actions.reuse')"
              :aria-label="t('imageStudio.actions.reuse')"
              data-testid="studio-asset-reuse"
              @click="emit('reuse', asset)"
            >
              <StudioIcon name="refresh-cw" :size="13" />
            </button>
            <button
              type="button"
              class="st-btn st-btn-icon st-btn-sm"
              :title="t('imageStudio.categories.assign')"
              :aria-label="t('imageStudio.categories.assign')"
              data-testid="studio-asset-category"
              @click.stop="openAssignDialog(asset)"
            >
              <StudioIcon name="folder" :size="13" />
            </button>
          </div>
          <div class="flex shrink-0 gap-1">
            <button
              type="button"
              class="st-btn st-btn-icon st-btn-sm"
              :title="t('imageStudio.actions.reuse')"
              :aria-label="t('imageStudio.actions.reuse')"
              @click="emit('reuse', asset)"
            >
              <StudioIcon name="pen-line" :size="13" />
            </button>
            <button
              type="button"
              class="st-btn st-btn-icon st-btn-sm st-btn-dangerous"
              :title="t('imageStudio.actions.delete')"
              :aria-label="t('imageStudio.actions.delete')"
              data-testid="studio-asset-delete"
              @click="emit('delete-asset', asset)"
            >
              <StudioIcon name="trash-2" :size="13" />
            </button>
          </div>
        </div>
      </article>
    </div>

    <div
      v-else
      class="flex min-h-[320px] flex-col items-center justify-center rounded-lg border border-dashed border-stone-300 text-center dark:border-stone-700 lg:min-h-[560px]"
    >
      <StudioIcon name="image-plus" :size="44" class="mb-4 text-stone-400" />
      <span class="text-sm text-stone-500 dark:text-stone-400">
        {{ t('imageStudio.gallery.noResultsYet') }}
      </span>
    </div>

    <!-- 新建分类弹窗 -->
    <Teleport to="body">
      <div v-if="creatingCategory" class="studio-app fixed inset-0 z-[95] flex items-center justify-center">
        <div class="absolute inset-0 bg-black/45" @click="creatingCategory = false"></div>
        <div class="relative w-[min(420px,92vw)] rounded-xl border border-stone-200 bg-white p-5 shadow-2xl dark:border-stone-800 dark:bg-[#171717]" data-testid="studio-new-category-dialog">
          <h3 class="text-base font-semibold text-stone-900 dark:text-stone-100">
            {{ t('imageStudio.categories.new') }}
          </h3>
          <div class="mt-4 space-y-2">
            <input
              ref="categoryInputRef"
              v-model="categoryName"
              class="st-input"
              :placeholder="t('imageStudio.categories.namePlaceholder')"
              :aria-label="t('imageStudio.categories.namePlaceholder')"
              @keydown.enter.prevent="submitCreateCategory"
            />
            <p v-if="categoryError" class="text-xs text-red-500">{{ categoryError }}</p>
          </div>
          <div class="mt-5 flex justify-end gap-2">
            <button type="button" class="st-btn" @click="creatingCategory = false">
              {{ t('imageStudio.actions.cancel') }}
            </button>
            <button
              type="button"
              class="st-btn st-btn-primary"
              data-testid="studio-create-category-confirm"
              @click="submitCreateCategory"
            >
              {{ t('imageStudio.categories.create') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 图片分类弹窗 -->
    <Teleport to="body">
      <div v-if="assigningAsset" class="studio-app fixed inset-0 z-[95] flex items-center justify-center">
        <div class="absolute inset-0 bg-black/45" @click="closeAssignDialog"></div>
        <div
          class="relative w-[min(400px,92vw)] rounded-xl border border-stone-200 bg-white p-5 shadow-2xl dark:border-stone-800 dark:bg-[#171717]"
          data-testid="studio-assign-category-dialog"
        >
          <h3 class="text-base font-semibold text-stone-900 dark:text-stone-100">
            {{ t('imageStudio.categories.assign') }}
          </h3>
          <div class="mt-4 max-h-64 space-y-1 overflow-y-auto">
            <div v-if="categories.length === 0" class="py-3 text-center text-sm text-stone-500">
              {{ t('imageStudio.categories.noCategories') }}
            </div>
            <button
              v-for="category in categories"
              :key="category.id"
              type="button"
              class="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm text-stone-700 transition hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-900"
              @click="toggleCategory(assigningAsset.id, category.id)"
            >
              <span
                class="inline-flex size-4 items-center justify-center rounded border"
                :class="categoriesOf(assigningAsset.id).includes(category.id)
                  ? 'border-stone-900 bg-stone-900 text-white dark:border-stone-100 dark:bg-stone-100 dark:text-stone-900'
                  : 'border-stone-300 dark:border-stone-600'"
              >
                <StudioIcon
                  v-if="categoriesOf(assigningAsset.id).includes(category.id)"
                  name="check"
                  :size="11"
                />
              </span>
              <span class="truncate">{{ category.name }}</span>
            </button>
          </div>
          <div class="mt-5 flex justify-between gap-2">
            <button
              type="button"
              class="st-btn st-btn-sm"
              @click="closeAssignDialog(); openCreateCategory()"
            >
              <StudioIcon name="plus" :size="12" />
              {{ t('imageStudio.categories.new') }}
            </button>
            <button type="button" class="st-btn st-btn-primary st-btn-sm" @click="closeAssignDialog">
              {{ t('imageStudio.settings.done') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
