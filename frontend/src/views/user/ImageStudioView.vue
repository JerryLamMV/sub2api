<template>
  <AppLayout>
    <div class="mx-auto max-w-7xl space-y-6">
      <!-- Page header + 面板布局切换 -->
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
          v-if="!keysLoading && usableKeys.length > 0"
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

      <!-- 没有可用 Key：整页空状态（弹窗被「暂不」关掉后从这里重新打开） -->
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

      <!-- 工作区：宽屏面板在左 / 画廊在右；底部模式面板贴底整行 -->
      <div
        v-else
        class="flex flex-col gap-6 lg:gap-8"
        :class="panelMode === 'bottom' ? '' : 'lg:flex-row'"
      >
        <aside
          class="card space-y-4 p-4 md:p-6"
          :class="panelMode === 'bottom' ? 'lg:order-2 lg:w-full' : 'lg:w-[360px] lg:flex-shrink-0'"
        >
          <ImageStudioControls
            v-model:draft="draft"
            v-model:selected-key-id="selectedKeyId"
            v-model:show-all="showAllModels"
            :keys="keys"
            :models="models"
            :loading-models="loadingModels"
            :running="running"
            :elapsed-seconds="elapsedSeconds"
            :layout="panelMode"
            @generate="handleGenerate()"
            @cancel="handleCancel"
          />
        </aside>
        <section
          class="min-w-0"
          :class="panelMode === 'bottom' ? 'lg:order-1' : 'lg:flex-1'"
        >
          <ImageStudioGallery
            :items="items"
            :selected-ids="selectedIds"
            :preview-index="previewIndex"
            @update:selected-ids="selectedIds = $event"
            @update:preview-index="previewIndex = $event"
            @delete="handleDeleteItem"
            @clear="handleClearGallery"
            @reuse="handleReuse"
            @retry="handleRetry"
            @copy-prompt="handleCopyPrompt"
            @copy-image="handleCopyImage"
          />
        </section>
      </div>

      <ImageStudioPreviewDialog
        :items="items"
        :index="previewIndex"
        @close="previewIndex = null"
        @update:index="previewIndex = $event"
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
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppLayout from '@/components/layout/AppLayout.vue'
import BaseDialog from '@/components/common/BaseDialog.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import Select from '@/components/common/Select.vue'
import type { SelectOption } from '@/components/common/Select.vue'
import ImageStudioControls from '@/components/imageStudio/ImageStudioControls.vue'
import ImageStudioGallery from '@/components/imageStudio/ImageStudioGallery.vue'
import ImageStudioPreviewDialog from '@/components/imageStudio/ImageStudioPreviewDialog.vue'
import type { GalleryItem } from '@/components/imageStudio/ImageStudioGallery.vue'
import {
  createImageStudioKey,
  fetchActiveApiKeys,
  fetchAvailableGroups,
  fetchGatewayModels,
  postImageGeneration,
  ImageStudioGatewayError
} from '@/api/imageStudio'
import {
  dataUrlToBlob,
  fetchImageAsBlob,
  parseImageGenerationResponse
} from '@/utils/imageStudio/response'
import type { ParsedImage } from '@/utils/imageStudio/response'
import { buildImageGenerationPayload, createDefaultDraft } from '@/utils/imageStudio/request'
import { clampImageCount } from '@/utils/imageStudio/specs'
import type { ImageOutputFormat, ImageStudioDraft } from '@/utils/imageStudio/specs'
import { filterImageModels } from '@/utils/imageStudio/models'
import { getImageStudioKeyBlockReason, listImageStudioGroups } from '@/utils/imageStudio/keys'
import { useAppStore } from '@/stores'
import type { ApiKey, Group } from '@/types'

const KEY_ID_STORAGE_KEY = 'imagestudio.key_id'
const PANEL_MODE_STORAGE_KEY = 'imagestudio.panel_mode'
const modelStorageKey = (keyId: number): string => `imagestudio.model.${keyId}`
const MAX_GALLERY_ITEMS = 200

const { t } = useI18n()
const appStore = useAppStore()

// ---- Key 访问（Task 5 行为保持不变）----
const keys = ref<ApiKey[]>([])
const keysLoading = ref(true)

// ---- 自动创建生图 Key 弹窗（2026-12-16 改定）----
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

// ---- 面板状态 ----
const selectedKeyId = ref<number | null>(null)
const models = ref<string[]>([])
const loadingModels = ref(false)
const showAllModels = ref(false)
const draft = ref<ImageStudioDraft>(createDefaultDraft())

