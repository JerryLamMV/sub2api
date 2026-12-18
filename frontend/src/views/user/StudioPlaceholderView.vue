<script setup lang="ts">
/**
 * Studio 其他入口的占位页（我的画布 / 视频创作台 / 收件箱）。
 * 保持与目标站点一致的 studio 壳与空白状态视觉。
 */
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import StudioShell from '@/components/studio/StudioShell.vue'
import StudioIcon from '@/components/studio/StudioIcon.vue'

const { t } = useI18n()
const route = useRoute()

const meta = computed(() => {
  if (route.name === 'StudioCanvasPlaceholder') {
    return {
      icon: 'maximize-2',
      title: t('imageStudio.shell.navMyCanvas'),
      description: t('imageStudio.placeholders.canvasDesc')
    }
  }
  if (route.name === 'StudioVideoPlaceholder') {
    return {
      icon: 'video',
      title: t('imageStudio.shell.navVideo'),
      description: t('imageStudio.placeholders.videoDesc')
    }
  }
  return {
    icon: 'mail',
    title: t('imageStudio.shell.navInbox'),
    description: t('imageStudio.placeholders.inboxDesc')
  }
})
</script>

<template>
  <StudioShell>
    <main class="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
      <div class="flex min-h-[420px] flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-stone-300 bg-[var(--st-card)] p-8 text-center dark:border-stone-700">
        <div class="mb-4 flex size-14 items-center justify-center rounded-2xl border border-stone-200 bg-[var(--st-bg)] text-stone-400 dark:border-stone-800">
          <StudioIcon :name="meta.icon" :size="26" />
        </div>
        <h2 class="text-lg font-semibold text-stone-900 dark:text-stone-100">{{ meta.title }}</h2>
        <p class="mt-2 max-w-md text-sm leading-6 text-stone-500 dark:text-stone-400">
          {{ meta.description }}
        </p>
        <RouterLink
          to="/studio/image"
          class="st-btn st-btn-primary st-btn-lg mt-5"
          data-testid="studio-placeholder-go-image"
        >
          <StudioIcon name="image-plus" :size="15" />
          {{ t('imageStudio.shell.navImage') }}
        </RouterLink>
      </div>
    </main>
  </StudioShell>
</template>
