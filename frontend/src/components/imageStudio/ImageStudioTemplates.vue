<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 class="text-base font-semibold text-gray-900 dark:text-gray-100">
          {{ t('imageStudio.templates.title') }}
        </h2>
        <p class="mt-0.5 text-sm text-gray-500 dark:text-gray-400">
          {{ t('imageStudio.templates.description') }}
        </p>
      </div>
      <button
        type="button"
        class="btn btn-primary btn-sm"
        data-testid="studio-template-new"
        @click="emit('create')"
      >
        <Icon name="plus" size="sm" class="mr-1" />
        {{ t('imageStudio.templates.newTemplate') }}
      </button>
    </div>

    <!-- 精选灵感模板 -->
    <section class="card space-y-3 p-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="text-sm font-semibold text-gray-900 dark:text-gray-100">
            {{ t('imageStudio.templates.startersTitle') }}
          </h3>
          <p class="text-xs text-gray-500 dark:text-gray-400">
            {{ t('imageStudio.templates.startersHint') }}
          </p>
        </div>
      </div>
      <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article
          v-for="starter in starters"
          :key="starter.key"
          class="rounded-xl border border-gray-200 p-3 dark:border-dark-600"
        >
          <p class="text-sm font-medium text-gray-900 dark:text-gray-100">{{ starter.title }}</p>
          <p class="mt-1 line-clamp-3 text-xs leading-relaxed text-gray-500 dark:text-gray-400" :title="starter.prompt">
            {{ starter.prompt }}
          </p>
          <div class="mt-2 flex flex-wrap gap-1.5">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="studio-starter-apply"
              @click="emit('apply-starter', starter)"
            >
              {{ t('imageStudio.templates.starterApply') }}
            </button>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              data-testid="studio-starter-save"
              @click="emit('save-starter', starter)"
            >
              {{ t('imageStudio.templates.starterSave') }}
            </button>
          </div>
        </article>
      </div>
    </section>

    <!-- 筛选栏 -->
    <div class="flex flex-wrap items-center gap-2">
      <input
        v-model="query"
        type="search"
        class="input w-64 max-w-full"
        data-testid="studio-template-search"
        :placeholder="t('imageStudio.templates.searchPlaceholder')"
        :aria-label="t('imageStudio.templates.searchPlaceholder')"
      />
      <Select
        :model-value="tagFilter"
        :options="tagOptions"
        :aria-label="t('imageStudio.templates.allTags')"
        @update:model-value="onTagChange"
      />
      <Select
        :model-value="sort"
        :options="sortOptions"
        :aria-label="t('imageStudio.templates.sortLabel')"
        @update:model-value="onSortChange"
      />
      <button
        type="button"
        class="btn btn-sm"
        :class="favoriteOnly ? 'btn-primary' : 'btn-secondary'"
        data-testid="studio-template-favorites"
        :aria-pressed="favoriteOnly"
        @click="favoriteOnly = !favoriteOnly"
      >
        {{ t('imageStudio.templates.favorites') }}
      </button>
      <span class="ml-auto text-xs text-gray-500 dark:text-gray-400">
        {{ t('imageStudio.templates.count', { count: filteredTemplates.length }) }}
      </span>
    </div>

    <div v-if="loading && templates.length === 0" class="card flex items-center justify-center p-10">
      <Icon name="refresh" size="lg" class="animate-spin text-gray-400" />
    </div>
    <div v-else-if="filteredTemplates.length === 0" class="card flex flex-col items-center justify-center gap-2 p-10 text-center">
      <Icon name="book" size="lg" class="text-gray-300 dark:text-dark-500" />
      <p class="text-sm text-gray-500 dark:text-gray-400">
        {{ templates.length === 0 ? t('imageStudio.templates.empty') : t('imageStudio.history.filteredEmpty') }}
      </p>
      <p v-if="templates.length === 0" class="text-xs text-gray-400 dark:text-gray-500">
        {{ t('imageStudio.templates.emptyHint') }}
      </p>
    </div>
    <div v-else class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <article
        v-for="template in filteredTemplates"
        :key="template.id"
        data-testid="studio-template-card"
        class="card flex flex-col gap-2 p-4"
      >
        <div class="flex items-start justify-between gap-2">
          <h3 class="min-w-0 break-words text-sm font-semibold text-gray-900 dark:text-gray-100">
            {{ template.name }}
          </h3>
          <button
            type="button"
            class="flex-shrink-0 rounded-md px-2 py-1 text-xs"
            :class="template.favorite
              ? 'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300'
              : 'text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-dark-700'"
            data-testid="studio-template-favorite"
            :aria-pressed="template.favorite"
            @click="emit('toggle-favorite', template)"
          >
            {{ template.favorite ? t('imageStudio.actions.unfavorite') : t('imageStudio.actions.favorite') }}
          </button>
        </div>

        <p class="line-clamp-3 whitespace-pre-wrap break-words text-xs leading-relaxed text-gray-600 dark:text-gray-300" :title="template.prompt">
          {{ template.prompt }}
        </p>

        <div v-if="template.tags.length > 0" class="flex flex-wrap gap-1">
          <span
            v-for="tag in template.tags"
            :key="tag"
            class="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-600 dark:bg-dark-700 dark:text-gray-300"
          >
            {{ tag }}
          </span>
        </div>

        <div class="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-gray-500 dark:text-gray-400">
          <span v-if="template.params.model">{{ template.params.model }}</span>
          <span v-if="template.params.aspect_ratio">{{ template.params.aspect_ratio }}</span>
          <span v-if="template.params.tier">{{ template.params.tier }}</span>
          <span v-if="template.params.count">×{{ template.params.count }}</span>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-gray-400 dark:text-gray-500">
          <span>{{ templateUsage(template) }}</span>
          <div class="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              class="btn btn-primary btn-sm"
              data-testid="studio-template-apply"
              @click="emit('apply', template)"
            >
              {{ t('imageStudio.templates.starterApply') }}
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="studio-template-edit"
              @click="emit('edit', template)"
            >
              {{ t('imageStudio.actions.edit') }}
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="studio-template-duplicate"
              @click="emit('duplicate', template)"
            >
              {{ t('imageStudio.actions.duplicate') }}
            </button>
            <button
              type="button"
              class="btn btn-danger btn-sm"
              data-testid="studio-template-delete"
              @click="emit('delete', template)"
            >
              <Icon name="trash" size="sm" />
            </button>
          </div>
        </div>
      </article>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Icon from '@/components/icons/Icon.vue'
