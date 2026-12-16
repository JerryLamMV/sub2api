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

// 条目被删除或下标越界时绝不渲染预览
const current = computed<GalleryItem | null>(() => {
  if (props.index === null || props.index < 0 || props.index >= props.items.length) return null
  return props.items[props.index] ?? null
})

// current 非空时 index 必然非空；给模板一个 number 以便收窄类型
const activeIndex = computed(() => (current.value === null ? 0 : (props.index ?? 0)))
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
          :disabled="activeIndex <= 0"
          @click="emit('update:index', activeIndex - 1)"
        >
          <Icon name="chevronLeft" size="sm" class="mr-1" />
          {{ t('imageStudio.preview.previous') }}
        </button>
        <button
          type="button"
          class="btn btn-secondary"
          data-testid="studio-preview-next"
          :disabled="activeIndex >= props.items.length - 1"
          @click="emit('update:index', activeIndex + 1)"
        >
          {{ t('imageStudio.preview.next') }}
          <Icon name="chevronRight" size="sm" class="ml-1" />
        </button>
      </div>
    </div>
  </BaseDialog>
</template>
