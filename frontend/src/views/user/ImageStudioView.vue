<template>
  <AppLayout>
    <div class="mx-auto max-w-7xl space-y-6">
      <!-- Page header -->
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="text-xl font-semibold text-gray-900 dark:text-gray-100">
            {{ t('imageStudio.title') }}
          </h1>
          <p class="mt-1 text-sm text-gray-600 dark:text-gray-300">
            {{ t('imageStudio.description') }}
          </p>
        </div>
        <div
          v-if="activeTab === 'studio' && !keysLoading && usableKeys.length > 0"
          class="flex items-center gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-dark-700 dark:bg-dark-800"
        >
          <button
            type="button"
            data-testid="studio-layout-side"
            :class="layoutButtonClass(panelMode === 'side')"
            :aria-pressed="panelMode === 'side'"
            @click="setPanelMode('side')"
          >
            {{ t('imageStudio.layout.side') }}
          </button>
          <button
            type="button"
            data-testid="studio-layout-bottom"
            :class="layoutButtonClass(panelMode === 'bottom')"
            :aria-pressed="panelMode === 'bottom'"
            @click="setPanelMode('bottom')"
          >
            {{ t('imageStudio.layout.bottom') }}
          </button>
        </div>
      </div>

      <!-- 没有可用 Key：整页空状态 -->
      <EmptyState
        v-if="!keysLoading && usableKeys.length === 0"
        :title="t('imageStudio.emptyKeys.title')"
        :description="t('imageStudio.emptyKeys.description')"
      >
        <template #action>
          <div class="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              class="btn btn-primary"
              data-testid="studio-empty-auto-create"
              @click="prepareAutoKeyDialog()"
            >
              {{ t('imageStudio.emptyKeys.autoCreate') }}
            </button>
            <RouterLink to="/keys" class="btn btn-secondary">
              {{ t('imageStudio.emptyKeys.goToKeys') }}
            </RouterLink>
          </div>
        </template>
      </EmptyState>

      <!-- Key 列表加载中 -->
      <div v-else-if="keysLoading" class="card flex items-center justify-center p-12">
        <div
          class="h-8 w-8 animate-spin rounded-full border-4 border-gray-200 border-t-primary-500 dark:border-dark-600 dark:border-t-primary-400"
        />
      </div>

      <template v-else>
        <!-- 标签页导航 -->
        <div class="flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-dark-700 dark:bg-dark-800">
          <button
            v-for="tab in studioTabs"
            :key="tab"
            type="button"
            :data-testid="`studio-tab-${tab}`"
            class="rounded-lg px-3 py-1.5 text-sm transition-colors"
            :class="activeTab === tab
              ? 'bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:text-primary-300'
              : 'text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-gray-100'"
            :aria-current="activeTab === tab ? 'page' : undefined"
            @click="setTab(tab)"
          >
            {{ t(`imageStudio.tabs.${tab}`) }}
          </button>
        </div>

        <!-- 工作台 -->
        <div
          v-if="activeTab === 'studio'"
          class="flex flex-col gap-6 lg:gap-8"
          :class="panelMode === 'bottom' ? '' : 'lg:flex-row'"
        >
          <aside
            class="card space-y-4 p-4 md:p-6"
            :class="panelMode === 'bottom' ? 'lg:order-2 lg:w-full' : 'lg:w-[380px] lg:flex-shrink-0'"
          >
            <ImageStudioControls
              v-model:draft="draft"
              v-model:selected-key-id="selectedKeyId"
              v-model:show-all="showAllModels"
              :keys="keys"
              :models="models"
              :loading-models="loadingModels"
              :submitting="submitting"
              :templates="templates"
              :selected-template-id="selectedTemplateId"
              :layout="panelMode"
              @generate="handleGenerate"
              @apply-template="handleApplyTemplateById"
              @pick-gallery="openGalleryPicker"
            />
          </aside>

          <section
            class="min-w-0 space-y-4"
            :class="panelMode === 'bottom' ? 'lg:order-1' : 'lg:flex-1'"
          >
            <!-- 生成队列 -->
            <div v-if="activeJobs.length > 0" class="card space-y-2 p-4" data-testid="studio-queue">
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  {{ t('imageStudio.queue.title') }}
                  <span class="ml-1 text-xs font-normal text-gray-500 dark:text-gray-400">
                    {{ t('imageStudio.queue.activeCount', { count: activeJobs.length }) }}
                  </span>
                </h2>
                <span class="text-xs text-gray-400 dark:text-gray-500">{{ t('imageStudio.queue.waitHint') }}</span>
              </div>
              <div
                v-for="job in activeJobs"
                :key="job.id"
                class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-100 px-3 py-2 dark:border-dark-700"
              >
                <div class="flex min-w-0 flex-1 items-center gap-2">
                  <Icon name="refresh" size="sm" class="animate-spin text-primary-500" />
                  <span class="rounded-md bg-blue-50 px-2 py-0.5 text-xs text-blue-700 dark:bg-blue-900/20 dark:text-blue-300">
                    {{ t(`imageStudio.queue.${job.status === 'running' ? 'running' : 'queued'}`) }}
                  </span>
                  <span class="truncate text-sm text-gray-700 dark:text-gray-200" :title="job.prompt">
                    {{ job.prompt }}
                  </span>
                </div>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  data-testid="studio-queue-cancel"
                  @click="handleCancelJob(job)"
                >
                  {{ t('imageStudio.queue.cancel') }}
                </button>
              </div>
            </div>

            <!-- 当前结果 -->
            <div v-if="!focusedJob" class="card flex flex-col items-center justify-center gap-2 p-12 text-center">
              <Icon name="sparkles" size="lg" class="text-gray-300 dark:text-dark-500" />
              <h2 class="text-base font-semibold text-gray-900 dark:text-gray-100">
                {{ t('imageStudio.gallery.noResultsYet') }}
              </h2>
              <p class="text-sm text-gray-500 dark:text-gray-400">
                {{ t('imageStudio.gallery.emptyHint') }}
              </p>
            </div>
            <template v-else>
              <div
                v-if="focusedJob.status === 'queued' || focusedJob.status === 'running'"
                class="card flex flex-col items-center justify-center gap-3 p-12 text-center"
                data-testid="studio-focused-pending"
              >
                <Icon name="refresh" size="lg" class="animate-spin text-primary-500" />
                <p class="text-sm font-medium text-gray-800 dark:text-gray-100">
                  {{ t(`imageStudio.queue.${focusedJob.status === 'running' ? 'running' : 'queued'}`) }}
                </p>
                <p class="max-w-lg truncate text-xs text-gray-500 dark:text-gray-400" :title="focusedJob.prompt">
                  {{ focusedJob.prompt }}
                </p>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  data-testid="studio-focused-cancel"
                  @click="handleCancelJob(focusedJob)"
                >
                  {{ t('imageStudio.queue.cancel') }}
                </button>
              </div>

              <div v-else-if="focusedJob.status === 'failed'" class="card space-y-3 p-6" data-testid="studio-focused-failed">
                <div class="flex items-center gap-2 text-red-600 dark:text-red-300">
                  <Icon name="exclamationTriangle" size="md" />
                  <span class="text-sm font-medium">{{ t('imageStudio.gallery.failed') }}</span>
                </div>
                <p class="whitespace-pre-wrap break-words text-sm text-red-600 dark:text-red-300">
                  {{ focusedJob.error_message || t('imageStudio.errors.generic') }}
                </p>
                <div class="flex flex-wrap gap-2">
                  <button type="button" class="btn btn-secondary btn-sm" @click="handleRetryJob(focusedJob)">
                    {{ t('imageStudio.actions.retry') }}
                  </button>
                  <button type="button" class="btn btn-secondary btn-sm" @click="handleReuseJob(focusedJob)">
                    {{ t('imageStudio.actions.reuse') }}
                  </button>
                </div>
              </div>

              <div v-else-if="focusedJob.status === 'canceled'" class="card space-y-3 p-6" data-testid="studio-focused-canceled">
                <p class="text-sm text-gray-600 dark:text-gray-300">
                  {{ t('imageStudio.history.status.canceled') }}
                </p>
                <button type="button" class="btn btn-secondary btn-sm" @click="handleReuseJob(focusedJob)">
                  {{ t('imageStudio.actions.reuse') }}
                </button>
              </div>

              <template v-else>
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h2 class="text-base font-semibold text-gray-900 dark:text-gray-100">
                    {{ t('imageStudio.gallery.title') }}
                    <span class="ml-1 text-xs font-normal text-gray-500 dark:text-gray-400">
                      {{ t('imageStudio.gallery.resultsCount', { count: focusedAssets.length }) }}
                    </span>
                  </h2>
                  <span class="text-xs text-gray-500 dark:text-gray-400">{{ focusedJob.model }}</span>
                </div>
                <p v-if="focusedJob.warning" class="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
                  {{ focusedJob.warning }}
                </p>
                <ImageStudioGallery
                  :assets="focusedAssets"
                  :urls="assetUrls"
                  :empty-text="t('imageStudio.gallery.noResultsYet')"
                  @preview="(index) => openPreview(focusedAssets, index)"
                  @download="handleDownloadAsset"
                  @copy-prompt="handleCopyAssetPrompt"
                  @copy-image="handleCopyAssetImage"
                  @reuse="handleAssetReuse"
                  @use-reference="handleAssetUseReference"
                  @delete="handleDeleteAsset"
                />
              </template>
            </template>
          </section>
        </div>

        <!-- 任务历史 -->
        <ImageStudioHistory
          v-else-if="activeTab === 'history'"
          :jobs="historyJobs"
          :urls="assetUrls"
          :loading="historyLoading"
          :total="historyTotal"
          :page="historyPage"
          :pages="historyPages"
          :status="historyStatus"
          :query="historyQuery"
          @refresh="loadHistory()"
          @update:status="setHistoryStatus"
          @update:query="setHistoryQuery"
          @update:page="setHistoryPage"
          @cancel="handleCancelJob"
          @delete="handleDeleteJob"
          @reuse="handleReuseJob"
          @retry="handleRetryJob"
          @focus="handleFocusJob"
          @preview="handleHistoryPreview"
        />

        <!-- 图库 -->
        <div v-else-if="activeTab === 'gallery'" class="space-y-4">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 class="text-base font-semibold text-gray-900 dark:text-gray-100">
                {{ t('imageStudio.tabs.gallery') }}
              </h2>
              <p class="mt-0.5 text-sm text-gray-500 dark:text-gray-400">
                {{ t('imageStudio.gallery.resultsCount', { count: galleryTotal }) }}
              </p>
            </div>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="studio-gallery-refresh"
              :disabled="galleryLoading"
              @click="loadGallery()"
            >
              <Icon name="refresh" size="sm" class="mr-1" :class="galleryLoading ? 'animate-spin' : ''" />
              {{ t('imageStudio.actions.refresh') }}
            </button>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <input
              v-model="galleryQueryInput"
              type="search"
              class="input w-64 max-w-full"
              data-testid="studio-gallery-search"
              :placeholder="t('imageStudio.history.searchPlaceholder')"
              @keydown.enter="setGalleryQuery"
              @blur="setGalleryQuery"
            />
            <Select
              :model-value="galleryOrientation"
              :options="orientationOptions"
              :aria-label="t('imageStudio.gallery.filters.orientation')"
              @update:model-value="setGalleryOrientation"
            />
            <Select
              :model-value="galleryModel"
              :options="galleryModelOptions"
              :aria-label="t('imageStudio.gallery.filters.model')"
              @update:model-value="setGalleryModel"
            />
          </div>
          <ImageStudioGallery
            :assets="galleryAssets"
            :urls="assetUrls"
            :loading="galleryLoading"
            :empty-text="t('imageStudio.gallery.noResultsYet')"
            :empty-hint="t('imageStudio.gallery.emptyHint')"
            @preview="(index) => openPreview(galleryAssets, index)"
            @download="handleDownloadAsset"
            @copy-prompt="handleCopyAssetPrompt"
            @copy-image="handleCopyAssetImage"
            @reuse="handleAssetReuse"
            @use-reference="handleAssetUseReference"
            @delete="handleDeleteAsset"
          />
          <div
            v-if="galleryPages > 1 || galleryTotal > 0"
            class="flex items-center justify-between gap-3 text-sm text-gray-500 dark:text-gray-400"
          >
            <span>{{ t('imageStudio.pagination.total', { total: galleryTotal }) }}</span>
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="galleryPage <= 1 || galleryLoading"
                @click="setGalleryPage(galleryPage - 1)"
              >
                {{ t('imageStudio.pagination.prev') }}
              </button>
              <span>{{ t('imageStudio.pagination.page', { page: galleryPage, pages: Math.max(1, galleryPages) }) }}</span>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="galleryPage >= galleryPages || galleryLoading"
                @click="setGalleryPage(galleryPage + 1)"
              >
                {{ t('imageStudio.pagination.next') }}
              </button>
            </div>
          </div>
        </div>

        <!-- 提示词模板库 -->
        <ImageStudioTemplates
          v-else-if="activeTab === 'templates'"
          :templates="templates"
          :loading="templatesLoading"
          @create="openCreateTemplate"
          @edit="openEditTemplate"
          @delete="handleTemplateDelete"
          @duplicate="handleTemplateDuplicate"
          @toggle-favorite="handleTemplateToggleFavorite"
          @apply="handleApplyTemplate"
          @apply-starter="handleApplyStarter"
          @save-starter="handleSaveStarter"
        />
      </template>

      <ImageStudioPreviewDialog
        :assets="previewAssets"
        :urls="assetUrls"
        :index="previewIndex"
        @close="previewIndex = null"
        @update:index="previewIndex = $event"
        @download="handleDownloadAsset"
        @copy-prompt="handleCopyAssetPrompt"
        @use-reference="handleAssetUseReference"
      />

      <ImageStudioTemplateDialog
        :show="templateDialogOpen"
        :template="editingTemplate"
        :models="models"
        :saving="savingTemplate"
        @close="templateDialogOpen = false"
        @submit="handleTemplateSubmit"
      />

      <!-- 没有可用 Key：弹窗询问是否自动创建一个生图 Key -->
      <BaseDialog
        :show="autoKeyDialog !== 'closed'"
        :title="t('imageStudio.autoKey.title')"
        width="narrow"
        @close="closeAutoKeyDialog"
      >
        <div v-if="autoKeyDialog === 'choose'" class="space-y-4">
          <p class="text-sm text-gray-600 dark:text-gray-300">
            {{ t('imageStudio.autoKey.message') }}
          </p>
          <div v-if="eligibleGroups.length > 1">
            <label class="input-label mb-1.5 block" for="studio-auto-group-select">
              {{ t('imageStudio.autoKey.group') }}
            </label>
            <Select
              id="studio-auto-group-select"
              v-model="selectedAutoGroupId"
              :options="autoGroupOptions"
              :aria-label="t('imageStudio.autoKey.group')"
            />
          </div>
        </div>
        <p v-else-if="autoKeyDialog === 'none'" class="text-sm text-gray-600 dark:text-gray-300">
          {{ t('imageStudio.autoKey.noneAvailable') }}
        </p>
        <template #footer>
          <div class="flex justify-end gap-3">
            <button type="button" class="btn btn-secondary" @click="closeAutoKeyDialog">
              {{ t('imageStudio.autoKey.later') }}
            </button>
            <button
              v-if="autoKeyDialog === 'choose'"
              type="button"
              class="btn btn-primary"
              data-testid="studio-autokey-confirm"
              :disabled="creatingKey"
              @click="handleAutoCreate()"
            >
              {{ t('imageStudio.autoKey.confirm') }}
            </button>
          </div>
        </template>
      </BaseDialog>
    </div>
  </AppLayout>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppLayout from '@/components/layout/AppLayout.vue'
