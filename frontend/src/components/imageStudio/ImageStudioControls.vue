<template>
  <div :class="isBottom ? 'flex flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-start lg:gap-6' : 'space-y-4'">
    <!-- 提示词 -->
    <div :class="isBottom ? 'min-w-[280px] flex-1' : ''">
      <TextArea
        :model-value="draft.prompt"
        :label="t('imageStudio.prompt.label')"
        :placeholder="t('imageStudio.prompt.placeholder')"
        required
        :rows="5"
        @update:model-value="setPrompt"
        @keydown="onPromptKeydown"
      />
      <div class="mt-1 flex justify-end">
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          data-testid="studio-prompt-clear"
          @click="clearPrompt"
        >
          {{ t('imageStudio.prompt.clear') }}
        </button>
      </div>
    </div>

    <!-- Key + 模型：side 纵向堆叠，bottom 成为横向行里的一节 -->
    <div :class="isBottom ? 'space-y-4 lg:w-72' : 'space-y-4'">
      <!-- API Key：不可用的置灰并写明原因 -->
      <div>
        <label class="input-label mb-1.5 block" for="studio-key-select">
          {{ t('imageStudio.key.label') }}
        </label>
        <Select
          id="studio-key-select"
          v-model="selectedKeyId"
          :options="keyOptions"
          :aria-label="t('imageStudio.key.label')"
        />
      </div>

      <!-- 模型 + 显示全部开关 -->
      <div>
        <label class="input-label mb-1.5 block" for="studio-model-select">
          {{ t('imageStudio.model.label') }}
        </label>
        <div class="flex items-center gap-3">
          <div class="min-w-0 flex-1">
            <Select
              id="studio-model-select"
              :model-value="draft.model || null"
              :options="modelOptions"
              :loading="loadingModels"
              :aria-label="t('imageStudio.model.label')"
              @update:model-value="setModel"
            />
          </div>
          <label class="flex flex-shrink-0 cursor-pointer items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
            <Toggle v-model="showAll" data-testid="studio-show-all-toggle" />
            {{ t('imageStudio.model.showAll') }}
          </label>
        </div>
        <p v-if="showModelEmptyHint" class="input-hint mt-1.5">
          {{ t('imageStudio.model.empty') }}
        </p>
      </div>
    </div>

    <!-- 规格面板：生成中锁定 -->
    <div :class="isBottom ? 'lg:min-w-[360px] lg:flex-1' : ''">
      <ImageStudioSpecs v-model:draft="draft" :model="draft.model" :disabled="running" :layout="layout" />
    </div>

    <!-- 生成 / 取消 -->
    <div :class="isBottom ? 'space-y-2 lg:w-56 lg:shrink-0' : 'space-y-2'">
      <button
        type="button"
        class="btn btn-primary w-full"
        data-testid="studio-generate"
        :disabled="running"
        @click="emit('generate')"
      >
        {{ t('imageStudio.actions.generate', { count: draft.count }) }}
      </button>
      <div v-if="running" class="flex items-center justify-between gap-3">
        <span class="text-sm text-gray-600 dark:text-gray-300">
          {{ t('imageStudio.actions.generating', { seconds: elapsedSeconds }) }}
        </span>
        <button
          type="button"
          class="btn btn-secondary"
          data-testid="studio-cancel"
          @click="emit('cancel')"
        >
          {{ t('imageStudio.actions.cancel') }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import ImageStudioSpecs from '@/components/imageStudio/ImageStudioSpecs.vue'
import Select from '@/components/common/Select.vue'
import TextArea from '@/components/common/TextArea.vue'
import Toggle from '@/components/common/Toggle.vue'
import type { SelectOption } from '@/components/common/Select.vue'
import type { ApiKey } from '@/types'
import { filterImageModels } from '@/utils/imageStudio/models'
import { getImageStudioKeyBlockReason } from '@/utils/imageStudio/keys'
import type { ImageStudioKeyBlockReason } from '@/utils/imageStudio/keys'
import type { ImageStudioDraft } from '@/utils/imageStudio/specs'

interface Props {
  keys: ApiKey[]
  models: string[]
  loadingModels: boolean
  running: boolean
  elapsedSeconds: number
  /** side = 面板内纵向堆叠；bottom = 面板贴底时排成一行 */
  layout?: 'side' | 'bottom'
}

const props = withDefaults(defineProps<Props>(), { layout: 'side' })

const isBottom = computed(() => props.layout === 'bottom')

const emit = defineEmits<{
  (e: 'generate'): void
  (e: 'cancel'): void
}>()

// 三个 v-model 都整对象/整值替换更新
const draft = defineModel<ImageStudioDraft>('draft', { required: true })
const selectedKeyId = defineModel<number | null>('selectedKeyId', { required: true })
const showAll = defineModel<boolean>('showAll', { required: true })

const { t } = useI18n()

// 显式映射，方便 grep；SelectOption 没有 hint 字段，原因写进 label
const KEY_BLOCK_REASON_KEYS: Record<ImageStudioKeyBlockReason, string> = {
  group_missing: 'imageStudio.key.unusable.groupMissing',
  image_disabled: 'imageStudio.key.unusable.imageDisabled',
  platform_unsupported: 'imageStudio.key.unusable.platformUnsupported'
}

const keyOptions = computed<SelectOption[]>(() =>
  props.keys.map((key) => {
    const reason = getImageStudioKeyBlockReason(key)
    // 分组名与 group_id 都缺失时省略「·」分隔段，避免渲染出字面量 null
    const groupLabel = key.group?.name || key.group_id
    const baseLabel = groupLabel ? `${key.name} · ${groupLabel}` : key.name
    if (reason === null) {
      return { value: key.id, label: baseLabel, disabled: false }
    }
    return {
      value: key.id,
      label: `${baseLabel} — ${t(KEY_BLOCK_REASON_KEYS[reason])}`,
      disabled: true
    }
  })
)

const modelOptions = computed<SelectOption[]>(() => {
  const options = filterImageModels(props.models, showAll.value).map((id) => ({ value: id, label: id }))
  // 复用/重试带回的模型可能不在当前 Key 的目录里：补进选项，让用户看到将要发送的模型而不是 placeholder
  const current = draft.value.model
  if (current && !options.some((option) => option.value === current)) {
    options.unshift({ value: current, label: current })
  }
  return options
})

// 有模型列表但没识别出生图模型时提示打开「显示全部」
const showModelEmptyHint = computed(
  () => props.models.length > 0 && modelOptions.value.length === 0
)

function setPrompt(value: string): void {
  draft.value = { ...draft.value, prompt: value }
}

function clearPrompt(): void {
  draft.value = { ...draft.value, prompt: '' }
}

function setModel(value: string | number | boolean | null): void {
  draft.value = { ...draft.value, model: typeof value === 'string' ? value : '' }
}

// Ctrl/Cmd + Enter 生成（生成中不触发，由取消按钮负责）
function onPromptKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter') return
  if (!(event.ctrlKey || event.metaKey)) return
  if (props.running) return
  emit('generate')
}
</script>
