<template>
  <div class="space-y-2">
    <div class="flex items-center justify-between gap-2">
      <span class="input-label">{{ t('imageStudio.references.label') }}</span>
      <span class="text-xs text-gray-500 dark:text-gray-400">
        {{ t('imageStudio.references.count', { count: modelValue.length, max: MAX_STUDIO_REFERENCE_IMAGES }) }}
      </span>
    </div>

    <div
      data-testid="studio-reference-dropzone"
      class="rounded-xl border border-dashed px-3 py-3 text-center transition-colors"
      :class="dragOver
        ? 'border-primary-400 bg-primary-50/60 dark:border-primary-500 dark:bg-primary-900/20'
        : 'border-gray-300 dark:border-dark-600'"
      @dragover.prevent="onDragOver"
      @dragleave.prevent="dragOver = false"
      @drop.prevent="onDrop"
    >
      <p class="text-xs text-gray-500 dark:text-gray-400">
        {{ t('imageStudio.references.drop') }}
      </p>
      <div class="mt-2 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          data-testid="studio-reference-upload"
          :disabled="disabled"
          @click="openFilePicker"
        >
          <Icon name="upload" size="sm" class="mr-1" />
          {{ t('imageStudio.references.add') }}
        </button>
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          data-testid="studio-reference-from-gallery"
          :disabled="disabled"
          @click="emit('pick-gallery')"
        >
          <Icon name="grid" size="sm" class="mr-1" />
          {{ t('imageStudio.references.fromGallery') }}
        </button>
      </div>
    </div>

    <input
      ref="fileInput"
      type="file"
      accept="image/png,image/jpeg,image/webp"
      multiple
      class="hidden"
      @change="onFileInputChange"
    />

    <div v-if="modelValue.length > 0" class="grid grid-cols-4 gap-2">
      <div
        v-for="(src, index) in modelValue"
        :key="`${index}-${src.slice(0, 32)}`"
        class="group relative aspect-square overflow-hidden rounded-lg border border-gray-200 bg-gray-50 dark:border-dark-600 dark:bg-dark-900"
      >
        <img :src="src" :alt="t('imageStudio.references.label')" class="h-full w-full object-cover" />
        <button
          type="button"
          class="absolute right-1 top-1 rounded-md bg-black/60 p-1 text-white opacity-100 transition-opacity hover:bg-black/80 disabled:opacity-40 lg:opacity-0 lg:group-hover:opacity-100"
          :disabled="disabled"
          :aria-label="t('imageStudio.references.remove')"
          :title="t('imageStudio.references.remove')"
          @click="removeAt(index)"
        >
          <Icon name="x" size="xs" />
        </button>
      </div>
    </div>

    <button
      v-if="modelValue.length > 0"
      type="button"
      class="btn btn-ghost btn-sm"
      data-testid="studio-reference-clear"
      :disabled="disabled"
      @click="emit('update:modelValue', [])"
    >
      {{ t('imageStudio.references.clear') }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Icon from '@/components/icons/Icon.vue'
import { useAppStore } from '@/stores'
import {
  MAX_STUDIO_REFERENCE_IMAGES,
  blobToStudioDataURL,
  extractImageFilesFromClipboard,
  validateStudioReferenceBatch
} from '@/utils/imageStudio/references'

const props = withDefaults(defineProps<{ modelValue: string[]; disabled?: boolean }>(), { disabled: false })
const emit = defineEmits<{
  (e: 'update:modelValue', value: string[]): void
  (e: 'pick-gallery'): void
}>()

const { t } = useI18n()
const appStore = useAppStore()
const fileInput = ref<HTMLInputElement | null>(null)
const dragOver = ref(false)

async function addFiles(files: File[]): Promise<void> {
  if (props.disabled || files.length === 0) return
  const candidates = files.map((file) => ({ size: file.size, type: file.type }))
  const error = validateStudioReferenceBatch(props.modelValue, candidates)
  if (error) {
    const message =
      error.reason === 'count'
        ? t('imageStudio.references.errors.count', { max: MAX_STUDIO_REFERENCE_IMAGES })
        : error.reason === 'type'
          ? t('imageStudio.references.errors.type')
          : t('imageStudio.references.errors.size')
    appStore.showError(message)
    return
  }
  const dataURLs: string[] = []
  for (const file of files) {
    try {
      dataURLs.push(await blobToStudioDataURL(file))
    } catch {
      appStore.showError(t('imageStudio.references.errors.invalid'))
      return
    }
  }
  emit('update:modelValue', [...props.modelValue, ...dataURLs])
}

function openFilePicker(): void {
  fileInput.value?.click()
}

function onFileInputChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  void addFiles(files)
}

function onDragOver(): void {
  if (!props.disabled) dragOver.value = true
}

function onDrop(event: DragEvent): void {
  dragOver.value = false
  if (props.disabled) return
  void addFiles(Array.from(event.dataTransfer?.files ?? []))
}

function removeAt(index: number): void {
  emit(
    'update:modelValue',
    props.modelValue.filter((_, current) => current !== index)
  )
}

function onPaste(event: ClipboardEvent): void {
  if (props.disabled) return
  const target = event.target as HTMLElement | null
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
  const files = extractImageFilesFromClipboard(event)
  if (files.length === 0) return
  event.preventDefault()
  void addFiles(files)
}

onMounted(() => document.addEventListener('paste', onPaste))
onBeforeUnmount(() => document.removeEventListener('paste', onPaste))
</script>