import BaseDialog from '@/components/common/BaseDialog.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import Select from '@/components/common/Select.vue'
import type { SelectOption } from '@/components/common/Select.vue'
import Icon from '@/components/icons/Icon.vue'
import ImageStudioControls from '@/components/imageStudio/ImageStudioControls.vue'
import ImageStudioGallery from '@/components/imageStudio/ImageStudioGallery.vue'
import ImageStudioHistory from '@/components/imageStudio/ImageStudioHistory.vue'
import ImageStudioPreviewDialog from '@/components/imageStudio/ImageStudioPreviewDialog.vue'
import ImageStudioTemplateDialog from '@/components/imageStudio/ImageStudioTemplateDialog.vue'
import ImageStudioTemplates from '@/components/imageStudio/ImageStudioTemplates.vue'
import {
  createImageStudioKey,
  fetchActiveApiKeys,
  fetchAvailableGroups,
  fetchGatewayModels
} from '@/api/imageStudio'
import {
  cancelStudioJob,
  createStudioJob,
  createStudioTemplate,
  deleteStudioAsset,
  deleteStudioJob,
  deleteStudioTemplate,
  fetchStudioAssetBlob,
  fetchStudioInputBlob,
  getStudioJob,
  listStudioAssets,
  listStudioJobs,
  listStudioTemplates,
  updateStudioTemplate
} from '@/api/imageStudioServer'
import type {
  StudioAsset,
  StudioJob,
  StudioJobParams,
  StudioJobStatus,
  StudioTemplate,
  StudioTemplateInput
} from '@/api/imageStudioServer'
import { buildStudioJobRequest, createDefaultDraft } from '@/utils/imageStudio/request'
import { normalizeImageQualityForModel } from '@/utils/imageStudio/specs'
import type { ImageStudioDraft } from '@/utils/imageStudio/specs'
import { filterImageModels } from '@/utils/imageStudio/models'
import { getImageStudioKeyBlockReason, listImageStudioGroups } from '@/utils/imageStudio/keys'
import {
  MAX_STUDIO_REFERENCE_IMAGES,
  blobToStudioDataURL,
  validateStudioReferenceBatch
} from '@/utils/imageStudio/references'
import {
  buildDraftFromJob,
  buildDraftFromTemplate,
  draftFromTemplateParams
} from '@/utils/imageStudio/templateApply'
import type { StudioTemplateStarter } from '@/utils/imageStudio/templateStarters'
import { useAppStore } from '@/stores'
import type { ApiKey, Group } from '@/types'

