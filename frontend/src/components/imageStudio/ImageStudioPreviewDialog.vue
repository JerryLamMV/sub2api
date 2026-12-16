<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseDialog from '@/components/common/BaseDialog.vue'
import Icon from '@/components/icons/Icon.vue'
import type { GalleryItem } from './ImageStudioGallery.vue'

const props = defineProps<{
  items: GalleryItem[]
  index: number | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'update:index', value: number | null): void
}>()

const { t } = useI18n()

// 条目被删除、下标越界或不是 done 卡片时绝不渲染预览（failed/pending/missing 没有 <img> 可显示）
const current = computed<GalleryItem | null>(() => {
  if (props.index === null || props.index < 0 || props.index >= props.items.length) return null
  const item = props.items[props.index] ?? null
  return item !== null && item.status === 'done' ? item : null
})

// 距当前最近的上一个/下一个 done 卡片；没有则为 null（按钮禁用）
const previousDoneIndex = computed<number | null>(() => {
  if (current.value === null) return null
  for (let index = (props.index ?? 0) - 1; index >= 0; index -= 1) {
    if (props.items[index]?.status === 'done') return index
  }
  return null
})

const nextDoneIndex = computed<number | null>(() => {
  if (current.value === null) return null
  for (let index = (props.index ?? 0) + 1; index < props.items.length; index += 1) {
    if (props.items[index]?.status === 'done') return index
  }
  return null
})

function goToPrevious(): void {
  if (previousDoneIndex.value !== null) emit('update:index', previousDoneIndex.value)
}

function goToNext(): void {
  if (nextDoneIndex.value !== null) emit('update:index', nextDoneIndex.value)
}
</script>

<template>
  <!-- closeOnEscape 默认开启：Esc 关闭预览 -->
  <BaseDialog
    :show="current !== null"
    :title="t('imageStudio.preview.title')"
    width="extra-wide"
    @close="emit('close')"
  >
    <div v-if="current" class="space-y-4">
      <div class="flex items-center justify-center rounded-xl bg-gray-50 p-4 dark:bg-dark-900">
        <img
          :src="current.objectUrl ?? current.remoteUrl ?? ''"
          :alt="current.draft.prompt"
          class="max-h-[65vh] w-auto max-w-full rounded-lg object-contain"
        />
      </div>
      <p class="whitespace-pre-wrap break-words text-sm text-gray-700 dark:text-gray-200">
        {{ current.draft.prompt }}
      </p>
      <div class="flex items-center justify-between gap-3">
        <button
          type="button"
          class="btn btn-secondary"
          data-testid="studio-preview-previous"
          :disabled="previousDoneIndex === null"
          @click="goToPrevious"
        >
          <Icon name="chevronLeft" size="sm" class="mr-1" />
          {{ t('imageStudio.preview.previous') }}
        </button>
        <button
          type="button"
          class="btn btn-secondary"
          data-testid="studio-preview-next"
          :disabled="nextDoneIndex === null"
          @click="goToNext"
        >
          {{ t('imageStudio.preview.next') }}
          <Icon name="chevronRight" size="sm" class="ml-1" />
        </button>
      </div>
    </div>
  </BaseDialog>
</template>
