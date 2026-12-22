<script setup lang="ts">
/**
 * 生图工作台（复刻 api.lundong.ai/studio/image 无限画布风格）。
 * 左侧独立 studio 壳；主区为结果面板（全部结果/分类）与底部浮动/侧边编排器；
 * 数据复用 sub2api 现有 image-studio 服务端队列与资产接口。
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import BaseDialog from '@/components/common/BaseDialog.vue'
import Select from '@/components/common/Select.vue'
import type { SelectOption } from '@/components/common/Select.vue'
import StudioShell from '@/components/studio/StudioShell.vue'
import StudioComposer from '@/components/studio/StudioComposer.vue'
import StudioResultsPanel from '@/components/studio/StudioResultsPanel.vue'
import StudioPromptDialog from '@/components/studio/StudioPromptDialog.vue'
import StudioWorkflowDrawer from '@/components/studio/StudioWorkflowDrawer.vue'
import StudioPreviewDialog from '@/components/studio/StudioPreviewDialog.vue'
import StudioIcon from '@/components/studio/StudioIcon.vue'
import ImageStudioTemplateDialog from '@/components/imageStudio/ImageStudioTemplateDialog.vue'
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
  StudioTemplate,
  StudioTemplateInput
} from '@/api/imageStudioServer'
import { buildStudioJobRequest, createDefaultDraft } from '@/utils/imageStudio/request'
import { clampImageCount, normalizeImageQualityForModel } from '@/utils/imageStudio/specs'
import type { ImageStudioDraft } from '@/utils/imageStudio/specs'
import { filterImageModels } from '@/utils/imageStudio/models'
import { getImageStudioKeyBlockReason, listImageStudioGroups } from '@/utils/imageStudio/keys'
import {
  MAX_STUDIO_REFERENCE_IMAGES,
  blobToStudioDataURL,
  validateStudioReferenceBatch
} from '@/utils/imageStudio/references'
import { buildDraftFromJob, buildDraftFromTemplate } from '@/utils/imageStudio/templateApply'
import {
  STUDIO_RESULT_VIEW_MODE_KEY,
  STUDIO_WORKBENCH_LAYOUT_KEY,
  createCategoryId,
  readCategoryStore,
  writeCategoryStore
} from '@/utils/imageStudio/workbench'
import type { StudioCategory } from '@/utils/imageStudio/workbench'
import { useAppStore } from '@/stores'
import type { ApiKey, Group } from '@/types'

const KEY_ID_STORAGE_KEY = 'imagestudio.key_id'
const DEFAULT_MODEL_STORAGE_KEY = 'imagestudio.default_model'
const DEFAULT_COUNT_STORAGE_KEY = 'imagestudio.default_count'
const KNOWN_MODELS_STORAGE_KEY = 'imagestudio.known_models'
const PENDING_PROMPT_KEY = 'imagestudio.pending_prompt'
const PREFERRED_IMAGE_MODEL = 'gpt-image-2.6-flare'
const DEFAULT_MODEL_REV_KEY = 'imagestudio.default_model_rev'
const CURRENT_DEFAULT_MODEL_REV = '2'
const WORKFLOW_BUTTON_POSITION_KEY = 'infinite-canvas:workflow-button-position'
const modelStorageKey = (keyId: number): string => `imagestudio.model.${keyId}`
const POLL_INTERVAL_MS = 1500

const { t } = useI18n()
const appStore = useAppStore()
const route = useRoute()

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

// ---- 布局（底部浮动 / 侧边工作台）----
const layout = ref<'side' | 'bottom'>(readLayout())
function readLayout(): 'side' | 'bottom' {
  const stored =
    localStorage.getItem(STUDIO_WORKBENCH_LAYOUT_KEY) ?? localStorage.getItem('imagestudio.panel_mode')
  return stored === 'bottom' ? 'bottom' : 'side'
}
function setLayout(value: 'side' | 'bottom'): void {
  layout.value = value
  localStorage.setItem(STUDIO_WORKBENCH_LAYOUT_KEY, value)
  localStorage.setItem('imagestudio.panel_mode', value)
}
watch(layout, (value) => {
  localStorage.setItem(STUDIO_WORKBENCH_LAYOUT_KEY, value)
  localStorage.setItem('imagestudio.panel_mode', value)
})

// ---- 结果（资产 + 作业）----
const resultsAssets = ref<StudioAsset[]>([])
const resultsLoading = ref(false)
const resultsLoaded = ref(false)
const viewMode = ref<'all' | 'category'>(
  localStorage.getItem(STUDIO_RESULT_VIEW_MODE_KEY) === 'category' ? 'category' : 'all'
)
const activeCategoryId = ref<string | null>(null)
const selectedIds = ref<Set<number>>(new Set())
watch(viewMode, (mode) => localStorage.setItem(STUDIO_RESULT_VIEW_MODE_KEY, mode))
watch(activeCategoryId, (id) => {
  if (id !== null) {
    if (!categoryStore.categories.some((category) => category.id === id)) activeCategoryId.value = null
  }
})

// ---- 分类（本地持久化）----
const categoryStore = reactive(readCategoryStore())
const persistCategories = (): void => {
  writeCategoryStore({
    categories: categoryStore.categories,
    assignments: categoryStore.assignments
  })
}
const assetCategories = computed<Record<number, string[]>>(() => {
  const out: Record<number, string[]> = {}
  for (const [key, ids] of Object.entries(categoryStore.assignments)) {
    out[Number(key)] = ids
  }
  return out
})

function createCategory(name: string): void {
  const category: StudioCategory = { id: createCategoryId(), name }
  categoryStore.categories.push(category)
  persistCategories()
  appStore.showSuccess(t('imageStudio.categories.created'))
}

function renameCategory(id: string, name: string): void {
  const category = categoryStore.categories.find((item) => item.id === id)
  if (!category) return
  category.name = name
  persistCategories()
  appStore.showSuccess(t('imageStudio.categories.renamed'))
}

function deleteCategory(id: string): void {
  categoryStore.categories = categoryStore.categories.filter((item) => item.id !== id)
  for (const key of Object.keys(categoryStore.assignments)) {
    const next = (categoryStore.assignments[key] || []).filter((catId) => catId !== id)
    if (next.length > 0) categoryStore.assignments[key] = next
    else delete categoryStore.assignments[key]
  }
  if (activeCategoryId.value === id) activeCategoryId.value = null
  persistCategories()
  appStore.showSuccess(t('imageStudio.categories.deleted'))
}

function toggleCategory(assetId: number, categoryId: string): void {
  const key = String(assetId)
  const current = new Set(categoryStore.assignments[key] || [])
  if (current.has(categoryId)) current.delete(categoryId)
  else current.add(categoryId)
  if (current.size > 0) categoryStore.assignments[key] = [...current]
  else delete categoryStore.assignments[key]
  persistCategories()
}

// ---- 作业状态 ----
const jobsById = reactive<Record<number, StudioJob>>({})
const studioJobIds = ref<number[]>([])
const activeJobIds = ref<number[]>([])
let polling = false
let pollTimer: ReturnType<typeof setInterval> | null = null
let clockTimer: ReturnType<typeof setInterval> | null = null
let destroyed = false
const now = ref(Date.now())

const activeJobs = computed(() =>
  activeJobIds.value
    .map((id) => jobsById[id])
    .filter((job): job is StudioJob => job !== undefined)
)
const pendingJobs = computed(() =>
  [...activeJobs.value].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  )
)
const failedJobs = computed(() =>
  studioJobIds.value
    .map((id) => jobsById[id])
    .filter((job): job is StudioJob => job !== undefined)
    .filter(
      (job) =>
        (job.status === 'failed' || job.status === 'canceled') &&
        job.assets.length === 0 &&
        !activeJobIds.value.includes(job.id)
    )
)

// ---- 资产 URL ----
const assetUrls = reactive<Record<number, string>>({})
const assetBlobs = new Map<number, Blob>()
const pendingAssetIds = new Set<number>()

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
  delete categoryStore.assignments[String(id)]
}

function revokeAllAssetUrls(): void {
  for (const key of Object.keys(assetUrls)) {
    const url = assetUrls[Number(key)]
    if (url) URL.revokeObjectURL(url)
    delete assetUrls[Number(key)]
  }
  assetBlobs.clear()
}

// ---- 预览 ----
const previewAssets = ref<StudioAsset[]>([])
const previewIndex = ref<number | null>(null)
function openPreview(payload: { assets: StudioAsset[]; index: number }): void {
  previewAssets.value = payload.assets
  previewIndex.value = payload.index
  ensureAssetUrls(payload.assets)
}

// ---- 模板 / 工作流 ----
const templates = ref<StudioTemplate[]>([])
const templatesLoading = ref(false)
const workflowDrawerOpen = ref(false)
const templateDialogOpen = ref(false)
const editingTemplate = ref<StudioTemplate | null>(null)
const savingTemplate = ref(false)
const promptPickerOpen = ref(false)
const assetPickerOpen = ref(false)
const promptEditorOpen = ref(false)

// ---- 工具函数 ----
function errorMessage(err: unknown): string {
  if (typeof err === 'string' && err.trim()) return err
  if (err && typeof err === 'object') {
    const message = (err as { message?: unknown }).message
    if (typeof message === 'string' && message.trim()) return message
  }
  return t('imageStudio.errors.generic')
}

function addActiveJob(id: number): void {
  if (!activeJobIds.value.includes(id)) activeJobIds.value = [...activeJobIds.value, id]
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
  if (!studioJobIds.value.includes(id)) studioJobIds.value = [id, ...studioJobIds.value]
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
}
function refreshActiveFromItems(items: StudioJob[]): void {
  for (const job of items) {
    if (job.status === 'queued' || job.status === 'running') addActiveJob(job.id)
    else removeActiveJob(job.id)
  }
}

// ---- 数据加载 ----
async function fetchAllAssets(): Promise<StudioAsset[]> {
  const items: StudioAsset[] = []
  for (let page = 1; page <= 10; page += 1) {
    const result = await listStudioAssets({ page, page_size: 100 })
    items.push(...result.items)
    if (
      result.items.length === 0 ||
      items.length >= result.total ||
      page >= result.pages
    ) {
      break
    }
  }
  return items
}

let resultsSeq = 0
async function loadResults(silent = false): Promise<void> {
  const seq = ++resultsSeq
  if (!silent) resultsLoading.value = true
  try {
    const [assets, jobs] = await Promise.all([
      fetchAllAssets(),
      listStudioJobs({ page: 1, page_size: 50 })
    ])
    if (seq !== resultsSeq || destroyed) return
    resultsAssets.value = assets
    for (const job of jobs.items) storeJob(job)
    studioJobIds.value = jobs.items.map((job) => job.id)
    refreshActiveFromItems(jobs.items)
    resultsLoaded.value = true
    ensureAssetUrls(assets)
  } catch {
    if (!silent) appStore.showError(t('imageStudio.errors.loadFailed'))
  } finally {
    if (!silent && seq === resultsSeq) resultsLoading.value = false
  }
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
        if (terminal && wasActive) finishedAny = true
      } catch {
        // 轮询失败是暂时性的，下一个 tick 会重试
      }
    }
    if (finishedAny) await loadResults(true)
  } finally {
    polling = false
  }
}

function startPolling(): void {
  if (pollTimer !== null) return
  pollTimer = setInterval(() => void pollActiveJobs(), POLL_INTERVAL_MS)
  clockTimer = setInterval(() => {
    now.value = Date.now()
  }, 1000)
}

// ---- Key / 模型加载 ----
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
    await loadResults(true)
  } catch (err) {
    appStore.showError(err instanceof Error && err.message ? err.message : t('imageStudio.autoKey.failed'))
  } finally {
    creatingKey.value = false
  }
}

let loadModelsSeq = 0
function pickPreferredModel(list: string[]): string | null {
  if (list.includes(PREFERRED_IMAGE_MODEL)) return PREFERRED_IMAGE_MODEL
  return (
    list.find((model) => model.toLowerCase().startsWith(PREFERRED_IMAGE_MODEL)) ?? null
  )
}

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
    try {
      localStorage.setItem(KNOWN_MODELS_STORAGE_KEY, JSON.stringify(filterImageModels(fetched, false)))
    } catch {
      // ignore
    }
  }
  const defaultModel = localStorage.getItem(DEFAULT_MODEL_STORAGE_KEY)
  const stored = localStorage.getItem(modelStorageKey(keyId))
  const recognized = filterImageModels(models.value, false)
  const preferred = pickPreferredModel(models.value)
  const rev = localStorage.getItem(DEFAULT_MODEL_REV_KEY)
  // 默认模型：显式设置 > 新默认模型 gpt-image-2.6-flare > 本 Key 上次选择 > 第一个识别到的生图模型。
  // rev 用于在升级默认模型后忽略旧版本自动写入的 gpt-image-2，只迁移一次。
  const candidates = [
    defaultModel,
    rev === CURRENT_DEFAULT_MODEL_REV ? stored : null,
    preferred,
    stored
  ].filter((value): value is string =>
    typeof value === 'string' && models.value.includes(value)
  )
  const nextModel = candidates[0] ?? recognized[0] ?? models.value[0] ?? ''
  if (preferred) {
    try {
      localStorage.setItem(DEFAULT_MODEL_REV_KEY, CURRENT_DEFAULT_MODEL_REV)
    } catch {
      // ignore storage failures
    }
  }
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

// ---- 生成 ----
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
    selectedIds.value = new Set()
    if (job.status === 'succeeded') await loadResults(true)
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
    await loadResults(true)
  } catch (err) {
    appStore.showError(errorMessage(err) || t('imageStudio.queue.cancelFailed'))
  }
}

async function handleCancelAll(): Promise<void> {
  const jobs = [...activeJobs.value]
  await Promise.all(jobs.map((job) => cancelStudioJob(job.id).then((updated) => storeJob(updated)).catch(() => null)))
  await loadResults(true)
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
}

async function handleRetryJob(job: StudioJob): Promise<void> {
  await applyJobToDraft(job)
  await submitDraft()
}

async function handleDeleteJob(job: StudioJob): Promise<void> {
  if (!window.confirm(t('imageStudio.history.deleteConfirm'))) return
  try {
    await deleteStudioJob(job.id)
    removeJobsByIds([job.id])
    appStore.showSuccess(t('imageStudio.history.deleted'))
    await loadResults(true)
  } catch (err) {
    appStore.showError(errorMessage(err) || t('imageStudio.history.deleteFailed'))
  }
}

// ---- 资产操作 ----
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
  previewIndex.value = null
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
  appStore.showSuccess(t('imageStudio.gallery.downloadStarted'))
}

async function handleDownloadSelected(ids: number[]): Promise<void> {
  for (const id of ids) {
    const asset = resultsAssets.value.find((item) => item.id === id)
    if (asset) await handleDownloadAsset(asset)
  }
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
    appStore.showSuccess(t('imageStudio.composer.referenceAdded'))
    previewIndex.value = null
    assetPickerOpen.value = false
  } catch {
    appStore.showError(t('imageStudio.references.errors.invalid'))
  }
}

async function deleteAssetById(id: number): Promise<boolean> {
  try {
    await deleteStudioAsset(id)
    const asset = resultsAssets.value.find((item) => item.id === id)
    resultsAssets.value = resultsAssets.value.filter((item) => item.id !== id)
    if (asset) {
      const job = jobsById[asset.job_id]
      if (job) replaceJobAssets(asset.job_id, job.assets.filter((item) => item.id !== id))
    }
    const previewAfter = previewAssets.value.filter((item) => item.id !== id)
    if (previewAfter.length !== previewAssets.value.length) {
      previewAssets.value = previewAfter
      if (previewIndex.value !== null && previewIndex.value >= previewAfter.length) {
        previewIndex.value = previewAfter.length > 0 ? previewAfter.length - 1 : null
      }
    }
    revokeAssetUrl(id)
    persistCategories()
    return true
  } catch {
    return false
  }
}

async function handleDeleteAsset(asset: StudioAsset): Promise<void> {
  if (!window.confirm(t('imageStudio.gallery.deleteConfirm'))) return
  const ok = await deleteAssetById(asset.id)
  if (ok) appStore.showSuccess(t('imageStudio.gallery.deleted'))
  else appStore.showError(t('imageStudio.gallery.deleteFailed'))
}

async function handleDeleteSelected(ids: number[]): Promise<void> {
  let deleted = 0
  for (const id of ids) {
    if (await deleteAssetById(id)) deleted += 1
  }
  selectedIds.value = new Set()
  if (deleted > 0) appStore.showSuccess(t('imageStudio.gallery.deletedCount', { count: deleted }))
  else appStore.showError(t('imageStudio.gallery.deleteFailed'))
}

// ---- 新建会话（清空提示词与参考图）----
function handleNewSession(): void {
  draft.value = {
    ...createDefaultDraft(draft.value.model),
    count: draft.value.count,
    quality: draft.value.quality
  }
  selectedIds.value = new Set()
  selectedTemplateId.value = null
}

// ---- 提示词库 / 我的素材 / 工作流 ----
function openWorkflowDrawer(): void {
  workflowDrawerOpen.value = true
  if (templates.value.length === 0) void loadTemplates()
}

function openPromptPicker(): void {
  promptPickerOpen.value = true
  if (templates.value.length === 0) void loadTemplates()
}

function openAssetPicker(): void {
  assetPickerOpen.value = true
  if (!resultsLoaded.value) void loadResults()
  ensureAssetUrls(resultsAssets.value.slice(0, 80))
}

function handleAiPolish(): void {
  appStore.showInfo(t('imageStudio.composer.aiPolishUnsupported'))
}

function applyPromptTemplate(template: StudioTemplate): void {
  draft.value = buildDraftFromTemplate(draft.value, template)
  selectedTemplateId.value = template.id
  promptPickerOpen.value = false
  workflowDrawerOpen.value = false
  appStore.showSuccess(t('imageStudio.templates.applied'))
}

// ---- 模板管理 ----
async function loadTemplates(silent = false): Promise<void> {
  if (!silent) templatesLoading.value = true
  try {
    templates.value = await listStudioTemplates()
    applyTemplateFromQuery()
  } catch {
    if (!silent) appStore.showError(t('imageStudio.errors.templateLoadFailed'))
  } finally {
    if (!silent) templatesLoading.value = false
  }
}

function applyTemplateFromQuery(): void {
  const raw = route.query?.template
  if (typeof raw !== 'string') return
  const id = Number(raw)
  if (!Number.isInteger(id)) return
  const template = templates.value.find((item) => item.id === id)
  if (!template) return
  draft.value = buildDraftFromTemplate(draft.value, template)
  selectedTemplateId.value = template.id
}

function openCreateTemplate(): void {
  workflowDrawerOpen.value = false
  editingTemplate.value = null
  templateDialogOpen.value = true
}

function openEditTemplate(template: StudioTemplate): void {
  workflowDrawerOpen.value = false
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

// ---- 工作流悬浮按钮（可拖动，位置持久化）----
const workflowBtn = ref<HTMLButtonElement | null>(null)
const workflowPos = ref<{ x: number; y: number } | null>(null)
const workflowDrag = ref<{
  pointerId: number
  startX: number
  startY: number
  originX: number
  originY: number
  moved: boolean
} | null>(null)

function clampWorkflowPos(pos: { x: number; y: number }): { x: number; y: number } {
  const maxX = Math.max(8, window.innerWidth - 128)
  const maxY = Math.max(8, window.innerHeight - 64)
  return {
    x: Math.min(Math.max(8, pos.x), maxX),
    y: Math.min(Math.max(8, pos.y), maxY)
  }
}

function defaultWorkflowPos(): { x: number; y: number } {
  return { x: window.innerWidth - 136, y: Math.round(window.innerHeight / 2) }
}

function loadWorkflowPos(): void {
  try {
    const raw = localStorage.getItem(WORKFLOW_BUTTON_POSITION_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { x?: number; y?: number }
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
        workflowPos.value = clampWorkflowPos({ x: parsed.x, y: parsed.y })
        return
      }
    }
  } catch {
    // ignore
  }
  workflowPos.value = clampWorkflowPos(defaultWorkflowPos())
}

function onWorkflowPointerDown(event: PointerEvent): void {
  if (event.button !== 0) return
  const current = workflowPos.value ?? defaultWorkflowPos()
  workflowDrag.value = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    originX: current.x,
    originY: current.y,
    moved: false
  }
  workflowBtn.value?.setPointerCapture(event.pointerId)
}

function onWorkflowPointerMove(event: PointerEvent): void {
  const drag = workflowDrag.value
  if (!drag || drag.pointerId !== event.pointerId) return
  const dx = event.clientX - drag.startX
  const dy = event.clientY - drag.startY
  if (!drag.moved && Math.hypot(dx, dy) > 4) drag.moved = true
  if (!drag.moved) return
  workflowPos.value = clampWorkflowPos({ x: drag.originX + dx, y: drag.originY + dy })
}

function onWorkflowPointerUp(event: PointerEvent): void {
  const drag = workflowDrag.value
  if (!drag || drag.pointerId !== event.pointerId) return
  workflowBtn.value?.releasePointerCapture(event.pointerId)
  const moved = drag.moved
  workflowDrag.value = null
  if (moved && workflowPos.value) {
    localStorage.setItem(WORKFLOW_BUTTON_POSITION_KEY, JSON.stringify(workflowPos.value))
  }
}

function onWorkflowClick(): void {
  if (workflowDrag.value?.moved) return
  openWorkflowDrawer()
}

function onResize(): void {
  if (workflowPos.value) workflowPos.value = clampWorkflowPos(workflowPos.value)
}

function onDefaultModelEvent(event: Event): void {
  const model = (event as CustomEvent<string>).detail
  if (typeof model === 'string' && model && models.value.includes(model)) {
    draft.value = { ...draft.value, model }
  }
}

// ---- 初始化 ----
onMounted(async () => {
  try {
    const pendingPrompt = sessionStorage.getItem(PENDING_PROMPT_KEY)
    if (pendingPrompt && pendingPrompt.trim()) {
      draft.value = { ...draft.value, prompt: pendingPrompt }
      sessionStorage.removeItem(PENDING_PROMPT_KEY)
    }
  } catch {
    // ignore sessionStorage failures
  }
  const defaultCount = Number(localStorage.getItem(DEFAULT_COUNT_STORAGE_KEY) || '1')
  if (Number.isFinite(defaultCount) && defaultCount > 0) {
    draft.value = { ...draft.value, count: clampImageCount(defaultCount) }
  }
  loadWorkflowPos()
  window.addEventListener('resize', onResize)
  window.addEventListener('studio-default-model', onDefaultModelEvent)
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
      await Promise.all([loadModels(), loadResults()])
    } else {
      void prepareAutoKeyDialog()
    }
  }
})

onBeforeUnmount(() => {
  destroyed = true
  loadModelsSeq += 1
  resultsSeq += 1
  window.removeEventListener('resize', onResize)
  window.removeEventListener('studio-default-model', onDefaultModelEvent)
  if (pollTimer !== null) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  if (clockTimer !== null) {
    clearInterval(clockTimer)
    clockTimer = null
  }
  revokeAllAssetUrls()
})
</script>

<template>
  <StudioShell>
    <div class="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <!-- Key 加载中 -->
      <div v-if="keysLoading" class="flex min-h-0 flex-1 items-center justify-center">
        <div class="h-8 w-8 animate-spin rounded-full border-4 border-stone-200 border-t-stone-600 dark:border-stone-800 dark:border-t-stone-300"></div>
      </div>

      <!-- 没有可用 Key -->
      <div v-else-if="usableKeys.length === 0" class="min-h-0 flex-1 overflow-y-auto p-3">
        <div class="st-scroll flex min-h-[420px] flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-stone-300 bg-[var(--st-card)] p-8 text-center dark:border-stone-700 lg:min-h-full">
          <div class="mb-4 flex size-14 items-center justify-center rounded-2xl border border-stone-200 bg-[var(--st-bg)] text-stone-400 dark:border-stone-800">
            <StudioIcon name="image-plus" :size="26" />
          </div>
          <h2 class="text-lg font-semibold text-stone-900 dark:text-stone-100">
            {{ t('imageStudio.emptyKeys.title') }}
          </h2>
          <p class="mt-2 max-w-md text-sm leading-6 text-stone-500 dark:text-stone-400">
            {{ t('imageStudio.emptyKeys.description') }}
          </p>
          <div class="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              class="st-btn st-btn-primary st-btn-lg"
              data-testid="studio-empty-auto-create"
              @click="prepareAutoKeyDialog()"
            >
              <StudioIcon name="sparkles" :size="15" />
              {{ t('imageStudio.emptyKeys.autoCreate') }}
            </button>
            <RouterLink to="/keys" class="st-btn st-btn-lg">
              {{ t('imageStudio.emptyKeys.goToKeys') }}
            </RouterLink>
          </div>
        </div>
      </div>

      <!-- 工作台 -->
      <template v-else>
        <main
          class="bg-stone-50 text-stone-900 dark:bg-stone-950 dark:text-stone-100"
          :class="
            layout === 'side'
              ? 'grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-[420px_minmax(0,1fr)] lg:overflow-hidden'
              : 'relative flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 lg:overflow-hidden'
          "
        >
          <!-- 侧边工作台布局 -->
          <template v-if="layout === 'side'">
            <StudioComposer
              v-model:draft="draft"
              v-model:selected-key-id="selectedKeyId"
              v-model:show-all="showAllModels"
              layout="side"
              :keys="keys"
              :models="models"
              :loading-models="loadingModels"
              :submitting="submitting"
              :pending-count="pendingJobs.length"
              @generate="handleGenerate"
              @update:layout="setLayout"
              @open-prompt-editor="promptEditorOpen = true"
              @open-prompt-library="openPromptPicker"
              @open-assets="openAssetPicker"
              @pick-gallery="openAssetPicker"
              @ai-polish="handleAiPolish"
            />
            <StudioResultsPanel
              v-model:view-mode="viewMode"
              v-model:active-category-id="activeCategoryId"
              v-model:selected-ids="selectedIds"
              class="min-h-0 flex-1"
              layout="side"
              :assets="resultsAssets"
              :urls="assetUrls"
              :pending-jobs="pendingJobs"
              :failed-jobs="failedJobs"
              :categories="categoryStore.categories"
              :asset-categories="assetCategories"
              :loading="resultsLoading"
              :now="now"
              @new-session="handleNewSession"
              @create-category="createCategory"
              @rename-category="renameCategory"
              @delete-category="deleteCategory"
              @toggle-category="toggleCategory"
              @delete-selected="handleDeleteSelected"
              @download-selected="handleDownloadSelected"
              @download-asset="handleDownloadAsset"
              @delete-asset="handleDeleteAsset"
              @preview="openPreview"
              @copy-prompt="handleCopyAssetPrompt"
              @use-reference="handleAssetUseReference"
              @reuse="handleAssetReuse"
              @cancel-job="handleCancelJob"
              @cancel-all="handleCancelAll"
              @retry-job="handleRetryJob"
              @delete-job="handleDeleteJob"
            />
          </template>

          <!-- 底部浮动布局 -->
          <template v-else>
            <StudioResultsPanel
              v-model:view-mode="viewMode"
              v-model:active-category-id="activeCategoryId"
              v-model:selected-ids="selectedIds"
              layout="bottom"
              :assets="resultsAssets"
              :urls="assetUrls"
              :pending-jobs="pendingJobs"
              :failed-jobs="failedJobs"
              :categories="categoryStore.categories"
              :asset-categories="assetCategories"
              :loading="resultsLoading"
              :now="now"
              @new-session="handleNewSession"
              @create-category="createCategory"
              @rename-category="renameCategory"
              @delete-category="deleteCategory"
              @toggle-category="toggleCategory"
              @delete-selected="handleDeleteSelected"
              @download-selected="handleDownloadSelected"
              @download-asset="handleDownloadAsset"
              @delete-asset="handleDeleteAsset"
              @preview="openPreview"
              @copy-prompt="handleCopyAssetPrompt"
              @use-reference="handleAssetUseReference"
              @reuse="handleAssetReuse"
              @cancel-job="handleCancelJob"
              @cancel-all="handleCancelAll"
              @retry-job="handleRetryJob"
              @delete-job="handleDeleteJob"
            />
            <StudioComposer
              v-model:draft="draft"
              v-model:selected-key-id="selectedKeyId"
              v-model:show-all="showAllModels"
              layout="bottom"
              :keys="keys"
              :models="models"
              :loading-models="loadingModels"
              :submitting="submitting"
              :pending-count="pendingJobs.length"
              @generate="handleGenerate"
              @update:layout="setLayout"
              @open-prompt-editor="promptEditorOpen = true"
              @open-prompt-library="openPromptPicker"
              @open-assets="openAssetPicker"
              @pick-gallery="openAssetPicker"
              @ai-polish="handleAiPolish"
            />
          </template>
        </main>

        <!-- 工作流悬浮按钮 -->
        <button
          ref="workflowBtn"
          type="button"
          class="fixed z-50 inline-flex touch-none select-none items-center gap-2 whitespace-nowrap rounded-full border border-sky-300/70 bg-white/90 px-4 py-3 text-sm font-semibold text-stone-950 shadow-[0_18px_50px_rgba(14,165,233,0.28),0_8px_18px_rgba(0,0,0,0.14)] ring-1 ring-white/70 backdrop-blur-xl transition hover:-translate-y-0.5 hover:border-sky-300 hover:bg-white hover:shadow-[0_22px_64px_rgba(14,165,233,0.36),0_10px_22px_rgba(0,0,0,0.18)] dark:border-sky-400/40 dark:bg-stone-900/90 dark:text-stone-100 dark:ring-white/10 dark:hover:bg-stone-900"
          :style="workflowPos ? { left: `${workflowPos.x}px`, top: `${workflowPos.y}px` } : undefined"
          data-testid="studio-workflow-button"
          @pointerdown="onWorkflowPointerDown"
          @pointermove="onWorkflowPointerMove"
          @pointerup="onWorkflowPointerUp"
          @click="onWorkflowClick"
        >
          <span class="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-sky-400 shadow-[0_0_18px_rgba(56,189,248,0.9)]"></span>
          <StudioIcon name="wand-sparkles" :size="16" class="text-sky-500 dark:text-sky-300" />
          {{ t('imageStudio.workflow.button') }}
        </button>
      </template>

      <!-- 提示词编辑弹窗 -->
      <StudioPromptDialog
        :show="promptEditorOpen"
        :model-value="draft.prompt"
        @close="promptEditorOpen = false"
        @save="(value) => (draft = { ...draft, prompt: value })"
      />

      <!-- 工作流抽屉 -->
      <StudioWorkflowDrawer
        :show="workflowDrawerOpen"
        :templates="templates"
        :loading="templatesLoading"
        @close="workflowDrawerOpen = false"
        @run="applyPromptTemplate"
        @edit="openEditTemplate"
        @duplicate="handleTemplateDuplicate"
        @delete="handleTemplateDelete"
        @create="openCreateTemplate"
      />

      <!-- 模板编辑弹窗 -->
      <ImageStudioTemplateDialog
        :show="templateDialogOpen"
        :template="editingTemplate"
        :models="models"
        :saving="savingTemplate"
        @close="templateDialogOpen = false"
        @submit="handleTemplateSubmit"
      />

      <!-- 提示词库选择 -->
      <Teleport to="body">
        <div v-if="promptPickerOpen" class="studio-app fixed inset-0 z-[85] flex items-center justify-center">
          <div class="absolute inset-0 bg-black/45" @click="promptPickerOpen = false"></div>
          <div class="relative flex max-h-[82vh] w-[min(760px,92vw)] flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl dark:border-stone-800 dark:bg-[#141414]">
            <div class="flex items-center justify-between border-b border-stone-200 px-5 py-3 dark:border-stone-800">
              <h3 class="flex items-center gap-2 text-base font-semibold text-stone-900 dark:text-stone-100">
                <StudioIcon name="book-open" :size="16" />
                {{ t('imageStudio.composer.promptLibrary') }}
              </h3>
              <button
                type="button"
                class="st-btn st-btn-icon st-btn-text"
                :aria-label="t('imageStudio.actions.close')"
                @click="promptPickerOpen = false"
              >
                <StudioIcon name="x" :size="16" />
              </button>
            </div>
            <div class="min-h-0 flex-1 overflow-y-auto p-4">
              <div v-if="templates.length === 0" class="py-10 text-center text-sm text-stone-500">
                {{ t('imageStudio.templates.empty') }}
              </div>
              <div v-else class="grid gap-3 sm:grid-cols-2">
                <button
                  v-for="tpl in templates"
                  :key="tpl.id"
                  type="button"
                  class="flex flex-col gap-2 rounded-lg border border-stone-200 bg-white p-3 text-left transition hover:border-stone-400 dark:border-stone-800 dark:bg-stone-950/60 dark:hover:border-stone-600"
                  @click="applyPromptTemplate(tpl)"
                >
                  <span class="text-sm font-medium text-stone-900 dark:text-stone-100">{{ tpl.name }}</span>
                  <span class="line-clamp-3 text-xs leading-5 text-stone-500 dark:text-stone-400">{{ tpl.prompt }}</span>
                  <span v-if="tpl.tags?.length" class="flex flex-wrap gap-1">
                    <span v-for="tag in tpl.tags" :key="tag" class="st-tag">{{ tag }}</span>
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </Teleport>

      <!-- 我的素材选择 -->
      <Teleport to="body">
        <div v-if="assetPickerOpen" class="studio-app fixed inset-0 z-[85] flex items-center justify-center">
          <div class="absolute inset-0 bg-black/45" @click="assetPickerOpen = false"></div>
          <div class="relative flex max-h-[82vh] w-[min(900px,92vw)] flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl dark:border-stone-800 dark:bg-[#141414]">
            <div class="flex items-center justify-between border-b border-stone-200 px-5 py-3 dark:border-stone-800">
              <h3 class="flex items-center gap-2 text-base font-semibold text-stone-900 dark:text-stone-100">
                <StudioIcon name="images" :size="16" />
                {{ t('imageStudio.composer.myAssets') }}
              </h3>
              <button
                type="button"
                class="st-btn st-btn-icon st-btn-text"
                :aria-label="t('imageStudio.actions.close')"
                @click="assetPickerOpen = false"
              >
                <StudioIcon name="x" :size="16" />
              </button>
            </div>
            <div class="min-h-0 flex-1 overflow-y-auto p-4">
              <div v-if="resultsAssets.length === 0" class="py-10 text-center text-sm text-stone-500">
                {{ t('imageStudio.gallery.noResultsYet') }}
              </div>
              <div v-else class="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5">
                <button
                  v-for="asset in resultsAssets"
                  :key="`pick-${asset.id}`"
                  type="button"
                  class="group relative aspect-square overflow-hidden rounded-lg border border-stone-200 bg-stone-100 dark:border-stone-800 dark:bg-stone-900"
                  :title="asset.job_prompt || ''"
                  @click="handleAssetUseReference(asset)"
                >
                  <img v-if="assetUrls[asset.id]" :src="assetUrls[asset.id]" alt="" class="size-full object-cover transition group-hover:scale-105" />
                  <span v-else class="flex size-full items-center justify-center text-stone-400">
                    <StudioIcon name="loader-circle" :size="18" class="animate-spin" />
                  </span>
                  <span class="absolute inset-0 flex items-center justify-center bg-black/40 text-xs text-white opacity-0 transition group-hover:opacity-100">
                    {{ t('imageStudio.actions.addAsReference') }}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </Teleport>

      <!-- 预览弹窗 -->
      <StudioPreviewDialog
        :assets="previewAssets"
        :urls="assetUrls"
        :index="previewIndex"
        @close="previewIndex = null"
        @update:index="previewIndex = $event"
        @download="handleDownloadAsset"
        @copy-prompt="handleCopyAssetPrompt"
        @use-reference="handleAssetUseReference"
        @reuse="handleAssetReuse"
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
  </StudioShell>
</template>
