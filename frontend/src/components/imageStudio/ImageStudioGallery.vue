<script lang="ts">
// 画廊条目：只在浏览器内存里存在，刷新或离开页面即清空
export type GalleryItemStatus = 'pending' | 'done' | 'failed' | 'missing'

export interface GalleryItem {
  id: string
  status: GalleryItemStatus
  createdAt: number
  durationMs: number | null
  draft: ImageStudioDraft
  keyId: number | null
  blob: Blob | null
  objectUrl: string | null
  remoteUrl: string | null
  expiresRisk: boolean
  actualSize: string | null
  error: string | null
}
</script>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import Icon from '@/components/icons/Icon.vue'
import { useAppStore } from '@/stores'
import type { ImageStudioDraft } from '@/utils/imageStudio/specs'

const props = defineProps<{
  items: GalleryItem[]
  selectedIds: Set<string>
  previewIndex: number | null
}>()

const emit = defineEmits<{
  (e: 'update:selectedIds', value: Set<string>): void
  (e: 'update:previewIndex', value: number | null): void
  (e: 'delete', id: string): void
  (e: 'clear'): void
  (e: 'reuse', item: GalleryItem): void
  (e: 'retry', item: GalleryItem): void
  (e: 'copy-prompt', item: GalleryItem): void
  (e: 'copy-image', item: GalleryItem): void
}>()

const { t } = useI18n()
const appStore = useAppStore()

// 复制图片按钮只在 Blob 存在且浏览器支持 ClipboardItem 时出现
const canCopyImage =
  typeof navigator !== 'undefined' &&
  typeof navigator.clipboard?.write === 'function' &&
  typeof ClipboardItem !== 'undefined'

// 卡片耗时统一写成中性的 12.3s 格式
function durationLabel(item: GalleryItem): string {
  if (item.durationMs === null) return ''
  return `${(item.durationMs / 1000).toFixed(1)}s`
}

function toggleSelect(id: string, checked: boolean): void {
  const next = new Set(props.selectedIds)
  if (checked) next.add(id)
  else next.delete(id)
  emit('update:selectedIds', next)
}

function selectAll(): void {
  emit('update:selectedIds', new Set(props.items.map((item) => item.id)))
}

function deleteSelected(): void {
  if (props.selectedIds.size === 0) {
    appStore.showInfo(t('imageStudio.gallery.empty'))
    return
  }
  // 先快照 id 再逐个发 delete：父级会在每次 emit 时同步 splice 同一数组，
  // 直接遍历 props.items 会因游标前移跳过相邻选中卡片
  const ids = props.items
    .filter((item) => props.selectedIds.has(item.id))
    .map((item) => item.id)
  for (const id of ids) emit('delete', id)
}
</script>

