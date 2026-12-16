import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ImageStudioView from '../ImageStudioView.vue'
import { fetchActiveApiKeys } from '@/api/imageStudio'
import type { ApiKey } from '@/types'

vi.mock('@/components/layout/AppLayout.vue', () => ({ default: { template: '<div><slot /></div>' } }))
vi.mock('vue-router', () => ({
  useRoute: () => ({ path: '/studio', params: {} }),
  useRouter: () => ({ push: vi.fn() }),
  RouterLink: { template: '<a><slot /></a>' }
}))
// api/imageStudio 走 importActual 后会引入真实的 @/i18n，这里需要保留 vue-i18n 的其余导出
vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return { ...actual, useI18n: () => ({ t: (key: string) => key, locale: { value: 'en' } }) }
})
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ isAuthenticated: true }) }))
vi.mock('@/api/imageStudio', async () => {
  const actual = await vi.importActual<typeof import('@/api/imageStudio')>('@/api/imageStudio')
  return {
    ...actual,
    fetchActiveApiKeys: vi.fn(),
    fetchGatewayModels: vi.fn(),
    postImageGeneration: vi.fn()
  }
})
const { showError } = vi.hoisted(() => ({ showError: vi.fn() }))
vi.mock('@/stores', () => ({
  useAppStore: () => ({
    showSuccess: vi.fn(),
    showError,
    showInfo: vi.fn(),
    showWarning: vi.fn()
  })
}))

const fetchActiveApiKeysMock = vi.mocked(fetchActiveApiKeys)

const wrappers: ReturnType<typeof mount>[] = []

// EmptyState renders its action through <component :is="'RouterLink'">, so the
// string-resolved component must be registered app-wide for the mount.
function mountPage() {
  const wrapper = mount(ImageStudioView, {
    global: {
      components: { RouterLink: { template: '<a><slot /></a>' } },
      stubs: { Icon: true }
    }
  })
  wrappers.push(wrapper)
  return wrapper
}

function usableOpenaiKey(): ApiKey {
  return {
    status: 'active',
    group: { platform: 'openai', allow_image_generation: true }
  } as ApiKey
}

function geminiKey(): ApiKey {
  return {
    status: 'active',
    group: { platform: 'gemini', allow_image_generation: true }
  } as ApiKey
}

beforeEach(() => {
  fetchActiveApiKeysMock.mockReset()
  showError.mockClear()
})

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
})

describe('ImageStudioView key access gating', () => {
  it('shows the empty-key state with a /keys link when the user has no keys at all', async () => {
    fetchActiveApiKeysMock.mockResolvedValue([])
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.text()).toContain('imageStudio.emptyKeys.title')
    expect(wrapper.text()).toContain('imageStudio.emptyKeys.description')
    const link = wrapper.find('a')
    expect(link.exists()).toBe(true)
    expect(link.attributes('to')).toBe('/keys')
    expect(link.text()).toContain('imageStudio.emptyKeys.goToKeys')
    expect(wrapper.text()).not.toContain('imageStudio.actions.generate')
  })

  it('shows the empty-key state when the only key sits on an unsupported gemini group', async () => {
    fetchActiveApiKeysMock.mockResolvedValue([geminiKey()])
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.text()).toContain('imageStudio.emptyKeys.title')
    const link = wrapper.find('a')
    expect(link.exists()).toBe(true)
    expect(link.attributes('to')).toBe('/keys')
    expect(wrapper.text()).not.toContain('imageStudio.actions.generate')
  })

  it('shows the prompt area and generate button when a usable openai key exists', async () => {
    fetchActiveApiKeysMock.mockResolvedValue([usableOpenaiKey()])
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('textarea').exists()).toBe(true)
    const generateButton = wrapper
      .findAll('button')
      .find((button) => button.text().includes('imageStudio.actions.generate'))
    expect(generateButton).toBeDefined()
    expect(wrapper.text()).not.toContain('imageStudio.emptyKeys.title')
  })

  it('shows a generic error toast but keeps the empty state when loading keys fails', async () => {
    fetchActiveApiKeysMock.mockRejectedValue(new Error('network down'))
    const wrapper = mountPage()
    await flushPromises()

    // 加载失败与「真的没有 Key」区分开：提示一次错误，但空状态照常渲染
    expect(showError).toHaveBeenCalledTimes(1)
    expect(showError).toHaveBeenCalledWith('imageStudio.errors.generic')
    expect(wrapper.text()).toContain('imageStudio.emptyKeys.title')
    expect(wrapper.text()).toContain('imageStudio.emptyKeys.description')
    const link = wrapper.find('a')
    expect(link.exists()).toBe(true)
    expect(link.attributes('to')).toBe('/keys')
  })
})
