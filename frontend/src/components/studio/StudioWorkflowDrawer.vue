<script setup lang="ts">
/**
 * 「创作工作流」右侧抽屉：把现有提示词模板库包装成目标站点的工作流卡片列表。
 */
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import StudioIcon from './StudioIcon.vue'
import type { StudioTemplate } from '@/api/imageStudioServer'

const props = defineProps<{
  show: boolean
  templates: StudioTemplate[]
  loading?: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'run', template: StudioTemplate): void
  (e: 'edit', template: StudioTemplate): void
  (e: 'duplicate', template: StudioTemplate): void
  (e: 'delete', template: StudioTemplate): void
  (e: 'create'): void
}>()

const { t } = useI18n()
const query = ref('')
const activeTag = ref('')

watch(
  () => props.show,
  (visible) => {
    if (visible) {
      query.value = ''
      activeTag.value = ''
    }
  }
)

const allTags = computed(() => {
  const set = new Set<string>()
  for (const tpl of props.templates) for (const tag of tpl.tags || []) set.add(tag)
  return [...set]
})

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  return props.templates.filter((tpl) => {
    if (activeTag.value && !(tpl.tags || []).includes(activeTag.value)) return false
    if (!q) return true
    return (
      tpl.name.toLowerCase().includes(q) ||
      tpl.prompt.toLowerCase().includes(q) ||
      (tpl.tags || []).some((tag) => tag.toLowerCase().includes(q))
    )
  })
})

function variableCount(prompt: string): number {
  return (prompt.match(/\{\{[^}]+\}\}/g) || []).length
}

function templateMode(tpl: StudioTemplate): string {
  const count = Number(tpl.params?.count || 1)
  return count > 1
    ? t('imageStudio.workflow.modeMulti')
    : t('imageStudio.workflow.modeSingle')
}

