<script setup lang="ts">
/**
 * 结果图片预览弹窗（复刻目标站点的暗色 Lightbox 体验）。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import StudioIcon from './StudioIcon.vue'
import type { StudioAsset } from '@/api/imageStudioServer'

const props = defineProps<{
  assets: StudioAsset[]
  urls: Record<number, string>
  index: number | null
  minimal?: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'update:index', value: number): void
  (e: 'download', asset: StudioAsset): void
  (e: 'copy-prompt', asset: StudioAsset): void
  (e: 'use-reference', asset: StudioAsset): void
  (e: 'reuse', asset: StudioAsset): void
}>()

const { t } = useI18n()
const loaded = ref(false)

const current = computed<StudioAsset | null>(() => {
  if (props.index === null || props.index < 0 || props.index >= props.assets.length) return null
  return props.assets[props.index] ?? null
})

const prompt = computed(() => current.value?.job_prompt || current.value?.revised_prompt || '')

watch(
  () => current.value?.id,
  () => {
    loaded.value = false
  }
)

function prev(): void {
  if (props.index === null || props.index <= 0) return
  emit('update:index', props.index - 1)
}

function next(): void {
  if (props.index === null || props.index >= props.assets.length - 1) return
  emit('update:index', props.index + 1)
}

function onKeydown(event: KeyboardEvent): void {
  if (props.index === null) return
  if (event.key === 'Escape') emit('close')
  else if (event.key === 'ArrowLeft') prev()
  else if (event.key === 'ArrowRight') next()
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <div v-if="current" class="studio-app fixed inset-0 z-[90] flex flex-col bg-black/80 backdrop-blur-sm">
      <div class="flex shrink-0 items-center justify-between gap-3 px-4 py-3 text-white">
        <div class="flex min-w-0 items-center gap-2">
          <StudioIcon name="image" :size="16" />
          <span class="text-sm font-medium">{{ t('imageStudio.gallery.generationResult') }}</span>
          <span v-if="index !== null" class="text-xs text-white/60">{{ index + 1 }} / {{ assets.length }}</span>
        </div>
        <button
          type="button"
          class="inline-flex size-8 items-center justify-center rounded-md text-white/80 transition hover:bg-white/10 hover:text-white"
          :aria-label="t('imageStudio.actions.close')"
          data-testid="studio-preview-close"
          @click="emit('close')"
        >
          <StudioIcon name="x" :size="16" />
        </button>
      </div>

      <div class="flex min-h-0 flex-1 items-center justify-center gap-3 px-4 pb-3" data-testid="studio-preview-dialog">
        <button
          type="button"
          class="st-btn st-btn-icon !border-white/20 !bg-white/10 !text-white hover:!bg-white/20 disabled:!opacity-30"
          :disabled="index === null || index <= 0"
          :aria-label="t('imageStudio.preview.previous')"
          data-testid="studio-preview-previous"
          @click="prev"
        >
          <StudioIcon name="chevron-left" :size="16" />
        </button>
        <div class="relative flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden rounded-lg bg-white/5">
          <img
            v-if="urls[current.id]"
            :src="urls[current.id]"
            :alt="prompt"
            class="max-h-[76vh] max-w-full object-contain"
            @load="loaded = true"
          />
          <div v-else class="flex h-64 flex-col items-center gap-2 text-sm text-white/60">
            <StudioIcon name="loader-circle" :size="22" class="animate-spin" />
            {{ t('imageStudio.gallery.loadingPreview') }}
          </div>
        </div>
        <button
          type="button"
          class="st-btn st-btn-icon !border-white/20 !bg-white/10 !text-white hover:!bg-white/20 disabled:!opacity-30"
          :disabled="index === null || index >= assets.length - 1"
          :aria-label="t('imageStudio.preview.next')"
          data-testid="studio-preview-next"
          @click="next"
        >
          <StudioIcon name="chevron-right" :size="16" />
        </button>
      </div>

      <div class="shrink-0 border-t border-white/10 px-4 py-3 text-white">
        <p v-if="prompt" class="mb-3 max-h-20 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-5 text-white/80">
          {{ prompt }}
        </p>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5 text-[11px] text-white/60">
            <span v-if="current.actual_size || current.requested_size">
              {{ current.actual_size || current.requested_size }}
            </span>
            <span v-if="current.job_model || current.model">{{ current.job_model || current.model }}</span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              v-if="!minimal"
              type="button"
              class="st-btn st-btn-sm !border-white/20 !bg-white/10 !text-white hover:!bg-white/20"
              data-testid="studio-preview-use-reference"
              @click="emit('use-reference', current)"
            >
              <StudioIcon name="image-plus" :size="13" />
              {{ t('imageStudio.actions.addAsReference') }}
            </button>
            <button
              v-if="!minimal"
              type="button"
              class="st-btn st-btn-sm !border-white/20 !bg-white/10 !text-white hover:!bg-white/20"
              data-testid="studio-preview-copy-prompt"
              @click="emit('copy-prompt', current)"
            >
              <StudioIcon name="copy" :size="13" />
              {{ t('imageStudio.actions.copyPrompt') }}
            </button>
            <button
              v-if="!minimal"
              type="button"
              class="st-btn st-btn-sm !border-white/20 !bg-white/10 !text-white hover:!bg-white/20"
              @click="emit('reuse', current)"
            >
              <StudioIcon name="pen-line" :size="13" />
              {{ t('imageStudio.actions.reuse') }}
            </button>
            <button
              type="button"
              class="st-btn st-btn-sm !border-white/20 !bg-white !text-stone-900 hover:!bg-white/90"
              data-testid="studio-preview-download"
              @click="emit('download', current)"
            >
              <StudioIcon name="download" :size="13" />
              {{ t('imageStudio.actions.downloadOriginal') }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
