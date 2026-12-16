<template>
  <AppLayout>
    <div class="mx-auto max-w-5xl space-y-6">
      <!-- Page header -->
      <div>
        <h1 class="text-xl font-semibold text-gray-900 dark:text-gray-100">
          {{ t('imageStudio.title') }}
        </h1>
        <p class="mt-1 text-sm text-gray-600 dark:text-gray-300">
          {{ t('imageStudio.description') }}
        </p>
      </div>

      <!-- 没有可用 Key：整页空状态 -->
      <EmptyState
        v-if="!keysLoading && usableKeys.length === 0"
        :title="t('imageStudio.emptyKeys.title')"
        :description="t('imageStudio.emptyKeys.description')"
        :action-text="t('imageStudio.emptyKeys.goToKeys')"
        action-to="/keys"
        :action-icon="false"
      />

      <!-- 有可用 Key：一期参数区骨架，后续任务补齐完整工作台 -->
      <div v-else-if="!keysLoading" class="card space-y-4 p-4 md:p-6">
        <TextArea
          v-model="prompt"
          :label="t('imageStudio.prompt.label')"
          :placeholder="t('imageStudio.prompt.placeholder')"
          :rows="5"
        />
        <div class="flex justify-end">
          <button type="button" class="btn btn-primary">
            {{ t('imageStudio.actions.generate', { count: 1 }) }}
          </button>
        </div>
      </div>
    </div>
  </AppLayout>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AppLayout from '@/components/layout/AppLayout.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import TextArea from '@/components/common/TextArea.vue'
import { fetchActiveApiKeys } from '@/api/imageStudio'
import { getImageStudioKeyBlockReason } from '@/utils/imageStudio/keys'
import { useImageStudioAccess } from '@/composables/useImageStudioAccess'
import type { ApiKey } from '@/types'

const { t } = useI18n()
const { refreshImageStudioAccess } = useImageStudioAccess()

const keys = ref<ApiKey[]>([])
const keysLoading = ref(true)
const prompt = ref('')

const usableKeys = computed(() =>
  keys.value.filter((key) => key.status === 'active' && getImageStudioKeyBlockReason(key) === null)
)

async function loadKeys(): Promise<void> {
  keysLoading.value = true
  try {
    keys.value = await fetchActiveApiKeys()
  } catch {
    // 拉取失败不能卡在加载态：回退到空状态，用户重进页面时会重试。
    keys.value = []
  } finally {
    keysLoading.value = false
  }
}

onMounted(async () => {
  await loadKeys()
  // 用最新结果刷新侧边栏入口的显示开关。
  void refreshImageStudioAccess(true)
})
</script>