type StudioTab = 'studio' | 'history' | 'gallery' | 'templates'

const KEY_ID_STORAGE_KEY = 'imagestudio.key_id'
const PANEL_MODE_STORAGE_KEY = 'imagestudio.panel_mode'
const modelStorageKey = (keyId: number): string => `imagestudio.model.${keyId}`
const HISTORY_PAGE_SIZE = 10
const GALLERY_PAGE_SIZE = 16
const POLL_INTERVAL_MS = 1500

const { t } = useI18n()
const appStore = useAppStore()

const studioTabs: readonly StudioTab[] = ['studio', 'history', 'gallery', 'templates']
const activeTab = ref<StudioTab>('studio')

// ---- Key access ----
const keys = ref<ApiKey[]>([])
const keysLoading = ref(true)

// ---- Auto-create key dialog ----
type AutoKeyDialogState = 'closed' | 'choose' | 'none'
const autoKeyDialog = ref<AutoKeyDialogState>('closed')
const eligibleGroups = ref<Group[]>([])
const selectedAutoGroupId = ref<number | null>(null)
const creatingKey = ref(false)
const autoGroupOptions = computed<SelectOption[]>(() =>
  eligibleGroups.value.map((group) => ({ value: group.id, label: group.name }))
)
const usableKeys = computed(() =>
  keys.value.filter((key) => key.status === 'active' && getImageStudioKeyBlockReason(key) === null)
)

