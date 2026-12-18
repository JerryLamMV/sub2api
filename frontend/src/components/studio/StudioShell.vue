<script setup lang="ts">
/**
 * Studio 独立应用壳（复刻无限画布工作台）：
 * 左侧可收起导航 + 主内容区 + 移动端抽屉 + 模型与设置弹窗。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useAppStore } from '@/stores'
import { useAuthStore } from '@/stores/auth'
import StudioIcon from './StudioIcon.vue'
import StudioSettingsDialog from './StudioSettingsDialog.vue'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const appStore = useAppStore()
const authStore = useAuthStore()

const COLLAPSED_KEY = 'infinite-canvas:sidebar-collapsed'
const collapsed = ref(localStorage.getItem(COLLAPSED_KEY) === '1')
const mobileOpen = ref(false)
const settingsOpen = ref(false)
const accountOpen = ref(false)
const isDark = ref(document.documentElement.classList.contains('dark'))

const brandName = computed(() => appStore.siteName || 'Sub2API')
const brandLogo = computed(() => appStore.siteLogo || '')
const userName = computed(() => authStore.user?.username || authStore.user?.email || '')
const userInitial = computed(() => {
  const name = userName.value.trim()
  if (!name) return '?'
  return name.slice(0, 1).toUpperCase()
})

const imageModels = computed<string[]>(() => {
  try {
    const raw = localStorage.getItem('imagestudio.known_models')
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
})

const primaryNav = computed(() => [
  { to: '/studio/assets', label: t('imageStudio.shell.navMyAssets'), icon: 'images' }
])

const toolNav = computed(() => [
  { to: '/studio/image', label: t('imageStudio.shell.navImage'), icon: 'image-plus' },
  { to: '/studio/prompts', label: t('imageStudio.shell.navPrompts'), icon: 'file-text' }
])

function isActive(path: string): boolean {
  if (path === '/studio/image') {
    return (
      route.path === '/studio/image' ||
      route.path === '/studio' ||
      route.path === '/studio/'
    )
  }
  return route.path === path || route.path.startsWith(`${path}/`)
}

function toggleCollapsed(): void {
  collapsed.value = !collapsed.value
  localStorage.setItem(COLLAPSED_KEY, collapsed.value ? '1' : '0')
}

function toggleTheme(): void {
  isDark.value = !isDark.value
  document.documentElement.classList.toggle('dark', isDark.value)
  document.documentElement.style.colorScheme = isDark.value ? 'dark' : 'light'
  localStorage.setItem('theme', isDark.value ? 'dark' : 'light')
}

function closeMobile(): void {
  mobileOpen.value = false
}

function openSettings(): void {
  mobileOpen.value = false
  accountOpen.value = false
  settingsOpen.value = true
}

function onAccountMenu(): void {
  accountOpen.value = !accountOpen.value
}

function closeAccountMenu(): void {
  accountOpen.value = false
}

async function logout(): Promise<void> {
  accountOpen.value = false
  try {
    await authStore.logout()
  } finally {
    void router.push('/login')
  }
}

function onWindowClick(): void {
  accountOpen.value = false
}

function onSettingsModelChange(): void {
  // ImageStudioView 通过自定义事件感知默认模型变化；这里不需要额外处理。
}

onMounted(() => {
  window.addEventListener('click', onWindowClick)
})

onBeforeUnmount(() => {
  window.removeEventListener('click', onWindowClick)
})
</script>

<template>
  <div class="studio-app flex h-dvh flex-col overflow-hidden bg-[var(--st-bg)] text-[var(--st-fg)]">
    <div class="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
      <aside
        class="relative flex h-16 shrink-0 items-center justify-between border-b border-stone-200 bg-[var(--st-sidebar)] px-3 text-[var(--st-fg)] transition-[width] duration-200 dark:border-stone-800 md:z-20 md:h-auto md:min-h-0 md:flex-col md:items-stretch md:justify-start md:border-b-0 md:border-r md:pb-5"
        :class="collapsed ? 'md:w-16' : 'md:w-48'"
      >
        <button
          type="button"
          class="hidden size-6 cursor-pointer items-center justify-center rounded-full border border-stone-200 bg-[var(--st-bg)] text-stone-500 shadow-sm transition-colors hover:bg-stone-100 hover:text-stone-900 dark:border-stone-800 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100 md:absolute md:-right-3 md:top-[58px] md:z-20 md:inline-flex"
          :aria-label="collapsed ? t('imageStudio.shell.expand') : t('imageStudio.shell.collapse')"
          :title="collapsed ? t('imageStudio.shell.expand') : t('imageStudio.shell.collapse')"
          @click="toggleCollapsed"
        >
          <StudioIcon :name="collapsed ? 'panel-left-open' : 'panel-left-close'" :size="14" />
        </button>

        <div class="flex shrink-0 items-center overflow-hidden px-2 md:h-[86px]">
          <RouterLink
            to="/studio/image"
            :aria-label="t('imageStudio.shell.homeAria')"
            :title="brandName"
            class="inline-flex items-center gap-2 overflow-hidden text-stone-900 dark:text-stone-100"
          >
            <img
              v-if="brandLogo"
              :src="brandLogo"
              alt=""
              class="size-6 shrink-0 rounded object-contain"
            />
            <span
              v-else
              class="flex size-6 shrink-0 items-center justify-center rounded-md bg-stone-900 text-stone-50 dark:bg-stone-100 dark:text-stone-900"
            >
              <StudioIcon name="image-plus" :size="15" />
            </span>
            <span
              class="whitespace-nowrap text-lg font-semibold leading-none tracking-tight transition-opacity duration-150"
              :class="collapsed ? 'md:w-0 md:overflow-hidden md:opacity-0' : ''"
            >
              {{ brandName }}
            </span>
          </RouterLink>
          <button
            type="button"
            class="ml-3 inline-flex size-8 shrink-0 items-center justify-center text-stone-500 transition hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 md:hidden"
            :aria-label="t('imageStudio.shell.openMenu')"
            :title="t('imageStudio.shell.openMenu')"
            @click="mobileOpen = true"
          >
            <StudioIcon name="menu" :size="20" />
          </button>
        </div>

        <nav class="hidden min-h-0 flex-1 space-y-6 overflow-y-auto md:block" :aria-label="t('imageStudio.shell.mainNav')">
          <div class="space-y-1">
            <RouterLink
              v-for="item in primaryNav"
              :key="item.to"
              :to="item.to"
              class="st-sidebar-link"
              :class="{ 'is-active': isActive(item.to) }"
              :title="collapsed ? item.label : undefined"
            >
              <StudioIcon :name="item.icon" :size="16" class="shrink-0" />
              <span class="st-sidebar-collapsed-label" :class="collapsed ? 'md:w-0 md:overflow-hidden' : ''">
                {{ item.label }}
              </span>
            </RouterLink>
          </div>
          <div class="space-y-1">
            <div class="relative flex h-5 items-center overflow-hidden px-3">
              <span
                class="whitespace-nowrap text-[11px] text-stone-500 transition-opacity duration-150 dark:text-stone-400"
                :class="collapsed ? 'md:w-0 md:overflow-hidden md:opacity-0' : ''"
              >
                {{ t('imageStudio.shell.navGroupCreate') }}
              </span>
              <span
                v-if="collapsed"
                class="pointer-events-none absolute inset-x-2 top-1/2 hidden h-px bg-stone-200 md:block dark:bg-stone-800"
              ></span>
            </div>
            <RouterLink
              v-for="item in toolNav"
              :key="item.to"
              :to="item.to"
              class="st-sidebar-link"
              :class="{ 'is-active': isActive(item.to) }"
              :title="collapsed ? item.label : undefined"
            >
              <StudioIcon :name="item.icon" :size="16" class="shrink-0" />
              <span class="st-sidebar-collapsed-label" :class="collapsed ? 'md:w-0 md:overflow-hidden' : ''">
                {{ item.label }}
              </span>
            </RouterLink>
          </div>
        </nav>

        <div class="flex shrink-0 items-center gap-1 pr-3 md:mt-auto md:block md:pr-0 md:pt-6">
          <RouterLink
            :to="'/studio/inbox'"
            class="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center text-stone-500 transition-colors hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 md:flex md:size-auto md:min-h-10 md:w-full md:justify-start md:gap-3 md:rounded-md md:px-3 md:text-sm md:hover:bg-stone-100 dark:md:hover:bg-stone-800"
            :aria-label="t('imageStudio.shell.navInbox')"
            :title="collapsed ? t('imageStudio.shell.navInbox') : t('imageStudio.shell.navInbox')"
          >
            <StudioIcon name="mail" :size="16" class="shrink-0" />
            <span
              class="hidden whitespace-nowrap transition-opacity duration-150 md:inline"
              :class="collapsed ? 'md:w-0 md:overflow-hidden md:opacity-0' : ''"
            >
              {{ t('imageStudio.shell.navInbox') }}
            </span>
          </RouterLink>
          <button
            type="button"
            class="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center text-stone-500 transition-colors hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 md:flex md:size-auto md:min-h-10 md:w-full md:justify-start md:gap-3 md:rounded-md md:px-3 md:text-sm md:hover:bg-stone-100 dark:md:hover:bg-stone-800"
            :aria-label="t('imageStudio.shell.navSettings')"
            :title="t('imageStudio.shell.navSettings')"
            @click="openSettings"
          >
            <StudioIcon name="settings-2" :size="16" class="shrink-0" />
            <span
              class="hidden whitespace-nowrap transition-opacity duration-150 md:inline"
              :class="collapsed ? 'md:w-0 md:overflow-hidden md:opacity-0' : ''"
            >
              {{ t('imageStudio.shell.navSettings') }}
            </span>
          </button>

          <div class="md:mt-2 md:flex md:items-center md:overflow-hidden md:border-t md:border-stone-200 md:pl-1.5 md:pt-3 dark:md:border-stone-800">
            <div class="inline-flex shrink-0 items-center gap-1">
              <button
                type="button"
                class="inline-flex size-7 shrink-0 items-center justify-center text-stone-600 transition hover:text-stone-950 dark:text-stone-300 dark:hover:text-white"
                :aria-label="isDark ? t('imageStudio.theme.toLight') : t('imageStudio.theme.toDark')"
                :title="isDark ? t('imageStudio.theme.toLight') : t('imageStudio.theme.toDark')"
                @click="toggleTheme"
              >
                <StudioIcon :name="isDark ? 'sun' : 'moon'" :size="16" />
              </button>
              <RouterLink
                to="/dashboard"
                class="px-2 text-sm text-stone-700 transition hover:text-stone-950 dark:text-stone-200 dark:hover:text-white"
                :class="collapsed ? 'md:w-0 md:overflow-hidden md:px-0 md:opacity-0' : ''"
                :title="t('imageStudio.shell.appPlaza')"
              >
                {{ t('imageStudio.shell.appPlaza') }}
              </RouterLink>
              <div class="relative">
                <button
                  type="button"
                  class="flex size-7 shrink-0 items-center justify-center rounded-full bg-transparent p-0 text-[11px] font-semibold text-stone-800 transition hover:text-stone-950 dark:text-stone-100 dark:hover:text-white"
                  :aria-label="t('imageStudio.shell.accountMenu')"
                  :title="userName"
                  @click.stop="onAccountMenu"
                >
                  <span class="flex size-6 items-center justify-center rounded-full border border-stone-300 text-[11px] font-semibold dark:border-stone-700">
                    {{ userInitial }}
                  </span>
                </button>
                <div
                  v-if="accountOpen"
                  class="absolute bottom-9 right-0 z-50 w-44 overflow-hidden rounded-lg border border-stone-200 bg-white py-1 text-sm shadow-xl dark:border-stone-800 dark:bg-stone-950"
                  @click.stop
                >
                  <div class="truncate border-b border-stone-200 px-3 py-2 text-xs text-stone-500 dark:border-stone-800 dark:text-stone-400">
                    {{ userName || t('imageStudio.shell.account') }}
                  </div>
                  <RouterLink
                    to="/profile"
                    class="flex items-center gap-2 px-3 py-2 text-stone-700 transition hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-900"
                    @click="closeAccountMenu"
                  >
                    <StudioIcon name="user" :size="14" />
                    {{ t('imageStudio.shell.profile') }}
                  </RouterLink>
                  <RouterLink
                    to="/keys"
                    class="flex items-center gap-2 px-3 py-2 text-stone-700 transition hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-900"
                    @click="closeAccountMenu"
                  >
                    <StudioIcon name="link" :size="14" />
                    {{ t('imageStudio.shell.myKeys') }}
                  </RouterLink>
                  <button
                    type="button"
                    class="flex w-full items-center gap-2 px-3 py-2 text-left text-red-600 transition hover:bg-stone-100 dark:text-red-400 dark:hover:bg-stone-900"
                    @click="logout"
                  >
                    <StudioIcon name="log-out" :size="14" />
                    {{ t('imageStudio.shell.logout') }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </aside>

      <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <slot />
      </div>
    </div>

    <!-- 移动端导航抽屉 -->
    <div v-if="mobileOpen" class="fixed inset-0 z-[90] md:hidden">
      <div class="absolute inset-0 bg-black/50" @click="closeMobile"></div>
      <div class="absolute inset-y-0 left-0 flex w-64 flex-col bg-[var(--st-sidebar)] p-3 text-[var(--st-fg)] shadow-2xl">
        <div class="flex items-center justify-between px-1 pb-4">
          <span class="flex items-center gap-2 text-lg font-semibold">
            <StudioIcon name="image-plus" :size="18" />
            {{ brandName }}
          </span>
          <button
            type="button"
            class="inline-flex size-8 items-center justify-center rounded-md text-stone-500 transition hover:bg-stone-100 dark:hover:bg-stone-800"
            :aria-label="t('imageStudio.actions.close')"
            @click="closeMobile"
          >
            <StudioIcon name="x" :size="16" />
          </button>
        </div>
        <nav class="min-h-0 flex-1 space-y-6 overflow-y-auto">
          <div class="space-y-1">
            <RouterLink
              v-for="item in primaryNav"
              :key="`m-${item.to}`"
              :to="item.to"
              class="st-sidebar-link"
              :class="{ 'is-active': isActive(item.to) }"
              @click="closeMobile"
            >
              <StudioIcon :name="item.icon" :size="16" />
              {{ item.label }}
            </RouterLink>
          </div>
          <div class="space-y-1">
            <div class="px-3 text-[11px] text-stone-500 dark:text-stone-400">
              {{ t('imageStudio.shell.navGroupCreate') }}
            </div>
            <RouterLink
              v-for="item in toolNav"
              :key="`m-${item.to}`"
              :to="item.to"
              class="st-sidebar-link"
              :class="{ 'is-active': isActive(item.to) }"
              @click="closeMobile"
            >
              <StudioIcon :name="item.icon" :size="16" />
              {{ item.label }}
            </RouterLink>
          </div>
        </nav>
        <button
          type="button"
          class="mt-3 flex min-h-10 w-full items-center gap-3 rounded-md px-3 text-sm text-stone-500 transition hover:bg-stone-100 dark:hover:bg-stone-800"
          @click="openSettings"
        >
          <StudioIcon name="settings-2" :size="16" />
          {{ t('imageStudio.shell.navSettings') }}
        </button>
      </div>
    </div>

    <StudioSettingsDialog
      :show="settingsOpen"
      :image-models="imageModels"
      @close="settingsOpen = false"
      @update:default-model="onSettingsModelChange"
    />
  </div>
</template>
