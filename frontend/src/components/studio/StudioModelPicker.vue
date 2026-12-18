<script setup lang="ts">
/**
 * 目标站点同款模型选择器：胶囊按钮 + 自绘 popover 列表（图标、选中勾、显示全部开关）。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import StudioIcon from './StudioIcon.vue'

const props = withDefaults(
  defineProps<{
    modelValue: string
    models: string[]
    allModels?: string[]
    loading?: boolean
    disabled?: boolean
    showAllModels?: boolean
    compact?: boolean
    placeholder?: string
  }>(),
  {
    allModels: () => [],
    loading: false,
    disabled: false,
    showAllModels: false,
    compact: false,
    placeholder: ''
  }
)

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
  (e: 'update:showAllModels', value: boolean): void
}>()

const { t } = useI18n()
const open = ref(false)
const rootRef = ref<HTMLElement | null>(null)

const displayLabel = computed(() => props.modelValue || props.placeholder || t('imageStudio.model.select'))

function modelIcon(model: string): string {
  const m = model.toLowerCase()
  if (m.includes('gemini') || m.includes('banana')) return 'sparkles'
  if (m.includes('gpt-image') || m.includes('dall-e')) return 'image'
  return 'image'
}

function selectModel(model: string): void {
  emit('update:modelValue', model)
  open.value = false
}

function toggleOpen(): void {
  if (props.disabled) return
  open.value = !open.value
}

function onDocClick(event: MouseEvent): void {
  if (!open.value) return
  if (rootRef.value && !rootRef.value.contains(event.target as Node)) open.value = false
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') open.value = false
}

onMounted(() => {
  document.addEventListener('click', onDocClick)
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
  window.removeEventListener('keydown', onKeydown)
})

const triggerClass = computed(() =>
  props.compact
    ? 'flex h-11 w-full min-w-0 items-center gap-2 rounded-xl border border-stone-200 bg-[var(--st-bg)] px-3 text-left text-sm transition-colors data-[state=open]:border-stone-400 dark:border-stone-800 dark:data-[state=open]:border-stone-600'
    : 'canvas-composer-model-picker flex h-8 w-full min-w-0 items-center gap-2 rounded-full border border-stone-200 bg-transparent px-3 text-left text-sm font-normal transition-colors data-[state=open]:border-stone-400 data-[state=open]:ring-2 data-[state=open]:ring-stone-400/20 dark:border-stone-800'
)
</script>

<template>
  <div ref="rootRef" class="relative min-w-0">
    <button
      type="button"
      :class="triggerClass"
      :data-state="open ? 'open' : 'closed'"
      aria-haspopup="dialog"
      :aria-expanded="open"
      :aria-label="displayLabel"
      :title="modelValue"
      :disabled="disabled"
      @click.stop="toggleOpen"
    >
      <span
        v-if="modelValue"
        class="flex size-4 shrink-0 items-center justify-center rounded-[4px] bg-gradient-to-br from-sky-400 to-indigo-500 text-white"
      >
        <StudioIcon :name="modelIcon(modelValue)" :size="11" />
      </span>
      <span
        v-else-if="loading"
        class="inline-block size-3.5 shrink-0 animate-spin rounded-full border-2 border-stone-300 border-t-stone-600"
      ></span>
      <span class="min-w-0 flex-1 truncate text-left">{{ displayLabel }}</span>
      <StudioIcon name="chevron-down" :size="16" class="shrink-0 opacity-50" />
    </button>

    <div
      v-if="open"
      class="absolute bottom-full left-0 z-50 mb-2 w-full min-w-56 max-w-80 rounded-lg border border-stone-200 bg-white p-1 text-sm shadow-xl dark:border-stone-800 dark:bg-stone-950"
    >
      <div v-if="loading" class="px-2 py-3 text-center text-xs text-stone-500">
        {{ t('imageStudio.gallery.loading') }}
      </div>
      <div v-else-if="models.length === 0" class="px-2 py-3 text-center text-xs text-stone-500">
        {{ t('imageStudio.model.empty') }}
      </div>
      <div v-else class="max-h-72 space-y-0.5 overflow-y-auto">
        <button
          v-for="model in models"
          :key="model"
          type="button"
          class="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm transition hover:bg-stone-100 dark:hover:bg-stone-900"
          :class="model === modelValue ? 'bg-stone-100 dark:bg-stone-900' : ''"
          @click="selectModel(model)"
        >
          <span
            class="flex size-6 shrink-0 items-center justify-center rounded-md border border-stone-200 bg-stone-50 text-stone-600 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-300"
          >
            <StudioIcon :name="modelIcon(model)" :size="13" />
          </span>
          <span class="min-w-0 flex-1 truncate">{{ model }}</span>
          <StudioIcon v-if="model === modelValue" name="check" :size="14" />
        </button>
      </div>
      <div class="mt-1 space-y-1 border-t border-stone-200 px-2 pb-1 pt-2 text-xs dark:border-stone-800">
        <label class="flex cursor-pointer items-center justify-between gap-2 text-stone-500 dark:text-stone-400">
          <span>{{ t('imageStudio.model.showAll') }}</span>
          <button
            type="button"
            role="switch"
            :aria-checked="showAllModels"
            class="relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors"
            :class="showAllModels ? 'bg-stone-900 dark:bg-stone-100' : 'bg-stone-300 dark:bg-stone-700'"
            @click.stop="emit('update:showAllModels', !showAllModels)"
          >
            <span
              class="inline-block size-3 rounded-full bg-white transition-transform dark:bg-stone-900"
              :class="showAllModels ? 'translate-x-3.5' : 'translate-x-0.5'"
            ></span>
          </button>
        </label>
        <slot name="footer" />
      </div>
    </div>
  </div>
</template>