// ---- Studio draft state ----
const selectedKeyId = ref<number | null>(null)
const models = ref<string[]>([])
const loadingModels = ref(false)
const showAllModels = ref(false)
const draft = ref<ImageStudioDraft>(createDefaultDraft())
const selectedTemplateId = ref<number | null>(null)
const submitting = ref(false)
const selectedKey = computed(
  () => usableKeys.value.find((key) => key.id === selectedKeyId.value) ?? null
)

const panelMode = ref<'side' | 'bottom'>(readPanelMode())
function readPanelMode(): 'side' | 'bottom' {
  return localStorage.getItem(PANEL_MODE_STORAGE_KEY) === 'bottom' ? 'bottom' : 'side'
}
function setPanelMode(mode: 'side' | 'bottom'): void {
  panelMode.value = mode
  localStorage.setItem(PANEL_MODE_STORAGE_KEY, mode)
}
function layoutButtonClass(active: boolean): string[] {
  return [
    'rounded-lg px-3 py-1.5 text-sm transition-colors',
    active
      ? 'bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:text-primary-300'
      : 'text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-gray-100'
  ]
}

// ---- Jobs state ----
const jobsById = reactive<Record<number, StudioJob>>({})
const studioJobIds = ref<number[]>([])
const focusedJobId = ref<number | null>(null)
const activeJobIds = ref<number[]>([])
let polling = false
let pollTimer: ReturnType<typeof setInterval> | null = null
let destroyed = false

const activeJobs = computed(() =>
  activeJobIds.value
    .map((id) => jobsById[id])
    .filter((job): job is StudioJob => job !== undefined)
)
const focusedJob = computed<StudioJob | null>(() => {
  if (focusedJobId.value === null) return null
  return jobsById[focusedJobId.value] ?? null
})
const focusedAssets = computed<StudioAsset[]>(() => {
  const job = focusedJob.value
  if (!job) return []
  return job.assets.map((asset) => enrichAsset(asset, job))
})

// ---- Asset URLs ----
const assetUrls = reactive<Record<number, string>>({})
const assetBlobs = new Map<number, Blob>()
const pendingAssetIds = new Set<number>()

function enrichAsset(asset: StudioAsset, job?: StudioJob | null): StudioAsset {
  if (!job) return asset
  return {
    ...asset,
    job_prompt: asset.job_prompt || job.prompt,
    job_model: asset.job_model || job.model,
    job_mode: asset.job_mode || job.mode,
    job_params: asset.job_params || job.params,
    job_status: asset.job_status || job.status
  }
}

async function loadAssetUrl(id: number): Promise<string | null> {
  if (assetUrls[id]) return assetUrls[id]
  if (pendingAssetIds.has(id)) return null
  pendingAssetIds.add(id)
  try {
    const blob = await fetchStudioAssetBlob(id)
    if (destroyed) return null
    if (assetUrls[id]) return assetUrls[id]
    const url = URL.createObjectURL(blob)
    assetBlobs.set(id, blob)
    assetUrls[id] = url
    return url
  } catch {
    return null
  } finally {
    pendingAssetIds.delete(id)
  }
}

function ensureAssetUrls(assets: StudioAsset[]): void {
  for (const asset of assets) {
    if (!assetUrls[asset.id] && !pendingAssetIds.has(asset.id)) {
      void loadAssetUrl(asset.id)
    }
  }
}

async function ensureAssetBlob(id: number): Promise<{ blob: Blob; url: string } | null> {
  const cached = assetBlobs.get(id)
  if (cached) {
    let url = assetUrls[id]
    if (!url) {
      url = URL.createObjectURL(cached)
      assetUrls[id] = url
    }
    return { blob: cached, url }
  }
  pendingAssetIds.add(id)
  try {
    const blob = await fetchStudioAssetBlob(id)
    if (destroyed) return null
    const url = URL.createObjectURL(blob)
    assetBlobs.set(id, blob)
    assetUrls[id] = url
    return { blob, url }
  } catch {
    return null
  } finally {
    pendingAssetIds.delete(id)
  }
}

function revokeAssetUrl(id: number): void {
  const url = assetUrls[id]
  if (url) URL.revokeObjectURL(url)
  delete assetUrls[id]
  assetBlobs.delete(id)
}

function revokeAllAssetUrls(): void {
  for (const key of Object.keys(assetUrls)) {
    const url = assetUrls[Number(key)]
    if (url) URL.revokeObjectURL(url)
    delete assetUrls[Number(key)]
  }
  assetBlobs.clear()
}

// ---- Preview ----
const previewAssets = ref<StudioAsset[]>([])
const previewIndex = ref<number | null>(null)
function openPreview(assets: StudioAsset[], index: number): void {
  previewAssets.value = assets
  previewIndex.value = index
  ensureAssetUrls(assets)
}

// ---- History state ----
const historyLoaded = ref(false)
const historyLoading = ref(false)
const historyJobIds = ref<number[]>([])
const historyTotal = ref(0)
const historyPage = ref(1)
const historyPages = ref(1)
const historyStatus = ref('all')
const historyQuery = ref('')
const historyJobs = computed(() =>
  historyJobIds.value
    .map((id) => jobsById[id])
    .filter((job): job is StudioJob => job !== undefined)
)