<template>
  <div class="space-y-4">
    <!-- 工具栏：全选 / 删除选中 / 清空（无任何下载按钮） -->
    <div v-if="props.items.length > 0" class="flex flex-wrap items-center justify-between gap-3">
      <h2 class="text-base font-semibold text-gray-900 dark:text-gray-100">
        {{ t('imageStudio.gallery.title') }} ({{ props.items.length }})
      </h2>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          data-testid="studio-select-all"
          @click="selectAll"
        >
          {{ t('imageStudio.gallery.selectAll') }}
        </button>
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          data-testid="studio-delete-selected"
          @click="deleteSelected"
        >
          {{ t('imageStudio.gallery.deleteSelected') }}
        </button>
        <button
          type="button"
          class="btn btn-danger btn-sm"
          data-testid="studio-clear-all"
          @click="emit('clear')"
        >
          {{ t('imageStudio.actions.clearAll') }}
        </button>
      </div>
    </div>

    <!-- 空画廊 -->
    <div v-if="props.items.length === 0" class="card flex items-center justify-center p-10">
      <p class="text-sm text-gray-500 dark:text-gray-400">
        {{ t('imageStudio.gallery.noResultsYet') }}
      </p>
    </div>

    <!-- 宽屏 3–4 列，窄屏 2 列 -->
    <div v-else class="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-4">
      <article
        v-for="(item, index) in props.items"
        :key="item.id"
        data-testid="studio-card"
        :data-status="item.status"
        class="card group relative overflow-hidden p-0"
        :class="props.previewIndex === index ? 'ring-2 ring-primary-500' : ''"
      >
        <!-- 选中框 -->
        <label
          class="absolute left-2 top-2 z-10 flex cursor-pointer items-center rounded-lg bg-white/80 p-1.5 shadow-sm dark:bg-dark-800/80"
        >
          <input
            type="checkbox"
            data-testid="studio-card-select"
            class="h-4 w-4 cursor-pointer accent-primary-600"
            :checked="props.selectedIds.has(item.id)"
            @change="toggleSelect(item.id, ($event.target as HTMLInputElement).checked)"
          />
        </label>

        <!-- pending：生成中占位 -->
        <div
          v-if="item.status === 'pending'"
          class="flex aspect-square flex-col items-center justify-center gap-3 text-gray-500 dark:text-gray-400"
        >
          <Icon name="refresh" size="lg" class="animate-spin" />
          <span class="text-sm">{{ t('imageStudio.gallery.generating') }}</span>
        </div>

        <!-- missing：上游没有返回这一张 -->
        <div
          v-else-if="item.status === 'missing'"
          class="flex aspect-square flex-col items-center justify-center gap-3 border border-dashed border-gray-300 text-gray-500 dark:border-dark-600 dark:text-gray-400"
        >
          <Icon name="inbox" size="lg" />
          <span class="px-4 text-center text-sm">
            {{ t('imageStudio.gallery.missingFromUpstream') }}
          </span>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            data-testid="studio-card-delete"
            @click="emit('delete', item.id)"
          >
            <Icon name="trash" size="sm" class="mr-1" />
            {{ t('imageStudio.actions.delete') }}
          </button>
        </div>

        <!-- failed：错误摘要 + 悬停全文 + 重试 -->
        <div v-else-if="item.status === 'failed'" class="flex aspect-square flex-col gap-2 p-3">
          <div
            class="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 rounded-xl bg-red-50 p-3 dark:bg-red-900/20"
          >
            <Icon name="exclamationTriangle" size="lg" class="text-red-500 dark:text-red-400" />
            <p
              data-testid="studio-card-error"
              class="line-clamp-3 break-all text-center text-xs text-red-600 dark:text-red-400"
              :title="item.error ?? ''"
            >
              {{ item.error }}
            </p>
          </div>
          <div class="flex items-center justify-center gap-2">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="studio-card-retry"
              @click="emit('retry', item)"
            >
              <Icon name="refresh" size="sm" class="mr-1" />
              {{ t('imageStudio.actions.retry') }}
            </button>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              data-testid="studio-card-delete"
              @click="emit('delete', item.id)"
            >
              <Icon name="trash" size="sm" class="mr-1" />
              {{ t('imageStudio.actions.delete') }}
            </button>
          </div>
        </div>

        <!-- done：图片 + 元信息 + 悬停操作 -->
        <template v-else>
          <div class="relative aspect-square bg-gray-50 dark:bg-dark-900">
            <img
              :src="item.objectUrl ?? item.remoteUrl ?? ''"
              :alt="item.draft.prompt"
              class="h-full w-full object-cover"
            />
            <span
              v-if="item.expiresRisk"
              class="absolute left-2 top-9 rounded-lg bg-amber-100 px-2 py-1 text-xs text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
            >
              {{ t('imageStudio.gallery.expiresRisk') }}
            </span>

            <!-- 操作层：窄屏/触屏常显，lg 起改为 hover 或键盘聚焦时显示 -->
            <div
              data-testid="studio-card-actions"
              class="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/50 opacity-100 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100"
            >
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                data-testid="studio-card-preview"
                @click="emit('update:previewIndex', index)"
              >
                <Icon name="eye" size="sm" class="mr-1" />
                {{ t('imageStudio.preview.title') }}
              </button>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                data-testid="studio-card-copy-prompt"
                @click="emit('copy-prompt', item)"
              >
                <Icon name="copy" size="sm" class="mr-1" />
                {{ t('imageStudio.actions.copyPrompt') }}
              </button>
              <button
                v-if="item.blob !== null && canCopyImage"
                type="button"
                class="btn btn-secondary btn-sm"
                data-testid="studio-card-copy-image"
                @click="emit('copy-image', item)"
              >
                <Icon name="clipboard" size="sm" class="mr-1" />
                {{ t('imageStudio.actions.copyImage') }}
              </button>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                data-testid="studio-card-reuse"
                @click="emit('reuse', item)"
              >
                <Icon name="refresh" size="sm" class="mr-1" />
                {{ t('imageStudio.actions.reuse') }}
              </button>
              <button
                type="button"
                class="btn btn-danger btn-sm"
                data-testid="studio-card-delete"
                @click="emit('delete', item.id)"
              >
                <Icon name="trash" size="sm" class="mr-1" />
                {{ t('imageStudio.actions.delete') }}
              </button>
            </div>
          </div>

          <!-- 底部元信息：模型名 / 耗时 / 实际尺寸 -->
          <div class="space-y-0.5 px-3 py-2">
            <p class="truncate text-xs font-medium text-gray-700 dark:text-gray-200">
              {{ item.draft.model }}
            </p>
            <p class="text-xs text-gray-500 dark:text-gray-400">
              <span v-if="durationLabel(item)">{{ durationLabel(item) }}</span>
              <span v-if="item.actualSize">{{ durationLabel(item) ? ' · ' : '' }}{{ item.actualSize }}</span>
            </p>
          </div>
        </template>
      </article>
    </div>
  </div>
</template>