function formatCreated(value: string): string {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(
    d.getHours()
  ).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="studio-app fixed inset-0 z-[80]">
      <div class="absolute inset-0 bg-black/45" @click="emit('close')"></div>
      <aside
        class="absolute inset-y-0 right-0 flex w-[min(1120px,92vw)] flex-col border-l border-stone-200 bg-white shadow-2xl dark:border-stone-800 dark:bg-[#141414]"
        data-testid="studio-workflow-drawer"
      >
        <div class="flex shrink-0 items-center gap-2 border-b border-stone-200 px-4 py-3 dark:border-stone-800">
          <button
            type="button"
            class="inline-flex size-8 items-center justify-center rounded-md text-stone-500 transition hover:bg-stone-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800"
            :aria-label="t('imageStudio.actions.close')"
            @click="emit('close')"
          >
            <StudioIcon name="x" :size="16" />
          </button>
          <h3 class="text-base font-semibold text-stone-900 dark:text-stone-100">
            {{ t('imageStudio.workflow.title') }}
          </h3>
        </div>

        <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <div class="mb-4 flex flex-wrap items-start justify-between gap-4">
            <div class="min-w-0">
              <div class="flex items-center gap-2 text-base font-semibold text-stone-900 dark:text-stone-100">
                <StudioIcon name="wand-sparkles" :size="16" />
                {{ t('imageStudio.workflow.title') }}
              </div>
              <p class="mt-1 text-xs text-stone-500 dark:text-stone-400">
                {{ t('imageStudio.workflow.description') }}
              </p>
            </div>
            <div class="flex min-w-0 flex-1 flex-col items-stretch gap-2 sm:max-w-md">
              <select
                v-model="activeTag"
                class="h-9 w-full rounded-md border border-stone-200 bg-white px-3 text-sm text-stone-700 outline-none dark:border-stone-800 dark:bg-stone-900 dark:text-stone-200"
                :aria-label="t('imageStudio.workflow.allCategories')"
              >
                <option value="">{{ t('imageStudio.workflow.allCategories') }}</option>
                <option v-for="tag in allTags" :key="tag" :value="tag">{{ tag }}</option>
              </select>
              <input
                v-model="query"
                type="search"
                class="h-9 w-full rounded-md border border-stone-200 bg-white px-3 text-sm text-stone-900 outline-none placeholder:text-stone-400 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-100"
                :placeholder="t('imageStudio.workflow.searchPlaceholder')"
                :aria-label="t('imageStudio.workflow.searchPlaceholder')"
              />
              <div class="flex flex-wrap gap-2">
                <button type="button" class="st-btn" @click="emit('create')">
                  <StudioIcon name="sparkles" :size="14" />
                  {{ t('imageStudio.workflow.aiCreate') }}
                </button>
                <button type="button" class="st-btn" @click="emit('create')">
                  <StudioIcon name="images" :size="14" />
                  {{ t('imageStudio.workflow.newMulti') }}
                </button>
                <button type="button" class="st-btn st-btn-primary" @click="emit('create')">
                  <StudioIcon name="plus" :size="14" />
                  {{ t('imageStudio.workflow.newWorkflow') }}
                </button>
              </div>
            </div>
          </div>

          <div v-if="loading && templates.length === 0" class="flex items-center justify-center py-16 text-sm text-stone-500">
            <StudioIcon name="loader-circle" :size="18" class="mr-2 animate-spin" />
            {{ t('imageStudio.gallery.loading') }}
          </div>
          <div
            v-else-if="filtered.length === 0"
            class="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-stone-300 py-16 text-sm text-stone-500 dark:border-stone-700"
          >
            <StudioIcon name="wand-sparkles" :size="28" class="text-stone-400" />
            {{ templates.length === 0 ? t('imageStudio.workflow.empty') : t('imageStudio.history.filteredEmpty') }}
          </div>
          <div v-else class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <article
              v-for="tpl in filtered"
              :key="tpl.id"
              class="flex flex-col rounded-lg border border-stone-200 bg-white p-4 shadow-sm dark:border-stone-800 dark:bg-stone-950/60"
            >
              <div class="flex items-start justify-between gap-2">
                <h4 class="min-w-0 flex-1 text-sm font-semibold text-stone-900 dark:text-stone-100">
                  {{ tpl.name }}
                </h4>
                <button
                  type="button"
                  class="st-btn st-btn-sm st-btn-primary shrink-0"
                  data-testid="studio-workflow-run"
                  @click="emit('run', tpl)"
                >
                  <StudioIcon name="play" :size="12" />
                  {{ t('imageStudio.workflow.run') }}
                </button>
              </div>
              <div class="mt-2 flex flex-wrap gap-1">
                <span v-for="tag in tpl.tags || []" :key="tag" class="st-tag">{{ tag }}</span>
                <span class="st-tag">{{ templateMode(tpl) }}</span>
                <span v-if="variableCount(tpl.prompt) > 0" class="st-tag">
                  {{ t('imageStudio.workflow.variableCount', { count: variableCount(tpl.prompt) }) }}
                </span>
              </div>
              <p class="mt-2 line-clamp-2 text-xs leading-5 text-stone-500 dark:text-stone-400">
                {{ tpl.prompt }}
              </p>
              <pre class="mt-2 line-clamp-4 whitespace-pre-wrap break-words rounded-md bg-stone-50 p-2 text-xs leading-5 text-stone-600 dark:bg-stone-900 dark:text-stone-300">{{ tpl.prompt }}</pre>
              <div class="mt-auto flex items-center justify-between gap-2 pt-3">
                <span class="text-[11px] text-stone-400">
                  {{ t('imageStudio.workflow.createdAt', { time: formatCreated(tpl.created_at) }) }}
                </span>
                <div class="flex items-center gap-1">
                  <button
                    type="button"
                    class="st-btn st-btn-icon st-btn-sm"
                    :title="t('imageStudio.actions.edit')"
                    :aria-label="t('imageStudio.actions.edit')"
                    @click="emit('edit', tpl)"
                  >
                    <StudioIcon name="pen-line" :size="13" />
                  </button>
                  <button
                    type="button"
                    class="st-btn st-btn-icon st-btn-sm"
                    :title="t('imageStudio.templates.duplicate')"
                    :aria-label="t('imageStudio.templates.duplicate')"
                    @click="emit('duplicate', tpl)"
                  >
                    <StudioIcon name="copy" :size="13" />
                  </button>
                  <button
                    type="button"
                    class="st-btn st-btn-icon st-btn-sm st-btn-dangerous"
                    :title="t('imageStudio.actions.delete')"
                    :aria-label="t('imageStudio.actions.delete')"
                    @click="emit('delete', tpl)"
                  >
                    <StudioIcon name="trash-2" :size="13" />
                  </button>
                </div>
              </div>
            </article>
          </div>
        </div>
      </aside>
    </div>
  </Teleport>
</template>
