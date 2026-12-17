<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 class="text-base font-semibold text-gray-900 dark:text-gray-100">
          {{ t('imageStudio.history.title') }}
        </h2>
        <p class="mt-0.5 text-sm text-gray-500 dark:text-gray-400">
          {{ t('imageStudio.history.description') }}
        </p>
      </div>
      <button
        type="button"
        class="btn btn-secondary btn-sm"
        data-testid="studio-history-refresh"
        :disabled="loading"
        @click="emit('refresh')"
      >
        <Icon name="refresh" size="sm" class="mr-1" :class="loading ? 'animate-spin' : ''" />
        {{ t('imageStudio.history.refresh') }}
      </button>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <input
        v-model="queryDraft"
        type="search"
        class="input w-64 max-w-full"
        data-testid="studio-history-search"
        :placeholder="t('imageStudio.history.searchPlaceholder')"
        :aria-label="t('imageStudio.history.searchPlaceholder')"
        @keydown.enter="emitQuery"
        @blur="emitQuery"
      />
      <Select
        :model-value="props.status"
        :options="statusOptions"
        :aria-label="t('imageStudio.history.status.all')"
        data-testid="studio-history-status"
        @update:model-value="onStatusChange"
      />
    </div>

    <div v-if="loading && jobs.length === 0" class="card flex items-center justify-center p-10">
      <Icon name="refresh" size="lg" class="animate-spin text-gray-400" />
    </div>
    <div v-else-if="jobs.length === 0" class="card flex flex-col items-center justify-center gap-2 p-10 text-center">
      <Icon name="inbox" size="lg" class="text-gray-300 dark:text-dark-500" />
      <p class="text-sm text-gray-500 dark:text-gray-400">
        {{ props.query || props.status !== 'all' ? t('imageStudio.history.filteredEmpty') : t('imageStudio.history.empty') }}
      </p>
      <p v-if="!props.query && props.status === 'all'" class="text-xs text-gray-400 dark:text-gray-500">
        {{ t('imageStudio.history.emptyHint') }}
      </p>
    </div>
    <div v-else class="space-y-3">
      <article
        v-for="job in jobs"
        :key="job.id"
        data-testid="studio-history-job"
        :data-status="job.status"
        class="card space-y-3 p-4"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            <span class="rounded-md bg-gray-100 px-2 py-0.5 font-mono text-gray-600 dark:bg-dark-700 dark:text-gray-300">
              #{{ job.id }}
            </span>
            <span :class="statusClass(job.status)">{{ t(`imageStudio.history.status.${job.status}`) }}</span>
            <span class="font-medium text-gray-700 dark:text-gray-200">{{ job.model }}</span>
            <span>{{ job.mode === 'edit' ? t('imageStudio.history.editMode') : t('imageStudio.history.generateMode') }}</span>
            <span v-if="job.params?.size || job.params?.tier">
              {{ job.params?.size || job.params?.tier }}
            </span>
            <span v-if="job.params?.count">{{ t('imageStudio.history.count') }} × {{ job.params.count }}</span>
            <span v-if="job.api_key_name">{{ job.api_key_name }}</span>
            <span>{{ formatTime(job.created_at) }}</span>
            <span v-if="job.duration_ms > 0">{{ t('imageStudio.history.duration') }} {{ (job.duration_ms / 1000).toFixed(1) }}s</span>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <button
              v-if="job.status === 'queued' || job.status === 'running'"
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="studio-history-cancel"
              @click="emit('cancel', job)"
            >
              {{ t('imageStudio.queue.cancel') }}
            </button>
            <button
              v-if="job.status === 'succeeded'"
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="studio-history-focus"
              @click="emit('focus', job)"
            >
              {{ t('imageStudio.actions.viewResult') }}
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="studio-history-reuse"
              @click="emit('reuse', job)"
            >
              <Icon name="refresh" size="sm" class="mr-1" />
              {{ t('imageStudio.actions.reuse') }}
            </button>
            <button
              v-if="job.status === 'failed' || job.status === 'canceled'"
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="studio-history-retry"
              @click="emit('retry', job)"
            >
              {{ t('imageStudio.actions.retry') }}
            </button>
            <button
              v-if="job.status !== 'queued' && job.status !== 'running'"
              type="button"
              class="btn btn-danger btn-sm"
              data-testid="studio-history-delete"
              @click="emit('delete', job)"
            >
              <Icon name="trash" size="sm" />
            </button>
          </div>
        </div>

        <p class="whitespace-pre-wrap break-words text-sm text-gray-700 dark:text-gray-200" :title="job.prompt">
          {{ job.prompt }}
        </p>

        <p v-if="job.inputs && job.inputs.length > 0" class="text-xs text-gray-500 dark:text-gray-400">
          {{ t('imageStudio.history.inputs', { count: job.inputs.length }) }}
        </p>
        <p
          v-if="job.error_message"
          class="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600 dark:bg-red-900/20 dark:text-red-300"
        >
          {{ job.error_message }}
        </p>
        <p
          v-if="job.warning"
          class="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
        >
          {{ job.warning }}
        </p>

        <div v-if="job.assets && job.assets.length > 0" class="flex flex-wrap items-center gap-2">
          <button
            v-for="(asset, assetIndex) in job.assets.slice(0, 4)"
            :key="asset.id"
            type="button"
            class="relative h-16 w-16 overflow-hidden rounded-lg border border-gray-200 bg-gray-50 dark:border-dark-600 dark:bg-dark-900"
            :title="t('imageStudio.preview.title')"
            @click="emit('preview', job, assetIndex)"
          >
            <img
              v-if="urls[asset.id]"
              :src="urls[asset.id]"
              :alt="job.prompt"
              class="h-full w-full object-cover"
              loading="lazy"
            />
            <Icon v-else name="refresh" size="sm" class="animate-spin text-gray-400" />
          </button>
          <span v-if="job.assets.length > 4" class="text-xs text-gray-500 dark:text-gray-400">
            +{{ job.assets.length - 4 }}
          </span>
        </div>
        <p v-else-if="job.status === 'succeeded'" class="text-xs text-gray-400 dark:text-gray-500">
          {{ t('imageStudio.history.noAssets') }}
        </p>
      </article>
    </div>

    <div v-if="props.pages > 1 || props.total > 0" class="flex items-center justify-between gap-3 text-sm text-gray-500 dark:text-gray-400">
      <span>{{ t('imageStudio.pagination.total', { total: props.total }) }}</span>
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          data-testid="studio-history-prev"
          :disabled="props.page <= 1 || loading"
          @click="emit('update:page', props.page - 1)"
        >
          {{ t('imageStudio.pagination.prev') }}
        </button>
        <span>{{ t('imageStudio.pagination.page', { page: props.page, pages: Math.max(1, props.pages) }) }}</span>
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          data-testid="studio-history-next"
          :disabled="props.page >= props.pages || loading"
          @click="emit('update:page', props.page + 1)"
        >
          {{ t('imageStudio.pagination.next') }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import Icon from '@/components/icons/Icon.vue'
import Select from '@/components/common/Select.vue'
import type { SelectOption } from '@/components/common/Select.vue'
import type { StudioJob } from '@/api/imageStudioServer'

const props = defineProps<{
  jobs: StudioJob[]
  urls: Record<number, string>
  loading: boolean
  total: number
  page: number
  pages: number
  status: string
  query: string
}>()

const emit = defineEmits<{
  (e: 'refresh'): void
  (e: 'update:status', value: string): void
  (e: 'update:query', value: string): void
  (e: 'update:page', value: number): void
  (e: 'cancel', job: StudioJob): void
  (e: 'delete', job: StudioJob): void
  (e: 'reuse', job: StudioJob): void
  (e: 'retry', job: StudioJob): void
  (e: 'focus', job: StudioJob): void
  (e: 'preview', job: StudioJob, assetIndex: number): void
}>()

const { t } = useI18n()
const queryDraft = ref(props.query)
watch(
  () => props.query,
  (value) => {
    queryDraft.value = value
  }
)

const statusOptions = computed<SelectOption[]>(() =>
  ['all', 'queued', 'running', 'succeeded', 'failed', 'canceled'].map((status) => ({
    value: status,
    label: t(`imageStudio.history.status.${status}`)
  }))
)

function emitQuery(): void {
  if (queryDraft.value.trim() !== props.query.trim()) {
    emit('update:query', queryDraft.value.trim())
  }
}

function onStatusChange(value: string | number | boolean | null): void {
  emit('update:status', typeof value === 'string' ? value : 'all')
}

function statusClass(status: StudioJob['status']): string {
  const base = 'rounded-md px-2 py-0.5 font-medium '
  switch (status) {
    case 'succeeded':
      return `${base}bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-300`
    case 'failed':
      return `${base}bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-300`
    case 'running':
      return `${base}bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300`
    case 'canceled':
      return `${base}bg-gray-100 text-gray-600 dark:bg-dark-700 dark:text-gray-300`
    default:
      return `${base}bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300`
  }
}

function formatTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}
</script>
