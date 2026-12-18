<script setup lang="ts">
/**
 * 「我的素材」：用目标站点同款 Studio 壳展示 image-studio 资产库。
 */
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import StudioShell from '@/components/studio/StudioShell.vue'
import StudioIcon from '@/components/studio/StudioIcon.vue'
import StudioPreviewDialog from '@/components/studio/StudioPreviewDialog.vue'
import { deleteStudioAsset, fetchStudioAssetBlob, listStudioAssets } from '@/api/imageStudioServer'
import type { StudioAsset } from '@/api/imageStudioServer'
import { useAppStore } from '@/stores'

const { t } = useI18n()
const appStore = useAppStore()

const assets = ref<StudioAsset[]>([])
const urls = reactive<Record<number, string>>({})
const loading = ref(false)
const pending = new Set<number>()
let destroyed = false
const previewIndex = ref<number | null>(null)

async function loadAssetUrl(id: number): Promise<void> {
  if (urls[id] || pending.has(id)) return
  pending.add(id)
  try {
    const blob = await fetchStudioAssetBlob(id)
    if (destroyed) return
    urls[id] = URL.createObjectURL(blob)
  } catch {
    // ignore thumbnail load failure
  } finally {
    pending.delete(id)
  }
}

async function loadAssets(): Promise<void> {
  loading.value = true
  try {
    const items: StudioAsset[] = []
    for (let page = 1; page <= 5; page += 1) {
      const result = await listStudioAssets({ page, page_size: 100 })
      items.push(...result.items)
      if (result.items.length === 0 || items.length >= result.total || page >= result.pages) break
    }
    if (destroyed) return
    assets.value = items
    for (const asset of items) void loadAssetUrl(asset.id)
  } catch {
    appStore.showError(t('imageStudio.errors.galleryLoadFailed'))
  } finally {
    loading.value = false
  }
}

async function downloadAsset(asset: StudioAsset): Promise<void> {
  try {
    let blob: Blob
    if (urls[asset.id]) {
      blob = await fetch(urls[asset.id]).then((r) => r.blob())
    } else {
      blob = await fetchStudioAssetBlob(asset.id)
    }
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `image-studio-${asset.id}.${asset.output_format || 'png'}`
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch {
    appStore.showError(t('imageStudio.gallery.downloadFailed'))
  }
}

async function deleteAsset(asset: StudioAsset): Promise<void> {
  if (!window.confirm(t('imageStudio.gallery.deleteConfirm'))) return
  try {
    await deleteStudioAsset(asset.id)
    assets.value = assets.value.filter((item) => item.id !== asset.id)
    if (urls[asset.id]) URL.revokeObjectURL(urls[asset.id])
    delete urls[asset.id]
    if (previewIndex.value !== null && previewIndex.value >= assets.value.length) {
      previewIndex.value = assets.value.length > 0 ? assets.value.length - 1 : null
    }
    appStore.showSuccess(t('imageStudio.gallery.deleted'))
  } catch {
    appStore.showError(t('imageStudio.gallery.deleteFailed'))
  }
}

onMounted(() => void loadAssets())
onBeforeUnmount(() => {
  destroyed = true
  for (const key of Object.keys(urls)) URL.revokeObjectURL(urls[Number(key)])
})
</script>

<template>
  <StudioShell>
    <main class="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
      <div class="st-scroll flex min-h-0 flex-1 flex-col rounded-lg border border-stone-200 bg-[var(--st-card)] p-4 shadow-sm dark:border-stone-800 lg:p-5">
        <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div class="flex min-w-0 items-center gap-2">
            <StudioIcon name="images" :size="16" class="text-stone-400" />
            <h2 class="truncate text-xl font-semibold text-stone-900 dark:text-stone-100">
              {{ t('imageStudio.shell.navMyAssets') }}
            </h2>
            <span class="st-tag m-0">{{ assets.length }}</span>
          </div>
          <RouterLink to="/studio/image" class="st-btn st-btn-sm">
            <StudioIcon name="image-plus" :size="13" />
            {{ t('imageStudio.shell.navImage') }}
          </RouterLink>
        </div>

        <div v-if="loading && assets.length === 0" class="flex flex-1 items-center justify-center py-16 text-sm text-stone-500">
          <StudioIcon name="loader-circle" :size="20" class="mr-2 animate-spin" />
          {{ t('imageStudio.gallery.loading') }}
        </div>
        <div
          v-else-if="assets.length === 0"
          class="flex min-h-[360px] flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-stone-300 text-center dark:border-stone-700"
        >
          <StudioIcon name="images" :size="40" class="text-stone-400" />
          <span class="text-sm text-stone-500 dark:text-stone-400">{{ t('imageStudio.gallery.noResultsYet') }}</span>
        </div>
        <div v-else class="grid gap-3 grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          <article
            v-for="asset in assets"
            :key="asset.id"
            class="group overflow-hidden rounded-lg border border-stone-200 bg-[var(--st-bg)] dark:border-stone-800"
          >
            <div class="relative aspect-square bg-stone-100 dark:bg-stone-900">
              <img
                v-if="urls[asset.id]"
                :src="urls[asset.id]"
                :alt="asset.job_prompt || asset.model || 'generated image'"
                class="size-full cursor-pointer object-cover"
                loading="lazy"
                @click="previewIndex = assets.findIndex((item) => item.id === asset.id)"
              />
              <div v-else class="flex size-full items-center justify-center text-stone-400">
                <StudioIcon name="loader-circle" :size="20" class="animate-spin" />
              </div>
              <div class="absolute inset-0 flex items-center justify-center gap-1.5 bg-black/40 opacity-0 transition group-hover:opacity-100">
                <button
                  type="button"
                  class="st-btn st-btn-icon st-btn-sm !bg-white/90 !text-stone-900 hover:!bg-white"
                  :title="t('imageStudio.actions.download')"
                  @click="downloadAsset(asset)"
                >
                  <StudioIcon name="download" :size="14" />
                </button>
                <button
                  type="button"
                  class="st-btn st-btn-icon st-btn-sm !bg-white/90 !text-red-600 hover:!bg-white"
                  :title="t('imageStudio.actions.delete')"
                  @click="deleteAsset(asset)"
                >
                  <StudioIcon name="trash-2" :size="14" />
                </button>
              </div>
            </div>
            <div class="flex items-center justify-between gap-2 px-2.5 py-2 text-[11px] text-stone-500 dark:text-stone-400">
              <span class="truncate">{{ asset.actual_size || `${asset.width}x${asset.height}` }}</span>
              <span class="truncate">{{ asset.job_model || asset.model || '' }}</span>
            </div>
          </article>
        </div>
      </div>

      <StudioPreviewDialog
        :assets="assets"
        :urls="urls"
        :index="previewIndex"
        minimal
        @close="previewIndex = null"
        @update:index="previewIndex = $event"
        @download="downloadAsset"
      />
    </main>
  </StudioShell>
</template>
