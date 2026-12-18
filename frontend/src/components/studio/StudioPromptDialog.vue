<script setup lang="ts">
/**
 * 「编辑提示词」大弹窗（复刻目标站点 展开 按钮后的界面）。
 */
import { ref, watch, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import StudioIcon from './StudioIcon.vue'

const props = defineProps<{
  show: boolean
  modelValue: string
  placeholder?: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save', value: string): void
}>()

const { t } = useI18n()
const draft = ref('')
const textareaRef = ref<HTMLTextAreaElement | null>(null)

watch(
  () => props.show,
  async (visible) => {
    if (!visible) return
    draft.value = props.modelValue
    await nextTick()
    textareaRef.value?.focus()
  },
  { immediate: true }
)

function save(): void {
  emit('save', draft.value)
  emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="studio-app fixed inset-0 z-[95] flex items-center justify-center">
      <div class="absolute inset-0 bg-black/45" @click="emit('close')"></div>
      <div
        class="relative flex max-h-[86vh] w-[min(880px,92vw)] flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl dark:border-stone-800 dark:bg-[#141414]"
        data-testid="studio-prompt-dialog"
      >
        <div class="flex items-center justify-between px-5 pb-2 pt-4">
          <h3 class="text-base font-semibold text-stone-900 dark:text-stone-100">
            {{ t('imageStudio.promptDialog.title') }}
          </h3>
          <button
            type="button"
            class="inline-flex size-8 items-center justify-center rounded-md text-stone-500 transition hover:bg-stone-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800"
            :aria-label="t('imageStudio.actions.close')"
            @click="emit('close')"
          >
            <StudioIcon name="x" :size="16" />
          </button>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto px-5 py-2">
          <textarea
            ref="textareaRef"
            v-model="draft"
            class="h-[min(52vh,460px)] w-full resize-none rounded-lg border border-stone-300 bg-white p-3 text-sm text-stone-900 outline-none focus:border-stone-500 dark:border-stone-700 dark:bg-[#0f0f0f] dark:text-stone-100"
            :placeholder="placeholder || t('imageStudio.prompt.placeholder')"
          ></textarea>
        </div>
        <div class="flex items-center justify-between px-5 pb-4 pt-1">
          <span class="text-xs text-stone-400">{{ draft.length }}</span>
          <div class="flex items-center gap-2">
            <button type="button" class="st-btn" @click="emit('close')">
              {{ t('imageStudio.actions.cancel') }}
            </button>
            <button
              type="button"
              class="st-btn st-btn-primary"
              data-testid="studio-prompt-save"
              @click="save"
            >
              {{ t('imageStudio.actions.save') }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