// ---- Gallery state ----
const galleryLoaded = ref(false)
const galleryLoading = ref(false)
const galleryAssets = ref<StudioAsset[]>([])
const galleryTotal = ref(0)
const galleryPage = ref(1)
const galleryPages = ref(1)
const galleryQuery = ref('')
const galleryQueryInput = ref('')
const galleryOrientation = ref('all')
const galleryModel = ref('')
const orientationOptions = computed<SelectOption[]>(() => [
  { value: 'all', label: t('imageStudio.gallery.filters.allOrientations') },
  { value: 'landscape', label: t('imageStudio.gallery.filters.landscape') },
  { value: 'portrait', label: t('imageStudio.gallery.filters.portrait') },
  { value: 'square', label: t('imageStudio.gallery.filters.square') }
])
const galleryModelOptions = computed<SelectOption[]>(() => {
  const options: SelectOption[] = [{ value: '', label: t('imageStudio.gallery.filters.allModels') }]
  for (const model of filterImageModels(models.value, false)) {
    options.push({ value: model, label: model })
  }
  if (galleryModel.value && !options.some((option) => option.value === galleryModel.value)) {
    options.push({ value: galleryModel.value, label: galleryModel.value })
  }
  return options
})

// ---- Templates state ----
const templates = ref<StudioTemplate[]>([])
const templatesLoading = ref(false)
const templateDialogOpen = ref(false)
const editingTemplate = ref<StudioTemplate | null>(null)
const savingTemplate = ref(false)

function errorMessage(err: unknown): string {
  if (typeof err === 'string' && err.trim()) return err
  if (err && typeof err === 'object') {
    const message = (err as { message?: unknown }).message
    if (typeof message === 'string' && message.trim()) return message
  }
  return t('imageStudio.errors.generic')
}

function addActiveJob(id: number): void {
  if (!activeJobIds.value.includes(id)) {
    activeJobIds.value = [...activeJobIds.value, id]
  }
}

function removeActiveJob(id: number): void {
  if (activeJobIds.value.includes(id)) {
    activeJobIds.value = activeJobIds.value.filter((candidate) => candidate !== id)
  }
}

function storeJob(job: StudioJob): void {
  jobsById[job.id] = job
  if (job.status === 'queued' || job.status === 'running') addActiveJob(job.id)
  else removeActiveJob(job.id)
}

function upsertStudioJobId(id: number): void {
  if (!studioJobIds.value.includes(id)) {
    studioJobIds.value = [id, ...studioJobIds.value]
  }
}

function replaceJobAssets(jobId: number, assets: StudioAsset[]): void {
  const job = jobsById[jobId]
  if (!job) return
  jobsById[jobId] = { ...job, assets }
}

function removeJobsByIds(ids: number[]): void {
  for (const id of ids) {
    const job = jobsById[id]
    if (job) {
      for (const asset of job.assets) revokeAssetUrl(asset.id)
    }
    delete jobsById[id]
    removeActiveJob(id)
  }
  const idSet = new Set(ids)
  studioJobIds.value = studioJobIds.value.filter((id) => !idSet.has(id))
  historyJobIds.value = historyJobIds.value.filter((id) => !idSet.has(id))
  if (focusedJobId.value !== null && idSet.has(focusedJobId.value)) {
    focusedJobId.value = studioJobIds.value[0] ?? null
  }
}

function refreshActiveFromItems(items: StudioJob[]): void {
  for (const job of items) {
    if (job.status === 'queued' || job.status === 'running') addActiveJob(job.id)
    else removeActiveJob(job.id)
  }
}

const refreshAfterJobFinished = async (): Promise<void> => {
  if (historyLoaded.value) await loadHistory(true)
  if (galleryLoaded.value) await loadGallery(true)
}

async function pollActiveJobs(): Promise<void> {
  if (polling) return
  const ids = [...activeJobIds.value]
  if (ids.length === 0) return
  polling = true
  try {
    let finishedAny = false
    for (const id of ids) {
      try {
        const previous = jobsById[id]
        const wasActive = previous?.status === 'queued' || previous?.status === 'running'
        const job = await getStudioJob(id)
        if (destroyed) return
        storeJob(job)
        const terminal = job.status !== 'queued' && job.status !== 'running'
        if (terminal && wasActive) {
          finishedAny = true
          if (job.assets.length > 0) ensureAssetUrls(job.assets)
        }
      } catch {
        // Polling errors are transient; the next tick retries.
      }
    }
    if (finishedAny) await refreshAfterJobFinished()
  } finally {
    polling = false
  }
}

function startPolling(): void {
  if (pollTimer !== null) return
  pollTimer = setInterval(() => void pollActiveJobs(), POLL_INTERVAL_MS)
}

// ---- Key / model loading ----
async function loadKeys(): Promise<boolean> {
  keysLoading.value = true
  try {
    keys.value = await fetchActiveApiKeys()
    return true
  } catch {
    keys.value = []
    appStore.showError(t('imageStudio.errors.generic'))
    return false
  } finally {
    keysLoading.value = false
  }
}

let preparingAutoKeyDialog = false
async function prepareAutoKeyDialog(): Promise<void> {
  if (preparingAutoKeyDialog) return
  preparingAutoKeyDialog = true
  try {
    let groups: Group[]
    try {
      groups = await fetchAvailableGroups()
    } catch {
      appStore.showError(t('imageStudio.errors.generic'))
      return
    }
    eligibleGroups.value = listImageStudioGroups(groups)
    selectedAutoGroupId.value = eligibleGroups.value[0]?.id ?? null
    autoKeyDialog.value = eligibleGroups.value.length > 0 ? 'choose' : 'none'
  } finally {
    preparingAutoKeyDialog = false
  }
}

function closeAutoKeyDialog(): void {
  autoKeyDialog.value = 'closed'
}

async function handleAutoCreate(): Promise<void> {
  if (creatingKey.value) return
  const group = eligibleGroups.value.find((candidate) => candidate.id === selectedAutoGroupId.value)
  if (!group) return
  creatingKey.value = true
  try {
    const key = await createImageStudioKey(group, t('imageStudio.title'))
    appStore.showSuccess(t('imageStudio.autoKey.created'))
    await loadKeys()
    selectedKeyId.value = key.id
    await loadModels()
    autoKeyDialog.value = 'closed'
    await loadStudioJobs()
  } catch (err) {
    appStore.showError(err instanceof Error && err.message ? err.message : t('imageStudio.autoKey.failed'))
  } finally {
    creatingKey.value = false
  }
}