import Select from '@/components/common/Select.vue'
import type { SelectOption } from '@/components/common/Select.vue'
import type { StudioTemplate } from '@/api/imageStudioServer'
import { STUDIO_TEMPLATE_STARTERS } from '@/utils/imageStudio/templateStarters'
import type { StudioTemplateStarter } from '@/utils/imageStudio/templateStarters'

const props = defineProps<{
  templates: StudioTemplate[]
  loading: boolean
}>()

const emit = defineEmits<{
  (e: 'create'): void
  (e: 'edit', template: StudioTemplate): void
  (e: 'delete', template: StudioTemplate): void
  (e: 'duplicate', template: StudioTemplate): void
  (e: 'toggle-favorite', template: StudioTemplate): void
  (e: 'apply', template: StudioTemplate): void
  (e: 'apply-starter', starter: StudioTemplateStarter): void
  (e: 'save-starter', starter: StudioTemplateStarter): void
}>()

const { t } = useI18n()
const query = ref('')
const tagFilter = ref('')
const sort = ref<'updated' | 'used' | 'name'>('updated')
const favoriteOnly = ref(false)

const starters = computed<StudioTemplateStarter[]>(() =>
  STUDIO_TEMPLATE_STARTERS.map((definition) => ({
    key: definition.key,
    title: t(`imageStudio.templates.starters.${definition.key}.title`),
    prompt: t(`imageStudio.templates.starters.${definition.key}.prompt`),
    params: definition.params
  }))
)

const tagOptions = computed<SelectOption[]>(() => {
  const tags = new Set<string>()
  for (const template of props.templates) {
    for (const tag of template.tags) tags.add(tag)
  }
  return [
    { value: '', label: t('imageStudio.templates.allTags') },
    ...[...tags].sort((a, b) => a.localeCompare(b)).map((tag) => ({ value: tag, label: tag }))
  ]
})

const sortOptions = computed<SelectOption[]>(() => [
  { value: 'updated', label: t('imageStudio.templates.sort.updated') },
  { value: 'used', label: t('imageStudio.templates.sort.used') },
  { value: 'name', label: t('imageStudio.templates.sort.name') }
])

const filteredTemplates = computed<StudioTemplate[]>(() => {
  const needle = query.value.trim().toLowerCase()
  const list = props.templates.filter((template) => {
    if (favoriteOnly.value && !template.favorite) return false
    if (tagFilter.value) {
      const matchedTag = template.tags.some((tag) => tag.toLowerCase() === tagFilter.value.toLowerCase())
      if (!matchedTag) return false
    }
    if (!needle) return true
    return (
      template.name.toLowerCase().includes(needle) ||
      template.prompt.toLowerCase().includes(needle) ||
      template.tags.some((tag) => tag.toLowerCase().includes(needle))
    )
  })
  const sorted = [...list]
  if (sort.value === 'name') {
    sorted.sort((a, b) => a.name.localeCompare(b.name))
  } else if (sort.value === 'used') {
    sorted.sort((a, b) => {
      if (a.use_count !== b.use_count) return b.use_count - a.use_count
      return timeValue(b.last_used_at) - timeValue(a.last_used_at) || timeValue(b.updated_at) - timeValue(a.updated_at)
    })
  } else {
    sorted.sort((a, b) => timeValue(b.updated_at) - timeValue(a.updated_at))
  }
  return sorted
})

function timeValue(value?: string): number {
  if (!value) return 0
  const time = new Date(value).getTime()
  return Number.isNaN(time) ? 0 : time
}

function templateUsage(template: StudioTemplate): string {
  if (template.use_count <= 0) return t('imageStudio.templates.neverUsed')
  return t('imageStudio.templates.useCount', { count: template.use_count })
}

function onTagChange(value: string | number | boolean | null): void {
  tagFilter.value = typeof value === 'string' ? value : ''
}

function onSortChange(value: string | number | boolean | null): void {
  sort.value = value === 'used' || value === 'name' ? value : 'updated'
}
</script>
