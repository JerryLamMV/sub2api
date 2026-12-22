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

function templateSummary(tpl: StudioTemplate): string {
  const params = tpl.params || {}
  const parts: string[] = []
  if (params.model) parts.push(params.model)
  if (params.aspect_ratio) parts.push(params.aspect_ratio)
  if (params.tier) parts.push(params.tier)
  if (params.size) parts.push(params.size)
  return parts.join(' · ')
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
        class="absolute inset-y-0 right-0 flex w-[min(1120px,92vw)] flex-col bg-white text-stone-950 shadow-2xl dark:bg-[#141414] dark:text-stone-50"
        role="dialog"
        :aria-label="t('imageStudio.workflow.title')"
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
          <h3 class="text-base font-semibold text-stone-950 dark:text-stone-50">
            {{ t('imageStudio.workflow.title') }}
          </h3>
        </div>

        <div class="min-h-0 flex-1 overflow-y-auto">
          <main class="flex flex-col gap-4 p-4 text-stone-950 dark:text-stone-50">
            <section class="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-4 dark:border-stone-800">
              <div class="min-w-0">
                <div class="flex items-center gap-2 text-lg font-semibold">
                  <StudioIcon name="wand-sparkles" :size="20" />
                  {{ t('imageStudio.workflow.title') }}
                </div>
                <p class="mt-1 text-sm text-stone-500 dark:text-stone-400">
                  {{ t('imageStudio.workflow.description') }}
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <select
                  v-model="activeTag"
                  class="h-8 w-36 rounded-md border border-stone-200 bg-white px-2 text-sm text-stone-800 outline-none transition focus:border-stone-400 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                  :aria-label="t('imageStudio.workflow.allCategories')"
                >
                  <option value="">{{ t('imageStudio.workflow.allCategories') }}</option>
                  <option v-for="tag in allTags" :key="tag" :value="tag">{{ tag }}</option>
                </select>
                <div class="flex w-72 max-w-full">
                  <input
                    v-model="query"
                    type="search"
                    class="h-8 min-w-0 flex-1 rounded-l-md border border-r-0 border-stone-200 bg-white px-2.5 text-sm text-stone-900 outline-none transition focus:border-stone-400 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                    :placeholder="t('imageStudio.workflow.searchPlaceholder')"
                    :aria-label="t('imageStudio.workflow.searchPlaceholder')"
                  />
                  <button
                    type="button"
                    class="flex h-8 w-8 shrink-0 items-center justify-center rounded-r-md border border-stone-200 bg-white text-stone-600 transition hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300"
                    :aria-label="t('imageStudio.workflow.searchPlaceholder')"
                  >
                    <StudioIcon name="search" :size="14" />
                  </button>
                </div>
                <button
                  type="button"
                  class="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-stone-200 bg-white px-3 text-sm text-stone-800 transition hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:hover:bg-stone-800"
                  @click="emit('create')"
                >
                  <StudioIcon name="bot" :size="15" />
                  {{ t('imageStudio.workflow.aiCreate') }}
                </button>
                <button
                  type="button"
                  class="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-stone-200 bg-white px-3 text-sm text-stone-800 transition hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:hover:bg-stone-800"
                  @click="emit('create')"
                >
                  <StudioIcon name="layers" :size="15" />
                  {{ t('imageStudio.workflow.newMulti') }}
                </button>
                <button
                  type="button"
                  class="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-stone-900 bg-stone-900 px-3 text-sm text-white transition hover:opacity-90 dark:border-stone-100 dark:bg-stone-100 dark:text-stone-900"
                  @click="emit('create')"
                >
                  <StudioIcon name="plus" :size="15" />
                  {{ t('imageStudio.workflow.newWorkflow') }}
                </button>
              </div>
            </section>

            <div v-if="loading && templates.length === 0" class="flex items-center justify-center py-16 text-sm text-stone-500">
              <StudioIcon name="loader-circle" :size="18" class="mr-2 animate-spin" />
              {{ t('imageStudio.gallery.loading') }}
            </div>
            <div
              v-else-if="filtered.length === 0"
              class="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-stone-300 py-16 text-sm text-stone-500 dark:border-stone-700 dark:text-stone-400"
            >
              <StudioIcon name="wand-sparkles" :size="28" class="text-stone-400" />
              {{ templates.length === 0 ? t('imageStudio.workflow.empty') : t('imageStudio.history.filteredEmpty') }}
            </div>
            <section v-else class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              <article
                v-for="tpl in filtered"
                :key="tpl.id"
                class="group flex min-h-[220px] flex-col overflow-hidden rounded-lg border border-stone-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-stone-300 hover:shadow-xl dark:border-stone-800 dark:bg-stone-900 dark:hover:border-stone-700"
              >
                <div class="h-1 bg-gradient-to-r from-stone-900 via-stone-500 to-stone-300 opacity-80 dark:from-stone-100 dark:via-stone-500 dark:to-stone-800"></div>
                <div class="flex flex-1 flex-col p-3.5">
                  <div class="flex items-start justify-between gap-3">
                    <div class="min-w-0">
                      <div class="line-clamp-1 text-base font-semibold">{{ tpl.name }}</div>
                      <div class="mt-1 flex flex-wrap gap-1">
                        <span
                          v-for="tag in (tpl.tags || []).slice(0, 1)"
                          :key="tag"
                          class="inline-flex items-center rounded bg-stone-100 px-1.5 py-0.5 text-xs leading-4 text-stone-700 dark:bg-stone-800 dark:text-stone-300"
                        >{{ tag }}</span>
                        <span
                          class="inline-flex items-center rounded px-1.5 py-0.5 text-xs leading-4"
                          :class="templateMode(tpl) === t('imageStudio.workflow.modeMulti')
                            ? 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300'
                            : 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300'"
                        >{{ templateMode(tpl) }}</span>
                        <span
                          v-if="variableCount(tpl.prompt) > 0"
                          class="inline-flex items-center rounded bg-stone-100 px-1.5 py-0.5 text-xs leading-4 text-stone-700 dark:bg-stone-800 dark:text-stone-300"
                        >{{ t('imageStudio.workflow.variableCount', { count: variableCount(tpl.prompt) }) }}</span>
                        <span
                          v-if="tpl.favorite"
                          class="inline-flex items-center rounded bg-sky-50 px-1.5 py-0.5 text-xs leading-4 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
                        >{{ t('imageStudio.templates.favorites') }}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      class="inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md bg-stone-900 px-2.5 text-xs text-white transition hover:opacity-90 dark:bg-stone-100 dark:text-stone-900"
                      data-testid="studio-workflow-run"
                      @click="emit('run', tpl)"
                    >
                      <StudioIcon name="play" :size="14" />
                      {{ t('imageStudio.workflow.run') }}
                    </button>
                  </div>
                  <p class="mt-3 line-clamp-2 min-h-10 text-sm text-stone-500 dark:text-stone-400">
                    {{ templateSummary(tpl) }}
                  </p>
                  <div class="mt-3 rounded-md bg-stone-100/80 p-3 text-xs text-stone-600 dark:bg-stone-950/80 dark:text-stone-300">
                    <div class="line-clamp-5 whitespace-pre-wrap">{{ tpl.prompt }}</div>
                  </div>
                  <div class="mt-auto flex items-center justify-between gap-2 pt-4 text-xs text-stone-500 dark:text-stone-400">
                    <span>{{ t('imageStudio.workflow.createdAt', { time: formatCreated(tpl.created_at) }) }}</span>
                    <div class="flex gap-1">
                      <button
                        type="button"
                        class="inline-flex size-7 items-center justify-center rounded-md border border-stone-200 bg-white text-stone-700 transition hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
                        :title="t('imageStudio.actions.edit')"
                        :aria-label="t('imageStudio.actions.edit')"
                        @click="emit('edit', tpl)"
                      >
                        <StudioIcon name="pen-line" :size="14" />
                      </button>
                      <button
                        type="button"
                        class="inline-flex size-7 items-center justify-center rounded-md border border-stone-200 bg-white text-stone-700 transition hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
                        :title="t('imageStudio.templates.duplicate')"
                        :aria-label="t('imageStudio.templates.duplicate')"
                        @click="emit('duplicate', tpl)"
                      >
                        <StudioIcon name="file-plus-corner" :size="14" />
                      </button>
                      <button
                        type="button"
                        class="inline-flex size-7 items-center justify-center rounded-md border border-red-200 bg-white text-red-500 transition hover:bg-red-50 dark:border-red-900/60 dark:bg-stone-900 dark:text-red-400"
                        :title="t('imageStudio.actions.delete')"
                        :aria-label="t('imageStudio.actions.delete')"
                        @click="emit('delete', tpl)"
                      >
                        <StudioIcon name="trash-2" :size="14" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            </section>
          </main>
        </div>
      </aside>
    </div>
  </Teleport>
</template>