// selectedKeyId 只会解析成可用 Key
const selectedKey = computed(
  () => usableKeys.value.find((key) => key.id === selectedKeyId.value) ?? null
)

// ---- 画廊与生成状态机 ----
const items = ref<GalleryItem[]>([])
const selectedIds = ref(new Set<string>())
const previewIndex = ref<number | null>(null)
const running = ref(false)
const elapsedSeconds = ref(0)
let inFlightController: AbortController | null = null
let elapsedTimer: ReturnType<typeof setInterval> | null = null
// 模型列表请求序号：只有最新一次请求的结果才允许生效（卸载时递增以丢弃在途结果）
let loadModelsSeq = 0
// 生成请求代际：卸载后仍在途的远程取图不得再创建对象 URL（否则无人释放）
let generationSeq = 0

// 面板模式只接受 side/bottom，其余回退 side
function readPanelMode(): 'side' | 'bottom' {
  return localStorage.getItem(PANEL_MODE_STORAGE_KEY) === 'bottom' ? 'bottom' : 'side'
}
const panelMode = ref<'side' | 'bottom'>(readPanelMode())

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

// 切换 Key：记住 id（localStorage 只存 id，不存明文），并按新 Key 重新拉模型
watch(selectedKeyId, (value) => {
  if (value === null) return
  localStorage.setItem(KEY_ID_STORAGE_KEY, String(value))
  void loadModels()
})

// 模型名允许持久化（禁止存提示词与 Key 明文）
watch(
  () => draft.value.model,
  (model) => {
    if (!model || selectedKeyId.value === null) return
    localStorage.setItem(modelStorageKey(selectedKeyId.value), model)
  }
)

/** 拉取全部启用 Key。返回是否加载成功（失败时提示一次错误，回退到空状态，不弹自动创建弹窗）。 */
async function loadKeys(): Promise<boolean> {
  keysLoading.value = true
  try {
    keys.value = await fetchActiveApiKeys()
    return true
  } catch {
    // 拉取失败不能卡在加载态：回退到空状态，但要与「真的没有 Key」区分开，提示一次错误。
    keys.value = []
    appStore.showError(t('imageStudio.errors.generic'))
    return false
  } finally {
    keysLoading.value = false
  }
}

/**
 * 取用户可绑定的分组并筛出可用于生图的候选，决定弹窗形态：
 * 有候选 → 'choose'（默认选中第一个）；成功取回但没有候选 → 'none'。
 * 取分组失败 ≠ 「没有候选分组」：只提示错误，弹窗保持关闭（空状态按钮即手动重试）。
 * 进行中的取分组请求未完成前，重复调用直接忽略。
 */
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

/**
 * 确认自动创建：按选中的候选分组建一个 Key（名称用页面标题），
 * 成功后重新拉 Key、选中新 Key、拉模型列表并关闭弹窗；失败保留弹窗并原样提示。
 */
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
  } catch (err) {
    appStore.showError(err instanceof Error && err.message ? err.message : t('imageStudio.autoKey.failed'))
  } finally {
    creatingKey.value = false
  }
}

async function loadModels(): Promise<void> {
  const key = selectedKey.value
  if (!key) return
  // 序号守卫：Key 快速切换时，旧 Key 的响应可能晚到，只有最新一次请求的结果允许生效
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
  // 结果已过期（期间又切换了 Key / 发起了新请求 / 组件已卸载）：整体丢弃
  if (seq !== loadModelsSeq || selectedKeyId.value !== keyId) return
  loadingModels.value = false
  if (failed) {
    models.value = []
    appStore.showError(t('imageStudio.model.loadFailed'))
  } else {
    models.value = fetched
  }
  // 默认模型：优先恢复该 Key 上次的模型（须在列表内），否则取第一个识别出的生图模型
  const stored = localStorage.getItem(modelStorageKey(keyId))
  const recognized = filterImageModels(models.value, false)
  const fallback = recognized[0] ?? models.value[0] ?? ''
  const nextModel = stored !== null && models.value.includes(stored) ? stored : fallback
  draft.value = { ...draft.value, model: nextModel }
}

onMounted(async () => {
  const loaded = await loadKeys()
  if (!loaded) return
  if (usableKeys.value.length > 0) {
    const storedRaw = localStorage.getItem(KEY_ID_STORAGE_KEY)
    const storedId = storedRaw !== null ? Number(storedRaw) : Number.NaN
    const restored =
      Number.isInteger(storedId) && usableKeys.value.some((key) => key.id === storedId)
        ? storedId
        : null
    // ?? null：键上没有数字 id 时保持未选中，避免 undefined 流进 selectedKeyId
    selectedKeyId.value = restored ?? (usableKeys.value[0]?.id ?? null)
  } else {
    // 没有可用 Key：每次进页面弹窗询问一次是否自动创建
    void prepareAutoKeyDialog()
  }
})