let loadModelsSeq = 0
async function loadModels(): Promise<void> {
  const key = selectedKey.value
  if (!key) return
  const seq = ++loadModelsSeq
  const keyId = key.id
  loadingModels.value = true
  let fetched: string[] = []
  let failed = false
  try {
    const result = await fetchGatewayModels(key.key)
    fetched = Array.isArray(result) ? result : []
  } catch {
    failed = true
  }
  if (seq !== loadModelsSeq || selectedKeyId.value !== keyId) return
  loadingModels.value = false
  if (failed) {
    models.value = []
    appStore.showError(t('imageStudio.model.loadFailed'))
  } else {
    models.value = fetched
  }
  const stored = localStorage.getItem(modelStorageKey(keyId))
  const recognized = filterImageModels(models.value, false)
  const fallback = recognized[0] ?? models.value[0] ?? ''
  const nextModel = stored !== null && models.value.includes(stored) ? stored : fallback
  draft.value = { ...draft.value, model: nextModel }
}

watch(selectedKeyId, (value) => {
  if (value === null) return
  localStorage.setItem(KEY_ID_STORAGE_KEY, String(value))
  void loadModels()
})

watch(
  () => draft.value.model,
  (model) => {
    if (model && selectedKeyId.value !== null) {
      localStorage.setItem(modelStorageKey(selectedKeyId.value), model)
    }
    const normalized = normalizeImageQualityForModel(draft.value.quality, model)
    if (normalized !== draft.value.quality) {
      draft.value = { ...draft.value, quality: normalized }
    }
  }
)

// ---- Jobs loading and actions ----
async function loadStudioJobs(): Promise<void> {
  try {
    const result = await listStudioJobs({ page: 1, page_size: 10 })
    for (const job of result.items) storeJob(job)
    studioJobIds.value = result.items.map((job) => job.id)
    refreshActiveFromItems(result.items)
    if (focusedJobId.value === null || jobsById[focusedJobId.value] === undefined) {
      focusedJobId.value = result.items[0]?.id ?? null
    }
    const focused = focusedJob.value
    if (focused && focused.assets.length > 0) ensureAssetUrls(focused.assets)
  } catch {
    appStore.showError(t('imageStudio.errors.loadFailed'))
  }
}

async function submitDraft(): Promise<void> {
  if (submitting.value) return
  const key = selectedKey.value
  if (!key) {
    appStore.showError(t('imageStudio.emptyKeys.title'))
    return
  }
  if (!draft.value.prompt.trim()) {
    appStore.showError(t('imageStudio.errors.promptRequired'))
    return
  }
  if (!draft.value.model.trim()) {
    appStore.showError(t('imageStudio.errors.modelRequired'))
    return
  }
  if (draft.value.mode === 'edit' && draft.value.inputImages.length === 0) {
    appStore.showError(t('imageStudio.errors.referenceRequired'))
    return
  }
  submitting.value = true
  try {
    const job = await createStudioJob(
      buildStudioJobRequest(draft.value, key.id, selectedTemplateId.value ?? 0)
    )
    storeJob(job)
    upsertStudioJobId(job.id)
    focusedJobId.value = job.id
    activeTab.value = 'studio'
    if (job.status === 'succeeded' && job.assets.length > 0) ensureAssetUrls(job.assets)
    if (job.status === 'succeeded') await refreshAfterJobFinished()
  } catch (err) {
    appStore.showError(errorMessage(err) || t('imageStudio.queue.submitFailed'))
  } finally {
    submitting.value = false
  }
}

async function handleGenerate(): Promise<void> {
  await submitDraft()
}

async function handleCancelJob(job: StudioJob): Promise<void> {
  try {
    const updated = await cancelStudioJob(job.id)
    storeJob(updated)
    appStore.showSuccess(t('imageStudio.queue.cancelSuccess'))
    await refreshAfterJobFinished()
  } catch (err) {
    appStore.showError(errorMessage(err) || t('imageStudio.queue.cancelFailed'))
  }
}

async function loadJobInputImages(job: StudioJob): Promise<string[]> {
  const dataURLs: string[] = []
  for (const input of job.inputs ?? []) {
    const blob = await fetchStudioInputBlob(job.id, input.index)
    dataURLs.push(await blobToStudioDataURL(blob))
  }
  return dataURLs
}

async function applyJobToDraft(job: StudioJob): Promise<void> {
  let inputImages: string[] = []
  if (job.inputs && job.inputs.length > 0) {
    try {
      inputImages = await loadJobInputImages(job)
    } catch {
      appStore.showError(t('imageStudio.errors.reuseInputsFailed'))
    }
  }
  draft.value = buildDraftFromJob(draft.value, job, inputImages)
  if (job.api_key_id && usableKeys.value.some((key) => key.id === job.api_key_id)) {
    selectedKeyId.value = job.api_key_id
  }
  selectedTemplateId.value = null
  activeTab.value = 'studio'
}

async function handleReuseJob(job: StudioJob): Promise<void> {
  await applyJobToDraft(job)
}

async function handleRetryJob(job: StudioJob): Promise<void> {
  await applyJobToDraft(job)
  await submitDraft()
}

function handleFocusJob(job: StudioJob): void {
  storeJob(job)
  upsertStudioJobId(job.id)
  focusedJobId.value = job.id
  activeTab.value = 'studio'
  if (job.assets.length > 0) ensureAssetUrls(job.assets)
}

async function handleDeleteJob(job: StudioJob): Promise<void> {
  if (!window.confirm(t('imageStudio.history.deleteConfirm'))) return
  try {
    await deleteStudioJob(job.id)
    removeJobsByIds([job.id])
    if (historyPage.value > 1 && historyJobIds.value.length === 0) {
      historyPage.value = historyPage.value - 1
    }
    appStore.showSuccess(t('imageStudio.history.deleted'))
    if (historyLoaded.value) await loadHistory(true)
    if (galleryLoaded.value) await loadGallery(true)
  } catch (err) {
    appStore.showError(errorMessage(err) || t('imageStudio.history.deleteFailed'))
  }
}

function findJobForAsset(asset: StudioAsset): StudioJob | null {
  const existing = jobsById[asset.job_id]
  if (existing) return existing
  if (asset.job_prompt || asset.job_model || asset.job_params) {
    return {
      id: asset.job_id,
      api_key_id: 0,
      status: asset.job_status ?? 'succeeded',
      mode: asset.job_mode ?? 'generate',
      model: asset.job_model ?? asset.model ?? '',
      prompt: asset.job_prompt ?? asset.revised_prompt ?? '',
      params: asset.job_params ?? { count: 1 },
      duration_ms: 0,
      created_at: asset.created_at,
      updated_at: asset.created_at,
      assets: [asset]
    }
  }
  return null
}

async function handleAssetReuse(asset: StudioAsset): Promise<void> {
  const job = findJobForAsset(asset)
  if (!job) {
    appStore.showError(t('imageStudio.errors.generic'))
    return
  }
  await applyJobToDraft(job)
}

