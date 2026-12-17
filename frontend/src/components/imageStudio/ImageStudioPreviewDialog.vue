<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseDialog from '@/components/common/BaseDialog.vue'
import Icon from '@/components/icons/Icon.vue'
import type { StudioAsset } from '@/api/imageStudioServer'

const props = defineProps<{
  assets: StudioAsset[]
  urls: Record<number, string>
  index: number | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'update:index', value: number | null): void
  (e: 'download', asset: StudioAsset): void
  (e: 'copy-prompt', asset: StudioAsset): void
  (e: 'use-reference', asset: StudioAsset): void
}>()

const { t } = useI18n()

const current = computed<StudioAsset | null>(() => {
  if (props.index === null || props.index < 0 || props.index >= props.assets.length) return null
  return props.assets[props.index] ?? null
})

const prompt = computed(() => current.value?.job_prompt || current.value?.revised_prompt || '')

function goToPrevious(): void {
  if (props.index === null || props.index <= 0) return
  emit('update:index', props.index - 1)
}

function goToNext(): void {
  if (props.index === null || props.index >= props.assets.length - 1) return
  emit('update:index', props.index + 1)
}
</script>

<template>
  <BaseDialog
    :show="current !== null"
    :title="t('imageStudio.preview.title')"
    width="extra-wide"
    @close="emit('close')"
  >
    <div v-if="current" class="space-y-4">
      <div class="flex items-center justify-center rounded-xl bg-gray-50 p-4 dark:bg-dark-900">
        <img
          v-if="urls[current.id]"
          :src="urls[current.id]"
          :alt="prompt"
          class="max-h-[65vh] w-auto max-w-full rounded-lg object-contain"
        />
        <div v-else class="flex h-64 items-center justify-center gap-2 text-sm text-gray-500">
          <Icon name="refresh" size="lg" class="animate-spin" />
          {{ t('imageStudio.gallery.loading') }}
        </div>
      </div>
      <p v-if="prompt" class="whitespace-pre-wrap break-words text-sm text-gray-700 dark:text-gray-200">
        {{ prompt }}
      </p>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            data-testid="studio-preview-download"
            @click="emit('download', current)"
          >
            <Icon name="download" size="sm" class="mr-1" />
            {{ t('imageStudio.actions.download') }}
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            data-testid="studio-preview-copy-prompt"
            @click="emit('copy-prompt', current)"
          >
            <Icon name="copy" size="sm" class="mr-1" />
            {{ t('imageStudio.actions.copyPrompt') }}
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            data-testid="studio-preview-use-reference"
            @click="emit('use-reference', current)"
          >
            <Icon name="grid" size="sm" class="mr-1" />
            {{ t('imageStudio.actions.useAsReference') }}
          </button>
        </div>
        <div class="flex items-center gap-3">
          <button
            type="button"
            class="btn btn-secondary"
            data-testid="studio-preview-previous"
            :disabled="props.index === null || props.index <= 0"
            @click="goToPrevious"
          >
            <Icon name="chevronLeft" size="sm" class="mr-1" />
            {{ t('imageStudio.preview.previous') }}
          </button>
          <button
            type="button"
            class="btn btn-secondary"
            data-testid="studio-preview-next"
            :disabled="props.index === null || props.index >= props.assets.length - 1"
            @click="goToNext"
          >
            {{ t('imageStudio.preview.next') }}
            <Icon name="chevronRight" size="sm" class="ml-1" />
          </button>
        </div>
      </div>
    </div>
  </BaseDialog>
</template>
