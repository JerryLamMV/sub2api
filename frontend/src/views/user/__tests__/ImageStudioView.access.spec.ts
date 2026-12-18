import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ImageStudioView from '../ImageStudioView.vue'
import Select from '@/components/common/Select.vue'
import type { SelectOption } from '@/components/common/Select.vue'
import {
  createImageStudioKey,
  fetchActiveApiKeys,
  fetchAvailableGroups,
  fetchGatewayModels
} from '@/api/imageStudio'
import type { ApiKey, Group } from '@/types'

vi.mock('@/components/layout/AppLayout.vue', () => ({ default: { template: '<div><slot /></div>' } }))
vi.mock('@/components/studio/StudioShell.vue', () => ({ default: { template: '<div><slot /></div>' } }))
// BaseDialog 用 Teleport 挂到 body，这里替换成同步渲染的桩，便于断言弹窗内容
vi.mock('@/components/common/BaseDialog.vue', () => ({
  default: {
    props: ['show', 'title', 'width'],
    emits: ['close'],
    template:
      '<div v-if="show" data-testid="studio-autokey-dialog"><button data-testid="studio-autokey-close" @click="$emit(\'close\')">x</button><h3>{{ title }}</h3><slot /><slot name="footer" /></div>'
  }
}))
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
    fetchAvailableGroups: vi.fn(),
    createImageStudioKey: vi.fn(),
    fetchGatewayModels: vi.fn(),
    postImageGeneration: vi.fn()
  }
})
vi.mock('@/api/keys', () => ({ keysAPI: { list: vi.fn(), create: vi.fn() } }))
vi.mock('@/api/groups', () => ({ userGroupsAPI: { getAvailable: vi.fn() } }))
vi.mock('@/api/imageStudioServer', () => ({
  listStudioJobs: vi.fn(async () => ({ items: [], total: 0, page: 1, page_size: 10, pages: 1 })),
  listStudioTemplates: vi.fn(async () => []),
  listStudioAssets: vi.fn(async () => ({ items: [], total: 0, page: 1, page_size: 16, pages: 1 })),
  getStudioJob: vi.fn(),
  createStudioJob: vi.fn(),
  cancelStudioJob: vi.fn(),
  deleteStudioJob: vi.fn(),
  deleteStudioAsset: vi.fn(),
  fetchStudioAssetBlob: vi.fn(),
  fetchStudioInputBlob: vi.fn(),
  createStudioTemplate: vi.fn(),
  updateStudioTemplate: vi.fn(),
  deleteStudioTemplate: vi.fn(),
  useStudioTemplate: vi.fn()
}))
const { showError, showSuccess } = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))
vi.mock('@/stores', () => ({
  useAppStore: () => ({
    showSuccess,
    showError,
    showInfo: vi.fn(),
    showWarning: vi.fn()
  })
}))

const fetchActiveApiKeysMock = vi.mocked(fetchActiveApiKeys)
const fetchAvailableGroupsMock = vi.mocked(fetchAvailableGroups)
const createImageStudioKeyMock = vi.mocked(createImageStudioKey)
const fetchGatewayModelsMock = vi.mocked(fetchGatewayModels)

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

function usableOpenaiKey(overrides: Partial<Pick<ApiKey, 'id' | 'key' | 'name'>> = {}): ApiKey {
  return {
    id: 1,
    user_id: 1,
    key: 'sk-test',
    name: 'Key A',
    group_id: 11,
    status: 'active',
    group: { name: 'OpenAI 组', platform: 'openai', allow_image_generation: true },
    ...overrides
  } as ApiKey
}

function geminiKey(): ApiKey {
  return {
    status: 'active',
    group: { platform: 'gemini', allow_image_generation: true }
  } as ApiKey
}

function eligibleGroup(overrides: Partial<Group> = {}): Group {
  return {
    id: 3,
    name: '生图分组',
    status: 'active',
    platform: 'openai',
    allow_image_generation: true,
    ...overrides
  } as Group
}

function findButton(wrapper: ReturnType<typeof mount>, label: string) {
  return wrapper.findAll('button').find((button) => button.text().includes(label))
}

beforeEach(() => {
  localStorage.clear()
  fetchActiveApiKeysMock.mockReset()
  fetchAvailableGroupsMock.mockReset()
  createImageStudioKeyMock.mockReset()
  fetchGatewayModelsMock.mockReset()
  showError.mockClear()
  showSuccess.mockClear()
})

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
})