function newId(): string {
  return crypto.randomUUID?.() ?? String(Date.now() + Math.random())
}

function makePlaceholder(snapshot: ImageStudioDraft, keyId: number): GalleryItem {
  return {
    id: newId(),
    status: 'pending',
    createdAt: Date.now(),
    durationMs: null,
    draft: { ...snapshot },
    keyId,
    blob: null,
    objectUrl: null,
    remoteUrl: null,
    expiresRisk: false,
    actualSize: null,
    error: null
  }
}

function findById(id: string): GalleryItem | undefined {
  return items.value.find((candidate) => candidate.id === id)
}

function revokeItem(item: GalleryItem): void {
  if (item.objectUrl !== null) {
    URL.revokeObjectURL(item.objectUrl)
    item.objectUrl = null
  }
}

// 上限 200 张，超出从最旧的（数组尾部）丢起并释放对象 URL
function evictOverflow(): void {
  let removed = false
  while (items.value.length > MAX_GALLERY_ITEMS) {
    const [oldest] = items.value.splice(items.value.length - 1, 1)
    if (oldest) {
      revokeItem(oldest)
      selectedIds.value.delete(oldest.id)
      removed = true
    }
  }
  if (removed) selectedIds.value = new Set(selectedIds.value)
}

function generationErrorMessage(err: unknown): string {
  if ((err as { name?: string } | null)?.name === 'AbortError') {
    return t('imageStudio.gallery.cancelConfirm')
  }
  if (err instanceof ImageStudioGatewayError) return err.message
  return err instanceof Error && err.message ? err.message : t('imageStudio.errors.generic')
}

function failBatch(created: GalleryItem[], message: string, startedAt: number): void {
  const durationMs = Date.now() - startedAt
  for (const raw of created) {
    const live = findById(raw.id)
    if (!live) continue
    live.status = 'failed'
    live.error = message
    live.durationMs = durationMs
  }
}

// 单张图转换失败不能拖垮整批：b64/data-url 转换抛错就标该张失败；
// 远程图取不到 Blob 就保留远程地址并标记「链接可能过期」。
// isCurrent：卸载（或新代际开始）后不再创建对象 URL——revoke 已跑过，新建的 URL 将无人释放
async function fillFromParsed(
  live: GalleryItem,
  parsed: ParsedImage,
  outputFormat: ImageOutputFormat,
  durationMs: number,
  isCurrent: () => boolean
): Promise<void> {
  if (!isCurrent()) return
  live.actualSize = parsed.actualSize
  live.durationMs = durationMs
  if (parsed.source === 'b64' || parsed.source === 'data-url') {
    try {
      const blob = dataUrlToBlob(parsed.src)
      live.blob = blob
      live.objectUrl = URL.createObjectURL(blob)
      live.status = 'done'
    } catch (err) {
      live.status = 'failed'
      live.error =
        err instanceof Error && err.message ? err.message : t('imageStudio.errors.generic')
    }
    return
  }
  const mime = outputFormat !== '' ? `image/${outputFormat}` : 'image/png'
  const blob = await fetchImageAsBlob(parsed.src, mime)
  if (!isCurrent()) return
  if (blob) {
    live.blob = blob
    live.objectUrl = URL.createObjectURL(blob)
  } else {
    live.remoteUrl = parsed.src
    live.blob = null
    live.expiresRisk = true
  }
  live.status = 'done'
}

async function fillBatch(
  created: GalleryItem[],
  images: ParsedImage[],
  outputFormat: ImageOutputFormat,
  startedAt: number,
  isCurrent: () => boolean
): Promise<void> {
  const durationMs = Date.now() - startedAt
  let missing = false
  for (let index = 0; index < created.length; index += 1) {
    if (!isCurrent()) return
    const live = findById(created[index].id)
    if (!live) continue
    const parsed = images[index]
    if (!parsed) {
      live.status = 'missing'
      live.durationMs = durationMs
      missing = true
      continue
    }
    await fillFromParsed(live, parsed, outputFormat, durationMs, isCurrent)
  }
  if (missing && isCurrent()) appStore.showInfo(t('imageStudio.gallery.upstreamDidNotReturn'))
}

