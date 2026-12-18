<script setup lang="ts">
/**
 * 「模型与设置」弹窗（复刻目标站点：默认模型 / 高级设置两栏）。
 * 仅使用项目已有能力：默认生图模型、默认张数、默认工作台布局。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import StudioIcon from './StudioIcon.vue'

const props = defineProps<{
  show: boolean
  imageModels: string[]
  currentImageModel?: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'update:default-model', value: string): void
}>()

const { t } = useI18n()

type SectionKey = 'models' | 'advanced'

const DEFAULT_MODEL_KEY = 'imagestudio.default_model'
const DEFAULT_COUNT_KEY = 'imagestudio.default_count'
const LAYOUT_KEY = 'infinite-canvas:image-workbench-layout'

const section = ref<SectionKey>('models')
const defaultModel = ref('')
const defaultCount = ref(1)
const defaultLayout = ref<'side' | 'bottom'>('bottom')
const knownModels = ref<string[]>([])

const modelOptions = computed(() => {
  const list = [...props.imageModels]
  for (const model of knownModels.value) {
    if (model && !list.includes(model)) list.push(model)
  }
  if (defaultModel.value && !list.includes(defaultModel.value)) list.unshift(defaultModel.value)
  return list
})

function loadSettings(): void {
  try {
    const raw = localStorage.getItem('imagestudio.known_models')
    const parsed = raw ? JSON.parse(raw) : []
    knownModels.value = Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : []
  } catch {
    knownModels.value = []
  }
  const preferredKnown =
    knownModels.value.find((model) => model.toLowerCase().startsWith('gpt-image-2.6-flare')) ||
    ''
  const storedModel =
    localStorage.getItem(DEFAULT_MODEL_KEY) ||
    props.currentImageModel ||
    preferredKnown ||
    knownModels.value[0] ||
    ''
  defaultModel.value = storedModel
  const count = Number(localStorage.getItem(DEFAULT_COUNT_KEY) || '1')
  defaultCount.value = Number.isFinite(count) ? Math.min(10, Math.max(1, Math.trunc(count))) : 1
  const layoutKey =
    localStorage.getItem(LAYOUT_KEY) === null && localStorage.getItem('imagestudio.panel_mode') === 'side'
      ? 'side'
      : localStorage.getItem(LAYOUT_KEY)
  defaultLayout.value = layoutKey === 'side' ? 'side' : 'bottom'
}

function persistModel(): void {
  if (defaultModel.value) localStorage.setItem(DEFAULT_MODEL_KEY, defaultModel.value)
  emit('update:default-model', defaultModel.value)
  window.dispatchEvent(
    new CustomEvent('studio-default-model', { detail: defaultModel.value })
  )
}

function persistAdvanced(): void {
  localStorage.setItem(DEFAULT_COUNT_KEY, String(defaultCount.value))
  localStorage.setItem(LAYOUT_KEY, defaultLayout.value)
}

watch(
  () => props.show,
  (visible) => {
    if (visible) {
      section.value = 'models'
      loadSettings()
    }
  },
  { immediate: true }
)

watch(defaultModel, (value) => {
  if (!props.show || !value) return
  persistModel()
})

function clampCount(): void {
  const value = Number(defaultCount.value)
  defaultCount.value = Number.isFinite(value) ? Math.min(10, Math.max(1, Math.trunc(value))) : 1
  persistAdvanced()
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.show) emit('close')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <div
      v-if="show"
      class="studio-app fixed inset-0 z-[100] flex items-center justify-center"
      data-testid="studio-settings-dialog"
    >
      <div class="absolute inset-0 bg-black/45" @click="emit('close')"></div>
      <div
        class="relative w-[min(720px,92vw)] rounded-xl border border-stone-200 bg-[#fafafa] shadow-2xl dark:border-stone-800 dark:bg-[#171717]"
      >
        <div class="flex items-center justify-between px-6 pb-2 pt-5">
          <h3 class="text-base font-semibold text-stone-900 dark:text-stone-100">
            {{ t('imageStudio.settings.title') }}
          </h3>
          <button
            type="button"
            class="inline-flex size-8 items-center justify-center rounded-md text-stone-500 transition hover:bg-stone-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
            :aria-label="t('imageStudio.actions.close')"
            @click="emit('close')"
          >
            <StudioIcon name="x" :size="16" />
          </button>
        </div>
        <div class="flex flex-col gap-4 px-6 pb-6 pt-2 sm:flex-row">
          <div class="flex shrink-0 gap-1 sm:w-36 sm:flex-col">
            <button
              type="button"
              class="flex h-9 items-center justify-start gap-2 rounded-md px-3 text-sm transition"
              :class="section === 'models'
                ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900'
                : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800'"
              @click="section = 'models'"
            >
              <StudioIcon name="file-text" :size="14" />
              {{ t('imageStudio.settings.sections.defaultModels') }}
            </button>
            <button
              type="button"
              class="flex h-9 items-center justify-start gap-2 rounded-md px-3 text-sm transition"
              :class="section === 'advanced'
                ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900'
                : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800'"
              @click="section = 'advanced'"
            >
              <StudioIcon name="settings-2" :size="14" />
              {{ t('imageStudio.settings.sections.advanced') }}
            </button>
          </div>
          <div class="min-w-0 flex-1">
            <div
              v-if="section === 'models'"
              class="flex flex-col gap-4 rounded-2xl border border-stone-200/70 bg-stone-100/40 px-3 py-4 dark:border-stone-800 dark:bg-stone-900/40 sm:px-4"
            >
              <div
                class="flex items-center gap-3 py-4 first:pt-0 last:pb-0"
                :class="'border-b border-stone-200/60 pb-4 dark:border-stone-800/60'"
              >
                <div class="flex w-16 shrink-0 items-center gap-2 text-sm font-medium sm:w-24">
                  <StudioIcon name="message-square" :size="14" class="text-stone-500" />
                  {{ t('imageStudio.settings.text') }}
                </div>
                <div class="h-10 flex-1 rounded-xl border border-stone-200 bg-stone-50/60 px-3 text-sm leading-10 text-stone-400 dark:border-stone-800 dark:bg-stone-900/50 dark:text-stone-500">
                  {{ t('imageStudio.settings.textUnavailable') }}
                </div>
              </div>
              <div
                class="flex items-center gap-3 border-b border-stone-200/60 pb-4 dark:border-stone-800/60"
              >
                <div class="flex w-16 shrink-0 items-center gap-2 text-sm font-medium sm:w-24">
                  <StudioIcon name="image" :size="14" class="text-stone-500" />
                  {{ t('imageStudio.settings.image') }}
                </div>
                <select
                  v-model="defaultModel"
                  class="h-10 min-w-0 flex-1 rounded-xl border border-stone-200 bg-[var(--st-bg,#fff)] px-3 text-sm text-stone-900 outline-none dark:border-stone-800 dark:bg-stone-900 dark:text-stone-100"
                  :aria-label="t('imageStudio.settings.defaultImageModel')"
                >
                  <option v-if="modelOptions.length === 0" value="">
                    {{ t('imageStudio.model.empty') }}
                  </option>
                  <option v-for="model in modelOptions" :key="model" :value="model">
                    {{ model }}
                  </option>
                </select>
              </div>
              <div class="flex items-center gap-3 pt-0">
                <div class="flex w-16 shrink-0 items-center gap-2 text-sm font-medium sm:w-24">
                  <StudioIcon name="video" :size="14" class="text-stone-500" />
                  {{ t('imageStudio.settings.video') }}
                </div>
                <div class="h-10 flex-1 rounded-xl border border-stone-200 bg-stone-50/60 px-3 text-sm leading-10 text-stone-400 dark:border-stone-800 dark:bg-stone-900/50 dark:text-stone-500">
                  {{ t('imageStudio.settings.videoUnavailable') }}
                </div>
              </div>
            </div>

            <div
              v-else
              class="space-y-4 rounded-2xl border border-stone-200/70 bg-stone-100/40 px-4 py-4 dark:border-stone-800 dark:bg-stone-900/40"
            >
              <label class="block space-y-1 text-sm">
                <span class="block text-xs text-stone-500 dark:text-stone-400">
                  {{ t('imageStudio.settings.defaultCount') }}
                </span>
                <input
                  v-model.number="defaultCount"
                  type="number"
                  min="1"
                  max="10"
                  class="h-10 w-32 rounded-xl border border-stone-200 bg-[var(--st-bg,#fff)] px-3 text-sm text-stone-900 outline-none dark:border-stone-800 dark:bg-stone-900 dark:text-stone-100"
                  @change="clampCount"
                />
                <span class="mt-2 block text-xs leading-5 text-stone-500 dark:text-stone-400">
                  {{ t('imageStudio.settings.defaultCountHint') }}
                </span>
              </label>
              <div class="space-y-1 text-sm">
                <span class="block text-xs text-stone-500 dark:text-stone-400">
                  {{ t('imageStudio.settings.defaultLayout') }}
                </span>
                <div class="st-segment w-44">
                  <button
                    type="button"
                    class="st-segment-item"
                    :class="{ 'is-active': defaultLayout === 'side' }"
                    @click="defaultLayout = 'side'; persistAdvanced()"
                  >
                    {{ t('imageStudio.layout.side') }}
                  </button>
                  <button
                    type="button"
                    class="st-segment-item"
                    :class="{ 'is-active': defaultLayout === 'bottom' }"
                    @click="defaultLayout = 'bottom'; persistAdvanced()"
                  >
                    {{ t('imageStudio.layout.bottom') }}
                  </button>
                </div>
              </div>
            </div>
            <div class="mt-4 flex justify-end">
              <button
                type="button"
                class="st-btn st-btn-primary st-btn-lg"
                data-testid="studio-settings-done"
                @click="emit('close')"
              >
                {{ t('imageStudio.settings.done') }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
