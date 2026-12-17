<template>
  <div class="space-y-4">
    <div v-if="loading && assets.length === 0" class="card flex items-center justify-center p-10">
      <Icon name="refresh" size="lg" class="animate-spin text-gray-400" />
    </div>
    <div v-else-if="assets.length === 0" class="card flex flex-col items-center justify-center gap-2 p-10 text-center">
      <Icon name="sparkles" size="lg" class="text-gray-300 dark:text-dark-500" />
      <p class="text-sm text-gray-500 dark:text-gray-400">
        {{ emptyText ?? t('imageStudio.gallery.noResultsYet') }}
      </p>
      <p v-if="emptyHint" class="text-xs text-gray-400 dark:text-gray-500">
        {{ emptyHint }}
      </p>
    </div>
    <div v-else class="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-4">
      <article
        v-for="(asset, index) in assets"
        :key="asset.id"
        data-testid="studio-asset-card"
        class="card group relative overflow-hidden p-0"
      >
        <div class="relative aspect-square bg-gray-50 dark:bg-dark-900">
          <img
            v-if="urls[asset.id]"
            :src="urls[asset.id]"
            :alt="assetPrompt(asset) || asset.model || 'generated image'"
            class="h-full w-full object-cover"
            loading="lazy"
          />
          <div v-else class="flex h-full w-full flex-col items-center justify-center gap-2 text-gray-400 dark:text-dark-500">
            <Icon name="refresh" size="lg" class="animate-spin" />
            <span class="text-xs">{{ t('imageStudio.gallery.loading') }}</span>
          </div>

          <span
            v-if="asset.upscaled"
            class="absolute left-2 top-2 rounded-lg bg-primary-500/90 px-2 py-1 text-[11px] font-medium text-white"
          >
            {{ t('imageStudio.gallery.upscaled') }}
          </span>

          <div
            data-testid="studio-asset-actions"
            class="absolute inset-0 flex flex-wrap content-center items-center justify-center gap-1.5 bg-black/50 p-2 opacity-100 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100"
          >
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="studio-asset-preview"
              @click="emit('preview', index)"
            >
              <Icon name="eye" size="sm" class="mr-1" />
              {{ t('imageStudio.preview.title') }}
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="studio-asset-download"
              @click="emit('download', asset)"
            >
              <Icon name="download" size="sm" class="mr-1" />
              {{ t('imageStudio.actions.download') }}
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="studio-asset-copy-prompt"
              @click="emit('copy-prompt', asset)"
            >
              <Icon name="copy" size="sm" class="mr-1" />
              {{ t('imageStudio.actions.copyPrompt') }}
            </button>
            <button
              v-if="canCopyImage && urls[asset.id]"
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="studio-asset-copy-image"
              @click="emit('copy-image', asset)"
            >
              <Icon name="clipboard" size="sm" class="mr-1" />
              {{ t('imageStudio.actions.copyImage') }}
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="studio-asset-use-reference"
              @click="emit('use-reference', asset)"
            >
              <Icon name="grid" size="sm" class="mr-1" />
              {{ t('imageStudio.actions.useAsReference') }}
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="studio-asset-reuse"
              @click="emit('reuse', asset)"
            >
              <Icon name="refresh" size="sm" class="mr-1" />
              {{ t('imageStudio.actions.reuse') }}
            </button>
            <button
              type="button"
              class="btn btn-danger btn-sm"
              data-testid="studio-asset-delete"
              @click="emit('delete', asset)"
            >
              <Icon name="trash" size="sm" class="mr-1" />
              {{ t('imageStudio.actions.delete') }}
            </button>
          </div>
        </div>

        <div class="space-y-0.5 px-3 py-2">
          <p class="truncate text-xs font-medium text-gray-700 dark:text-gray-200">
            {{ asset.model || asset.job_model || '' }}
          </p>
          <p class="text-xs text-gray-500 dark:text-gray-400">
            <span v-if="asset.actual_size">{{ asset.actual_size }}</span>
            <span v-if="asset.quality">{{ asset.actual_size ? ' · ' : '' }}{{ asset.quality }}</span>
          </p>
          <p
            v-if="assetPrompt(asset)"
            class="line-clamp-2 text-[11px] leading-snug text-gray-500 dark:text-gray-400"
            :title="assetPrompt(asset)"
          >
            {{ assetPrompt(asset) }}
          </p>
        </div>
      </article>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import Icon from '@/components/icons/Icon.vue'
import type { StudioAsset } from '@/api/imageStudioServer'

defineProps<{
  assets: StudioAsset[]
  urls: Record<number, string>
  emptyText?: string
  emptyHint?: string
  loading?: boolean
}>()

const emit = defineEmits<{
  (e: 'preview', index: number): void
  (e: 'download', asset: StudioAsset): void
  (e: 'copy-prompt', asset: StudioAsset): void
  (e: 'copy-image', asset: StudioAsset): void
  (e: 'reuse', asset: StudioAsset): void
  (e: 'use-reference', asset: StudioAsset): void
  (e: 'delete', asset: StudioAsset): void
}>()

const { t } = useI18n()

const canCopyImage =
  typeof navigator !== 'undefined' &&
  typeof navigator.clipboard?.write === 'function' &&
  typeof ClipboardItem !== 'undefined'

function assetPrompt(asset: StudioAsset): string {
  return asset.job_prompt || asset.revised_prompt || ''
}
</script>