async function handleDownloadAsset(asset: StudioAsset): Promise<void> {
  const result = await ensureAssetBlob(asset.id)
  if (!result) {
    appStore.showError(t('imageStudio.gallery.downloadFailed'))
    return
  }
  const link = document.createElement('a')
  link.href = result.url
  link.download = `image-studio-${asset.id}.${asset.output_format || 'png'}`
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
}

async function handleCopyAssetPrompt(asset: StudioAsset): Promise<void> {
  const job = findJobForAsset(asset)
  const text = asset.job_prompt || job?.prompt || asset.revised_prompt || ''
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    appStore.showSuccess(t('imageStudio.gallery.copied'))
  } catch {
    appStore.showError(t('imageStudio.gallery.copyFailed'))
  }
}

async function handleCopyAssetImage(asset: StudioAsset): Promise<void> {
  const result = await ensureAssetBlob(asset.id)
  if (!result) {
    appStore.showError(t('imageStudio.gallery.copyFailed'))
    return
  }
  try {
    let target = result.blob
    if (target.type !== 'image/png') {
      const bitmap = await createImageBitmap(target)
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
      const converted = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png')
      )
      if (!converted) throw new Error('canvas.toBlob failed')
      target = converted
    }
    await navigator.clipboard.write([new ClipboardItem({ [target.type]: target })])
    appStore.showSuccess(t('imageStudio.gallery.copied'))
  } catch {
    appStore.showError(t('imageStudio.gallery.copyFailed'))
  }
}

async function handleAssetUseReference(asset: StudioAsset): Promise<void> {
  if (draft.value.inputImages.length >= MAX_STUDIO_REFERENCE_IMAGES) {
    appStore.showError(
      t('imageStudio.references.errors.count', { max: MAX_STUDIO_REFERENCE_IMAGES })
    )
    return
  }
  const result = await ensureAssetBlob(asset.id)
  if (!result) {
    appStore.showError(t('imageStudio.references.errors.invalid'))
    return
  }
  const mimeType = result.blob.type || asset.mime_type
  const validation = validateStudioReferenceBatch(draft.value.inputImages, [
    { size: result.blob.size, type: mimeType }
  ])
  if (validation) {
    const message =
      validation.reason === 'count'
        ? t('imageStudio.references.errors.count', { max: MAX_STUDIO_REFERENCE_IMAGES })
        : validation.reason === 'type'
          ? t('imageStudio.references.errors.type')
          : t('imageStudio.references.errors.size')
    appStore.showError(message)
    return
  }
  try {
    const dataURL = await blobToStudioDataURL(result.blob)
    draft.value = {
      ...draft.value,
      mode: 'edit',
      inputImages: [...draft.value.inputImages, dataURL]
    }
    activeTab.value = 'studio'
  } catch {
    appStore.showError(t('imageStudio.references.errors.invalid'))
  }
}

async function handleDeleteAsset(asset: StudioAsset): Promise<void> {
  if (!window.confirm(t('imageStudio.gallery.deleteConfirm'))) return
  try {
    await deleteStudioAsset(asset.id)
    galleryAssets.value = galleryAssets.value.filter((item) => item.id !== asset.id)
    galleryTotal.value = Math.max(0, galleryTotal.value - 1)
    const job = jobsById[asset.job_id]
    if (job) replaceJobAssets(asset.job_id, job.assets.filter((item) => item.id !== asset.id))
    if (previewAssets.value.some((item) => item.id === asset.id)) {
      previewAssets.value = previewAssets.value.filter((item) => item.id !== asset.id)
      if (previewIndex.value !== null && previewIndex.value >= previewAssets.value.length) {
        previewIndex.value = previewAssets.value.length > 0 ? previewAssets.value.length - 1 : null
      }
    }
    revokeAssetUrl(asset.id)
    appStore.showSuccess(t('imageStudio.gallery.deleted'))
  } catch (err) {
    appStore.showError(errorMessage(err) || t('imageStudio.gallery.deleteFailed'))
  }
}

function handleHistoryPreview(job: StudioJob, assetIndex: number): void {
  const assets = job.assets.map((asset) => enrichAsset(asset, job))
  openPreview(assets, assetIndex)
}

// ---- History ----
async function loadHistory(silent = false): Promise<void> {
  if (!silent) historyLoading.value = true
  try {
    const result = await listStudioJobs({
      page: historyPage.value,
      page_size: HISTORY_PAGE_SIZE,
      status: historyStatus.value === 'all' ? '' : (historyStatus.value as StudioJobStatus),
      q: historyQuery.value
    })
    for (const job of result.items) storeJob(job)
    historyJobIds.value = result.items.map((job) => job.id)
    historyTotal.value = result.total
    historyPage.value = result.page
    historyPages.value = result.pages
    historyLoaded.value = true
    if (result.items.length === 0 && result.total > 0 && result.page > 1 && result.pages < result.page) {
      historyPage.value = Math.max(1, result.pages)
      await loadHistory(silent)
      return
    }
    for (const job of result.items) {
      ensureAssetUrls(job.assets.slice(0, 4))
    }
  } catch {
    if (!silent) appStore.showError(t('imageStudio.history.loadFailed'))
  } finally {
    if (!silent) historyLoading.value = false
  }
}

function setHistoryStatus(value: string): void {
  historyStatus.value = value
  historyPage.value = 1
  void loadHistory()
}

function setHistoryQuery(value: string): void {
  historyQuery.value = value
  historyPage.value = 1
  void loadHistory()
}

function setHistoryPage(page: number): void {
  if (page < 1 || page > historyPages.value) return
  historyPage.value = page
  void loadHistory()
}

// ---- Gallery ----
async function loadGallery(silent = false): Promise<void> {
  if (!silent) galleryLoading.value = true
  try {
    const result = await listStudioAssets({
      page: galleryPage.value,
      page_size: GALLERY_PAGE_SIZE,
      q: galleryQuery.value,
      orientation: galleryOrientation.value === 'all' ? '' : (galleryOrientation.value as 'landscape' | 'portrait' | 'square'),
      model: galleryModel.value
    })
    galleryAssets.value = result.items
    galleryTotal.value = result.total
    galleryPage.value = result.page
    galleryPages.value = result.pages
    galleryLoaded.value = true
    if (result.items.length === 0 && result.total > 0 && result.page > 1 && result.pages < result.page) {
      galleryPage.value = Math.max(1, result.pages)
      await loadGallery(silent)
      return
    }
    ensureAssetUrls(result.items)
  } catch {
    if (!silent) appStore.showError(t('imageStudio.errors.galleryLoadFailed'))
  } finally {
    if (!silent) galleryLoading.value = false
  }
}