describe('ImageStudioView auto-create key dialog', () => {
  it('goes straight to the workspace without the dialog when a usable key exists', async () => {
    fetchActiveApiKeysMock.mockResolvedValue([usableOpenaiKey()])
    fetchGatewayModelsMock.mockResolvedValue(['gpt-image-2'])
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('[data-testid="studio-autokey-dialog"]').exists()).toBe(false)
    expect(wrapper.find('textarea').exists()).toBe(true)
    const generateButton = findButton(wrapper, 'imageStudio.actions.generate')
    expect(generateButton).toBeDefined()
    // 有可用 Key 时不取候选分组、不创建
    expect(fetchAvailableGroupsMock).not.toHaveBeenCalled()
    expect(createImageStudioKeyMock).not.toHaveBeenCalled()
  })

  it('one eligible group: dialog opens with no generate button; confirm creates, reloads and selects the new key', async () => {
    const group = eligibleGroup({ id: 3 })
    const newKey = usableOpenaiKey({ id: 5, key: 'sk-new', name: '生图工作台' })
    fetchActiveApiKeysMock.mockResolvedValueOnce([geminiKey()]).mockResolvedValueOnce([newKey])
    fetchAvailableGroupsMock.mockResolvedValue([group])
    createImageStudioKeyMock.mockResolvedValue(newKey)
    fetchGatewayModelsMock.mockResolvedValue(['gpt-image-2'])
    const wrapper = mountPage()
    await flushPromises()

    // 弹窗出现；工作台未出现
    expect(wrapper.find('[data-testid="studio-autokey-dialog"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('imageStudio.autoKey.title')
    expect(wrapper.text()).toContain('imageStudio.autoKey.message')
    expect(wrapper.text()).not.toContain('imageStudio.actions.generate')
    // 只有一个候选分组：没有分组下拉
    expect(wrapper.findComponent(Select).exists()).toBe(false)

    const confirm = findButton(wrapper, 'imageStudio.autoKey.confirm')
    expect(confirm).toBeDefined()
    await confirm!.trigger('click')
    await flushPromises()

    // 恰好一次创建，名称与分组正确
    expect(createImageStudioKeyMock).toHaveBeenCalledTimes(1)
    expect(createImageStudioKeyMock).toHaveBeenCalledWith(group, 'imageStudio.title')
    // 创建后重新拉 Key
    expect(fetchActiveApiKeysMock).toHaveBeenCalledTimes(2)
    expect(showSuccess).toHaveBeenCalledWith('imageStudio.autoKey.created')
    // 新 Key 被选中：进入工作台
    expect(wrapper.find('[data-testid="studio-autokey-dialog"]').exists()).toBe(false)
    expect(wrapper.find('textarea').exists()).toBe(true)
    expect(findButton(wrapper, 'imageStudio.actions.generate')).toBeDefined()
    expect(fetchGatewayModelsMock).toHaveBeenCalledWith('sk-new')
    expect(localStorage.getItem('imagestudio.key_id')).toBe('5')
  })

  it('two eligible groups: the dialog shows a group select defaulting to the first eligible group', async () => {
    const first = eligibleGroup({ id: 3, name: 'G1' })
    const second = eligibleGroup({ id: 4, name: 'G2', platform: 'grok' })
    fetchActiveApiKeysMock.mockResolvedValue([])
    fetchAvailableGroupsMock.mockResolvedValue([first, second])
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('[data-testid="studio-autokey-dialog"]').exists()).toBe(true)
    const groupSelect = wrapper
      .findAllComponents(Select)
      .find((candidate) => candidate.props('id') === 'studio-auto-group-select')
    expect(groupSelect).toBeDefined()
    const options = groupSelect!.props('options') as SelectOption[]
    expect(options.map((option) => option.value)).toEqual([3, 4])
    expect(groupSelect!.props('modelValue')).toBe(3)
    expect(createImageStudioKeyMock).not.toHaveBeenCalled()
  })

  it('no eligible group: the dialog explains and offers no create button', async () => {
    fetchActiveApiKeysMock.mockResolvedValue([])
    fetchAvailableGroupsMock.mockResolvedValue([
      eligibleGroup({ id: 9, platform: 'gemini' }),
      eligibleGroup({ id: 10, allow_image_generation: false })
    ])
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('[data-testid="studio-autokey-dialog"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('imageStudio.autoKey.noneAvailable')
    expect(wrapper.text()).toContain('imageStudio.autoKey.later')
    expect(wrapper.text()).not.toContain('imageStudio.autoKey.confirm')
    expect(wrapper.text()).not.toContain('imageStudio.autoKey.message')
    expect(createImageStudioKeyMock).not.toHaveBeenCalled()
  })

  it('keeps the dialog closed and shows a generic error toast when loading groups fails', async () => {
    fetchActiveApiKeysMock.mockResolvedValue([])
    fetchAvailableGroupsMock.mockRejectedValue(new Error('network down'))
    const wrapper = mountPage()
    await flushPromises()

    // 取分组失败 ≠ 「这个实例没有生图分组」：弹窗保持关闭，只提示一次错误，空状态照常
    expect(wrapper.find('[data-testid="studio-autokey-dialog"]').exists()).toBe(false)
    expect(showError).toHaveBeenCalledTimes(1)
    expect(showError).toHaveBeenCalledWith('imageStudio.errors.generic')
    expect(createImageStudioKeyMock).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('imageStudio.emptyKeys.title')
    expect(wrapper.text()).not.toContain('imageStudio.autoKey.noneAvailable')
    // 空状态的「自动创建」按钮保留，作为手动重试入口
    expect(wrapper.get('[data-testid="studio-empty-auto-create"]').exists()).toBe(true)
  })

  it('ignores re-opening while a group fetch is already in flight', async () => {
    fetchActiveApiKeysMock.mockResolvedValue([])
    let resolveFetch!: (groups: Group[]) => void
    fetchAvailableGroupsMock.mockImplementation(
      () =>
        new Promise<Group[]>((resolve) => {
          resolveFetch = resolve
        })
    )
    const wrapper = mountPage()
    await flushPromises()

    // 第一次请求还在途时再点一次：第二次调用被忽略
    const autoCreate = wrapper.get('[data-testid="studio-empty-auto-create"]')
    await autoCreate.trigger('click')
    await autoCreate.trigger('click')
    resolveFetch([eligibleGroup()])
    await flushPromises()

    expect(fetchAvailableGroupsMock).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="studio-autokey-dialog"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('imageStudio.autoKey.message')
    expect(createImageStudioKeyMock).not.toHaveBeenCalled()
  })

  it('later: closes the dialog and shows the empty state; the auto-create button re-opens it and close works too', async () => {
    fetchActiveApiKeysMock.mockResolvedValue([])
    fetchAvailableGroupsMock.mockResolvedValue([eligibleGroup()])
    const wrapper = mountPage()
    await flushPromises()

    const later = findButton(wrapper, 'imageStudio.autoKey.later')
    expect(later).toBeDefined()
    await later!.trigger('click')

    expect(wrapper.find('[data-testid="studio-autokey-dialog"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('imageStudio.emptyKeys.title')
    expect(wrapper.text()).toContain('imageStudio.emptyKeys.description')
    const autoCreate = wrapper.get('[data-testid="studio-empty-auto-create"]')
    expect(autoCreate.text()).toContain('imageStudio.emptyKeys.autoCreate')
    const link = wrapper
      .findAll('a')
      .find((candidate) => candidate.attributes('to') === '/keys')
    expect(link).toBeDefined()
    expect(link!.text()).toContain('imageStudio.emptyKeys.goToKeys')

    // 空状态按钮重新打开弹窗：重新取候选分组
    fetchAvailableGroupsMock.mockClear()
    await autoCreate.trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="studio-autokey-dialog"]').exists()).toBe(true)
    expect(fetchAvailableGroupsMock).toHaveBeenCalledTimes(1)

    // @close（右上角 X / Esc）同样关闭弹窗
    await wrapper.get('[data-testid="studio-autokey-close"]').trigger('click')
    expect(wrapper.find('[data-testid="studio-autokey-dialog"]').exists()).toBe(false)
  })

  it('create failure: shows the error message toast and keeps the dialog open without entering the workspace', async () => {
    fetchActiveApiKeysMock.mockResolvedValue([])
    fetchAvailableGroupsMock.mockResolvedValue([eligibleGroup()])
    createImageStudioKeyMock.mockRejectedValue(new Error('quota invalid'))
    const wrapper = mountPage()
    await flushPromises()

    const confirm = findButton(wrapper, 'imageStudio.autoKey.confirm')
    await confirm!.trigger('click')
    await flushPromises()

    expect(showError).toHaveBeenCalledWith('quota invalid')
    expect(wrapper.find('[data-testid="studio-autokey-dialog"]').exists()).toBe(true)
    expect(wrapper.find('textarea').exists()).toBe(false)
    // 创建失败不重新拉 Key、不进入工作台
    expect(fetchActiveApiKeysMock).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).not.toContain('imageStudio.actions.generate')
  })

  it('create failure without a message falls back to the generic failure toast', async () => {
    fetchActiveApiKeysMock.mockResolvedValue([])
    fetchAvailableGroupsMock.mockResolvedValue([eligibleGroup()])
    createImageStudioKeyMock.mockRejectedValue(new Error(''))
    const wrapper = mountPage()
    await flushPromises()

    const confirm = findButton(wrapper, 'imageStudio.autoKey.confirm')
    await confirm!.trigger('click')
    await flushPromises()

    expect(showError).toHaveBeenCalledWith('imageStudio.autoKey.failed')
    expect(wrapper.find('[data-testid="studio-autokey-dialog"]').exists()).toBe(true)
  })

  it('shows the empty state without opening the dialog when loading keys fails', async () => {
    fetchActiveApiKeysMock.mockRejectedValue(new Error('network down'))
    const wrapper = mountPage()
    await flushPromises()

    // 加载失败与「真的没有 Key」区分开：提示一次错误，不出自动创建弹窗
    expect(showError).toHaveBeenCalledTimes(1)
    expect(showError).toHaveBeenCalledWith('imageStudio.errors.generic')
    expect(fetchAvailableGroupsMock).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="studio-autokey-dialog"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('imageStudio.emptyKeys.title')
    expect(wrapper.text()).toContain('imageStudio.emptyKeys.description')
    expect(wrapper.get('[data-testid="studio-empty-auto-create"]').text()).toContain(
      'imageStudio.emptyKeys.autoCreate'
    )
    const link = wrapper
      .findAll('a')
      .find((candidate) => candidate.attributes('to') === '/keys')
    expect(link).toBeDefined()
  })
})