/**
 * item 为空 = 用当前面板参数发起全新请求；
 * item 非空 = 「重试 / 用这组参数再来一张」：先把该卡片的参数填回面板再生成。
 * 同一时间只跑一个请求，不自动重试。
 */
async function handleGenerate(item?: GalleryItem): Promise<void> {
  if (running.value) return
  if (item) draft.value = { ...item.draft }

  const key = selectedKey.value
  if (!key) {
    appStore.showError(t('imageStudio.errors.generic'))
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

  const snapshot: ImageStudioDraft = { ...draft.value }
  const seq = generationSeq
  const isCurrent = (): boolean => seq === generationSeq
  const created: GalleryItem[] = []
  const total = clampImageCount(snapshot.count)
  for (let index = 0; index < total; index += 1) {
    created.push(makePlaceholder(snapshot, key.id))
  }
  items.value.unshift(...created)
  evictOverflow()

  running.value = true
  elapsedSeconds.value = 0
  const abortController = new AbortController()
  inFlightController = abortController
  const startedAt = Date.now()
  elapsedTimer = setInterval(() => {
    elapsedSeconds.value += 1
  }, 1000)

  try {
    const response = await postImageGeneration(
      key.key,
      buildImageGenerationPayload(snapshot),
      abortController.signal
    )
    const result = parseImageGenerationResponse({
      status: response.status,
      bodyText: response.bodyText,
      requestedOutputFormat: snapshot.outputFormat
    })
    if (result.ok) {
      await fillBatch(created, result.images, snapshot.outputFormat, startedAt, isCurrent)
    } else {
      // 心跳开启时失败也是 200 + {"error":...}：按解析结果展示
      const message =
        result.reason === 'no_images' ? t('imageStudio.errors.noImages') : result.message
      failBatch(created, message, startedAt)
    }
  } catch (err) {
    failBatch(created, generationErrorMessage(err), startedAt)
  } finally {
    if (elapsedTimer !== null) {
      clearInterval(elapsedTimer)
      elapsedTimer = null
    }
    running.value = false
    inFlightController = null
  }
}

function handleCancel(): void {
  // 取消只是本页不再等待；上游可能已经在出图并计费（卡片上会显示这句）。
  inFlightController?.abort()
}

function handleReuse(item: GalleryItem): void {
  void handleGenerate(item)
}

function handleRetry(item: GalleryItem): void {
  void handleGenerate(item)
}

// 删除选中由画廊按 id 逐个 emit delete，这里不需要单独的批量处理器
function handleDeleteItem(id: string): void {
  const index = items.value.findIndex((candidate) => candidate.id === id)
  if (index === -1) return
  const [removed] = items.value.splice(index, 1)
  if (removed) revokeItem(removed)
  selectedIds.value.delete(id)
  selectedIds.value = new Set(selectedIds.value)
}

function handleClearGallery(): void {
  if (!window.confirm(t('imageStudio.gallery.clearAllConfirm'))) return
  for (const item of items.value) revokeItem(item)
  items.value = []
  selectedIds.value = new Set()
  previewIndex.value = null
}

async function handleCopyPrompt(item: GalleryItem): Promise<void> {
  try {
    await navigator.clipboard.writeText(item.draft.prompt)
    appStore.showSuccess(t('imageStudio.gallery.copied'))
  } catch {
    appStore.showError(t('imageStudio.gallery.copyFailed'))
  }
}

async function handleCopyImage(item: GalleryItem): Promise<void> {
  const blob = item.blob
  if (blob === null) return
  try {
    let target = blob
    if (blob.type !== 'image/png') {
      // 非 PNG 先转成 PNG 再写剪贴板
      const bitmap = await createImageBitmap(blob)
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

// 条目被删除后预览下标必须仍然有效：绝不渲染不存在的条目
watch(
  () => items.value.length,
  (length) => {
    if (previewIndex.value === null) return
    if (length === 0) {
      previewIndex.value = null
      return
    }
    if (previewIndex.value >= length) previewIndex.value = length - 1
    if (previewIndex.value < 0) previewIndex.value = null
  }
)

onBeforeUnmount(() => {
  // 丢弃仍在途的模型列表结果；正在进行的远程取图完成后也不得再建对象 URL
  loadModelsSeq += 1
  generationSeq += 1
  inFlightController?.abort()
  inFlightController = null
  if (elapsedTimer !== null) {
    clearInterval(elapsedTimer)
    elapsedTimer = null
  }
  // 画廊只在内存里：离开页面释放所有对象 URL
  for (const item of items.value) revokeItem(item)
})
</script>