function setGalleryQuery(): void {
  const next = galleryQueryInput.value.trim()
  if (next === galleryQuery.value) return
  galleryQuery.value = next
  galleryPage.value = 1
  void loadGallery()
}

function setGalleryOrientation(value: string | number | boolean | null): void {
  galleryOrientation.value = typeof value === 'string' ? value : 'all'
  galleryPage.value = 1
  void loadGallery()
}

function setGalleryModel(value: string | number | boolean | null): void {
  galleryModel.value = typeof value === 'string' ? value : ''
  galleryPage.value = 1
  void loadGallery()
}

function setGalleryPage(page: number): void {
  if (page < 1 || page > galleryPages.value) return
  galleryPage.value = page
  void loadGallery()
}

function openGalleryPicker(): void {
  activeTab.value = 'gallery'
  if (!galleryLoaded.value) void loadGallery()
}

// ---- Templates ----
async function loadTemplates(silent = false): Promise<void> {
  if (!silent) templatesLoading.value = true
  try {
    templates.value = await listStudioTemplates()
  } catch {
    if (!silent) appStore.showError(t('imageStudio.errors.templateLoadFailed'))
  } finally {
    if (!silent) templatesLoading.value = false
  }
}

function openCreateTemplate(): void {
  editingTemplate.value = null
  templateDialogOpen.value = true
}

function openEditTemplate(template: StudioTemplate): void {
  editingTemplate.value = template
  templateDialogOpen.value = true
}

async function handleTemplateSubmit(payload: StudioTemplateInput): Promise<void> {
  if (savingTemplate.value) return
  savingTemplate.value = true
  try {
    if (editingTemplate.value) {
      await updateStudioTemplate(editingTemplate.value.id, payload)
      appStore.showSuccess(t('imageStudio.templates.updated'))
    } else {
      await createStudioTemplate(payload)
      appStore.showSuccess(t('imageStudio.templates.saved'))
    }
    templateDialogOpen.value = false
    await loadTemplates(true)
  } catch (err) {
    appStore.showError(errorMessage(err) || t('imageStudio.templates.saveFailed'))
  } finally {
    savingTemplate.value = false
  }
}

async function handleTemplateDelete(template: StudioTemplate): Promise<void> {
  if (!window.confirm(t('imageStudio.templates.deleteConfirm', { name: template.name }))) return
  try {
    await deleteStudioTemplate(template.id)
    templates.value = templates.value.filter((item) => item.id !== template.id)
    if (selectedTemplateId.value === template.id) selectedTemplateId.value = null
    appStore.showSuccess(t('imageStudio.templates.deleted'))
  } catch (err) {
    appStore.showError(errorMessage(err) || t('imageStudio.templates.saveFailed'))
  }
}

async function handleTemplateDuplicate(template: StudioTemplate): Promise<void> {
  try {
    await createStudioTemplate({
      name: t('imageStudio.templates.duplicateName', { name: template.name }),
      prompt: template.prompt,
      tags: template.tags,
      params: template.params,
      favorite: false
    })
    await loadTemplates(true)
    appStore.showSuccess(t('imageStudio.templates.saved'))
  } catch (err) {
    appStore.showError(errorMessage(err) || t('imageStudio.templates.saveFailed'))
  }
}

async function handleTemplateToggleFavorite(template: StudioTemplate): Promise<void> {
  try {
    const updated = await updateStudioTemplate(template.id, { favorite: !template.favorite })
    templates.value = templates.value.map((item) => (item.id === updated.id ? updated : item))
  } catch (err) {
    appStore.showError(errorMessage(err) || t('imageStudio.templates.saveFailed'))
  }
}

function handleApplyTemplate(template: StudioTemplate): void {
  draft.value = buildDraftFromTemplate(draft.value, template)
  selectedTemplateId.value = template.id
  activeTab.value = 'studio'
  appStore.showSuccess(t('imageStudio.templates.applied'))
}

function handleApplyTemplateById(templateId: number): void {
  if (templateId <= 0) {
    selectedTemplateId.value = null
    return
  }
  const template = templates.value.find((item) => item.id === templateId)
  if (template) handleApplyTemplate(template)
}

function handleApplyStarter(starter: StudioTemplateStarter): void {
  draft.value = draftFromTemplateParams(draft.value, starter.prompt, starter.params)
  selectedTemplateId.value = null
  activeTab.value = 'studio'
}

async function handleSaveStarter(starter: StudioTemplateStarter): Promise<void> {
  try {
    const params: Partial<StudioJobParams> = {
      ...starter.params,
      model: draft.value.model || 'gpt-image-2',
      count: starter.params.count ?? 1
    }
    await createStudioTemplate({
      name: starter.title,
      prompt: starter.prompt,
      tags: [],
      params,
      favorite: false
    })
    await loadTemplates(true)
    appStore.showSuccess(t('imageStudio.templates.starterSaved'))
  } catch (err) {
    appStore.showError(errorMessage(err) || t('imageStudio.templates.saveFailed'))
  }
}

function setTab(tab: StudioTab): void {
  activeTab.value = tab
  if (tab === 'history' && !historyLoaded.value) void loadHistory()
  if (tab === 'gallery' && !galleryLoaded.value) void loadGallery()
  if (tab === 'templates' && templates.value.length === 0) void loadTemplates()
}

onMounted(async () => {
  startPolling()
  const loaded = await loadKeys()
  if (loaded) {
    void loadTemplates()
    if (usableKeys.value.length > 0) {
      const storedRaw = localStorage.getItem(KEY_ID_STORAGE_KEY)
      const storedId = storedRaw !== null ? Number(storedRaw) : Number.NaN
      const restored =
        Number.isInteger(storedId) && usableKeys.value.some((key) => key.id === storedId)
          ? storedId
          : null
      selectedKeyId.value = restored ?? (usableKeys.value[0]?.id ?? null)
      await loadStudioJobs()
    } else {
      void prepareAutoKeyDialog()
    }
  }
})

onBeforeUnmount(() => {
  destroyed = true
  loadModelsSeq += 1
  if (pollTimer !== null) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  revokeAllAssetUrls()
})
</script>
