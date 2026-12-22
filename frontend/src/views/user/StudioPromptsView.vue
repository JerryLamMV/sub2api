<script setup lang="ts">
/**
 * 「提示词中心」：复刻目标站点 /studio/prompts 的实际提示词库页面。
 * 数据来自前端静态快照 /studio-prompts.json（1591 条最新拉取快照，导出自目标站公开提示词库，
 * 底层数据为 CC0-1.0 的 tigerowo/awesome-gpt-image-2-prompts）。
 * 同时保留「我的模板」入口，继续使用现有 /api/v1/image-studio/templates 接口。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import StudioShell from '@/components/studio/StudioShell.vue'
import StudioIcon from '@/components/studio/StudioIcon.vue'
import ImageStudioTemplateDialog from '@/components/imageStudio/ImageStudioTemplateDialog.vue'
import {
  createStudioTemplate,
  deleteStudioTemplate,
  listStudioTemplates,
  updateStudioTemplate
} from '@/api/imageStudioServer'
import type { StudioTemplate, StudioTemplateInput } from '@/api/imageStudioServer'
import { useAppStore } from '@/stores'

interface PromptItem {
  id: string
  title: string
  prompt: string
  coverUrl: string
  tags: string[]
  scene: string
  featuredRank: number | null
  githubUrl: string
  sourceAuthor: string
  sourceLicense: string
  createdAt: string
  updatedAt: string
}

interface PromptDataset {
  fetchedAt: string
  source: string
  license: string
  total: number
  categories: string[]
  tags: string[]
  scenes: string[]
  items: PromptItem[]
}

const PAGE_SIZE = 24
const PENDING_PROMPT_KEY = 'imagestudio.pending_prompt'

const { t } = useI18n()
const router = useRouter()
const appStore = useAppStore()

// ---- 公共提示词库 ----
const dataset = ref<PromptDataset | null>(null)
const loading = ref(true)
const loadFailed = ref(false)
const search = ref('')
const activeScene = ref('')
const activeTag = ref('')
const sort = ref<'recommended' | 'latest'>('recommended')
const visibleCount = ref(PAGE_SIZE)
const brokenCovers = ref<Set<string>>(new Set())

const sceneOptions = computed(() => dataset.value?.scenes?.filter(Boolean) ?? [])
const tagOptions = computed(() => dataset.value?.tags?.filter(Boolean) ?? [])

const filtered = computed<PromptItem[]>(() => {
  const source = dataset.value?.items ?? []
  const q = search.value.trim().toLowerCase()
  const items = source.filter((item) => {
    if (activeScene.value && item.scene !== activeScene.value) return false
    if (activeTag.value && !(item.tags || []).includes(activeTag.value)) return false
    if (!q) return true
    return (
      item.title.toLowerCase().includes(q) ||
      item.prompt.toLowerCase().includes(q) ||
      item.scene.toLowerCase().includes(q) ||
      (item.tags || []).some((tag) => tag.toLowerCase().includes(q))
    )
  })
  if (sort.value === 'latest') {
    return [...items].sort((a, b) => {
      const ta = new Date(a.updatedAt || a.createdAt || 0).getTime()
      const tb = new Date(b.updatedAt || b.createdAt || 0).getTime()
      return tb - ta
    })
  }
  return items
})

const visibleItems = computed(() => filtered.value.slice(0, visibleCount.value))
const remainingCount = computed(() => Math.max(0, filtered.value.length - visibleItems.value.length))

watch([search, activeScene, activeTag, sort], () => {
  visibleCount.value = PAGE_SIZE
})

async function loadPrompts(): Promise<void> {
  loading.value = true
  loadFailed.value = false
  try {
    const base = import.meta.env.BASE_URL || '/'
    const response = await fetch(`${base}studio-prompts.json`, { cache: 'force-cache' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const data = (await response.json()) as PromptDataset
    dataset.value = data
  } catch {
    loadFailed.value = true
    dataset.value = null
  } finally {
    loading.value = false
  }
}

function loadMore(): void {
  visibleCount.value += PAGE_SIZE
}

function formatDate(value: string): string {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`
}

function onCoverError(id: string): void {
  const next = new Set(brokenCovers.value)
  next.add(id)
  brokenCovers.value = next
}

async function copyPrompt(item: PromptItem): Promise<void> {
  try {
    await navigator.clipboard.writeText(item.prompt)
    appStore.showSuccess(t('imageStudio.prompts.copied'))
  } catch {
    appStore.showError(t('imageStudio.prompts.copyFailed'))
  }
}

function usePrompt(item: PromptItem): void {
  try {
    sessionStorage.setItem(PENDING_PROMPT_KEY, item.prompt)
  } catch {
    // ignore storage failures
  }
  void router.push('/studio/image')
}

// ---- 我的模板（保持原有个人模板能力）----
const templatesModalOpen = ref(false)
const templates = ref<StudioTemplate[]>([])
const templatesLoading = ref(false)
const templatesLoaded = ref(false)
const templateDialogOpen = ref(false)
const editingTemplate = ref<StudioTemplate | null>(null)
const savingTemplate = ref(false)

const knownModels = computed<string[]>(() => {
  try {
    const raw = localStorage.getItem('imagestudio.known_models')
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
})

function errorMessage(err: unknown): string {
  if (err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message
  }
  return t('imageStudio.templates.saveFailed')
}

async function loadTemplates(): Promise<void> {
  templatesLoading.value = true
  try {
    templates.value = await listStudioTemplates()
    templatesLoaded.value = true
  } catch {
    appStore.showError(t('imageStudio.errors.templateLoadFailed'))
  } finally {
    templatesLoading.value = false
  }
}

function openTemplatesModal(): void {
  templatesModalOpen.value = true
  if (!templatesLoaded.value) void loadTemplates()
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
    await loadTemplates()
  } catch (err) {
    appStore.showError(errorMessage(err))
  } finally {
    savingTemplate.value = false
  }
}

async function handleTemplateDelete(template: StudioTemplate): Promise<void> {
  if (!window.confirm(t('imageStudio.templates.deleteConfirm', { name: template.name }))) return
  try {
    await deleteStudioTemplate(template.id)
    templates.value = templates.value.filter((item) => item.id !== template.id)
    appStore.showSuccess(t('imageStudio.templates.deleted'))
  } catch (err) {
    appStore.showError(errorMessage(err))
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
    await loadTemplates()
    appStore.showSuccess(t('imageStudio.templates.saved'))
  } catch (err) {
    appStore.showError(errorMessage(err))
  }
}

function applyTemplate(template: StudioTemplate): void {
  templatesModalOpen.value = false
  void router.push({ path: '/studio/image', query: { template: String(template.id) } })
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && templatesModalOpen.value) templatesModalOpen.value = false
}

onMounted(() => {
  void loadPrompts()
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <StudioShell>
    <main class="min-h-0 flex-1 overflow-y-auto bg-[var(--st-bg)]">
      <div
        class="min-h-full bg-[radial-gradient(#e7e5e4_1px,transparent_1px)] px-4 py-6 [background-size:16px_16px] dark:bg-[radial-gradient(rgba(245,245,244,.12)_1px,transparent_1px)] sm:px-8 lg:px-12"
      >
        <div class="mx-auto w-full max-w-[1240px]">
          <div class="mb-5 flex items-start justify-between gap-4">
            <div>
              <h1 class="text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100">
                {{ t('imageStudio.prompts.title') }}
              </h1>
            </div>
            <button
              type="button"
              class="st-btn st-btn-primary h-9 !rounded-lg px-3"
              data-testid="studio-open-templates"
              @click="openTemplatesModal"
            >
              <StudioIcon name="file-text" :size="14" />
              {{ t('imageStudio.prompts.myTemplates') }}
            </button>
          </div>

          <div class="relative mb-5 max-w-2xl">
            <span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400">
              <StudioIcon name="search" :size="15" />
            </span>
            <input
              v-model="search"
              type="search"
              class="st-input !h-11 !rounded-lg !border-stone-300 !pl-9 dark:!border-stone-700"
              :placeholder="t('imageStudio.prompts.searchPlaceholder')"
              :aria-label="t('imageStudio.prompts.searchPlaceholder')"
              data-testid="studio-prompts-search"
            />
          </div>

          <!-- 分类 / 标签筛选 -->
          <div class="space-y-2.5 border-b border-stone-200 pb-5 dark:border-stone-800">
            <div class="flex items-start gap-3">
              <span class="mt-1.5 w-10 shrink-0 text-xs text-stone-500 dark:text-stone-400">
                {{ t('imageStudio.prompts.categories') }}
              </span>
              <div class="flex min-w-0 flex-wrap items-center gap-1">
                <button
                  type="button"
                  class="rounded-md px-2.5 py-1 text-sm transition"
                  :class="activeScene === ''
                    ? 'bg-stone-900 font-medium text-white dark:bg-stone-100 dark:text-stone-900'
                    : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100'"
                  @click="activeScene = ''"
                >
                  {{ t('imageStudio.prompts.all') }}
                </button>
                <button
                  v-for="scene in sceneOptions"
                  :key="scene"
                  type="button"
                  class="rounded-md px-2.5 py-1 text-sm transition"
                  :class="activeScene === scene
                    ? 'bg-stone-900 font-medium text-white dark:bg-stone-100 dark:text-stone-900'
                    : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100'"
                  @click="activeScene = activeScene === scene ? '' : scene"
                >
                  {{ scene }}
                </button>
              </div>
            </div>
            <div class="flex items-start gap-3">
              <span class="mt-1.5 w-10 shrink-0 text-xs text-stone-500 dark:text-stone-400">
                {{ t('imageStudio.prompts.tags') }}
              </span>
              <div class="flex min-w-0 flex-wrap items-center gap-1">
                <button
                  type="button"
                  class="rounded-md px-2.5 py-1 text-sm transition"
                  :class="activeTag === ''
                    ? 'bg-stone-900 font-medium text-white dark:bg-stone-100 dark:text-stone-900'
                    : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100'"
                  @click="activeTag = ''"
                >
                  {{ t('imageStudio.prompts.all') }}
                </button>
                <button
                  v-for="tag in tagOptions"
                  :key="tag"
                  type="button"
                  class="rounded-md px-2 py-1 text-[13px] transition"
                  :class="activeTag === tag
                    ? 'bg-stone-900 font-medium text-white dark:bg-stone-100 dark:text-stone-900'
                    : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100'"
                  @click="activeTag = activeTag === tag ? '' : tag"
                >
                  {{ tag }}
                </button>
              </div>
            </div>
          </div>

          <!-- 列表头 -->
          <div class="mb-4 mt-5 flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2 text-sm text-stone-600 dark:text-stone-300">
              <span class="font-medium text-stone-900 dark:text-stone-100">
                {{ t('imageStudio.prompts.heading') }}
              </span>
              <span class="text-xs text-stone-500 dark:text-stone-400">
                {{ t('imageStudio.prompts.count', { count: filtered.length }) }}
              </span>
            </div>
            <div class="st-segment w-36">
              <button
                type="button"
                class="st-segment-item"
                :class="{ 'is-active': sort === 'recommended' }"
                @click="sort = 'recommended'"
              >
                {{ t('imageStudio.prompts.sortRecommended') }}
              </button>
              <button
                type="button"
                class="st-segment-item"
                :class="{ 'is-active': sort === 'latest' }"
                @click="sort = 'latest'"
              >
                {{ t('imageStudio.prompts.sortLatest') }}
              </button>
            </div>
          </div>

          <!-- 加载中 / 失败 -->
          <div v-if="loading" class="flex flex-col items-center justify-center gap-2 py-24 text-sm text-stone-500 dark:text-stone-400">
            <StudioIcon name="loader-circle" :size="22" class="animate-spin" />
            {{ t('imageStudio.prompts.loading') }}
          </div>
          <div
            v-else-if="loadFailed"
            class="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-stone-300 py-24 text-sm text-stone-500 dark:border-stone-700 dark:text-stone-400"
          >
            <StudioIcon name="circle-alert" :size="28" class="text-stone-400" />
            <span>{{ t('imageStudio.prompts.loadFailed') }}</span>
            <button type="button" class="st-btn st-btn-sm" @click="loadPrompts">
              <StudioIcon name="refresh-cw" :size="13" />
              {{ t('imageStudio.prompts.retry') }}
            </button>
          </div>
          <div
            v-else-if="filtered.length === 0"
            class="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-stone-300 py-24 text-sm text-stone-500 dark:border-stone-700 dark:text-stone-400"
          >
            <StudioIcon name="search" :size="26" class="text-stone-400" />
            <span>{{ t('imageStudio.prompts.empty') }}</span>
          </div>

          <!-- 卡片瀑布流 -->
          <div v-else class="columns-1 gap-4 sm:columns-2 lg:columns-3 xl:columns-4">
            <article
              v-for="item in visibleItems"
              :key="item.id"
              class="mb-5 break-inside-avoid"
              data-testid="studio-public-prompt-card"
            >
              <div class="overflow-hidden rounded-md bg-stone-100 dark:bg-stone-900">
                <img
                  v-if="item.coverUrl && !brokenCovers.has(item.id)"
                  :src="item.coverUrl"
                  :alt="item.title"
                  class="block max-h-[520px] w-full object-cover transition duration-300 hover:scale-[1.02]"
                  loading="lazy"
                  decoding="async"
                  referrerpolicy="no-referrer"
                  @error="onCoverError(item.id)"
                />
                <div
                  v-else
                  class="flex aspect-[4/5] w-full items-center justify-center text-stone-400"
                >
                  <StudioIcon name="image" :size="34" />
                </div>
              </div>
              <div class="px-1 pt-2.5">
                <div class="flex items-start justify-between gap-2">
                  <h3 class="min-w-0 flex-1 truncate text-sm font-semibold text-stone-900 dark:text-stone-100" :title="item.title">
                    {{ item.title }}
                  </h3>
                  <span class="shrink-0 text-[11px] text-stone-400">
                    {{ formatDate(item.updatedAt || item.createdAt) }}
                  </span>
                </div>
                <p class="mt-1.5 line-clamp-3 whitespace-pre-wrap break-words text-[13px] leading-5 text-stone-600 dark:text-stone-300" :title="item.prompt">
                  {{ item.prompt }}
                </p>
                <div class="mt-2 flex flex-wrap gap-1">
                  <span
                    v-for="tag in (item.tags || []).slice(0, 3)"
                    :key="tag"
                    class="rounded border border-stone-200 px-1.5 py-0.5 text-[11px] text-stone-600 dark:border-stone-700 dark:text-stone-300"
                  >
                    {{ tag }}
                  </span>
                </div>
                <div class="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    class="st-btn st-btn-sm h-7 !rounded-md !px-2 text-xs"
                    data-testid="studio-public-prompt-copy"
                    @click="copyPrompt(item)"
                  >
                    <StudioIcon name="copy" :size="12" />
                    {{ t('imageStudio.prompts.copy') }}
                  </button>
                  <button
                    type="button"
                    class="st-btn st-btn-sm h-7 !rounded-md !px-2 text-xs"
                    data-testid="studio-public-prompt-use"
                    @click="usePrompt(item)"
                  >
                    <StudioIcon name="sparkles" :size="12" />
                    {{ t('imageStudio.prompts.use') }}
                  </button>
                </div>
              </div>
            </article>
          </div>

          <div v-if="!loading && !loadFailed && remainingCount > 0" class="flex justify-center py-4">
            <button
              type="button"
              class="st-btn st-btn-sm"
              data-testid="studio-prompts-load-more"
              @click="loadMore"
            >
              <StudioIcon name="chevron-down" :size="13" />
              {{ t('imageStudio.prompts.loadMore', { count: remainingCount }) }}
            </button>
          </div>

          <p v-if="!loading && !loadFailed && dataset" class="pb-6 pt-2 text-center text-[11px] text-stone-400">
            {{ t('imageStudio.prompts.sourceNote', { count: dataset.total }) }}
          </p>
        </div>
      </div>

      <!-- 我的模板弹窗 -->
      <Teleport to="body">
        <div v-if="templatesModalOpen" class="studio-app fixed inset-0 z-[85] flex items-center justify-center">
          <div class="absolute inset-0 bg-black/45" @click="templatesModalOpen = false"></div>
          <div
            class="relative flex max-h-[84vh] w-[min(920px,92vw)] flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl dark:border-stone-800 dark:bg-[#141414]"
            data-testid="studio-templates-modal"
          >
            <div class="flex shrink-0 items-center justify-between gap-3 border-b border-stone-200 px-5 py-3 dark:border-stone-800">
              <h3 class="flex items-center gap-2 text-base font-semibold text-stone-900 dark:text-stone-100">
                <StudioIcon name="file-text" :size="16" />
                {{ t('imageStudio.prompts.myTemplates') }}
              </h3>
              <div class="flex items-center gap-2">
                <button
                  type="button"
                  class="st-btn st-btn-sm st-btn-primary"
                  data-testid="studio-template-new"
                  @click="openCreateTemplate"
                >
                  <StudioIcon name="plus" :size="13" />
                  {{ t('imageStudio.templates.newTemplate') }}
                </button>
                <button
                  type="button"
                  class="st-btn st-btn-icon st-btn-text"
                  :aria-label="t('imageStudio.actions.close')"
                  @click="templatesModalOpen = false"
                >
                  <StudioIcon name="x" :size="16" />
                </button>
              </div>
            </div>
            <div class="min-h-0 flex-1 overflow-y-auto p-4">
              <div v-if="templatesLoading && templates.length === 0" class="flex items-center justify-center gap-2 py-12 text-sm text-stone-500">
                <StudioIcon name="loader-circle" :size="18" class="animate-spin" />
                {{ t('imageStudio.gallery.loading') }}
              </div>
              <div v-else-if="templates.length === 0" class="flex flex-col items-center justify-center gap-2 py-12 text-sm text-stone-500">
                <StudioIcon name="file-text" :size="30" class="text-stone-400" />
                {{ t('imageStudio.prompts.templatesEmpty') }}
              </div>
              <div v-else class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <article
                  v-for="tpl in templates"
                  :key="tpl.id"
                  class="flex flex-col rounded-lg border border-stone-200 bg-[var(--st-bg)] p-3 dark:border-stone-800"
                  data-testid="studio-template-card"
                >
                  <div class="flex items-start justify-between gap-2">
                    <h4 class="min-w-0 flex-1 text-sm font-semibold text-stone-900 dark:text-stone-100">{{ tpl.name }}</h4>
                    <div class="flex shrink-0 gap-1">
                      <button
                        type="button"
                        class="st-btn st-btn-icon st-btn-sm"
                        :title="t('imageStudio.actions.edit')"
                        @click="openEditTemplate(tpl)"
                      >
                        <StudioIcon name="pen-line" :size="13" />
                      </button>
                      <button
                        type="button"
                        class="st-btn st-btn-icon st-btn-sm"
                        :title="t('imageStudio.templates.duplicate')"
                        @click="handleTemplateDuplicate(tpl)"
                      >
                        <StudioIcon name="copy" :size="13" />
                      </button>
                      <button
                        type="button"
                        class="st-btn st-btn-icon st-btn-sm st-btn-dangerous"
                        :title="t('imageStudio.actions.delete')"
                        @click="handleTemplateDelete(tpl)"
                      >
                        <StudioIcon name="trash-2" :size="13" />
                      </button>
                    </div>
                  </div>
                  <p class="mt-2 line-clamp-4 whitespace-pre-wrap break-words rounded-md bg-stone-50 p-2 text-xs leading-5 text-stone-600 dark:bg-stone-900 dark:text-stone-300">
                    {{ tpl.prompt }}
                  </p>
                  <div class="mt-auto flex items-center justify-between gap-2 pt-3">
                    <div class="flex min-w-0 flex-wrap gap-1">
                      <span v-for="tag in tpl.tags || []" :key="tag" class="st-tag">{{ tag }}</span>
                    </div>
                    <button
                      type="button"
                      class="st-btn st-btn-sm st-btn-primary shrink-0"
                      data-testid="studio-template-apply"
                      @click="applyTemplate(tpl)"
                    >
                      <StudioIcon name="play" :size="12" />
                      {{ t('imageStudio.prompts.use') }}
                    </button>
                  </div>
                </article>
              </div>
            </div>
          </div>
        </div>
      </Teleport>

      <ImageStudioTemplateDialog
        :show="templateDialogOpen"
        :template="editingTemplate"
        :models="knownModels"
        :saving="savingTemplate"
        @close="templateDialogOpen = false"
        @submit="handleTemplateSubmit"
      />
    </main>
  </StudioShell>
</template>
