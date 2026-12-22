import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ImageStudioView from '../ImageStudioView.vue'
import { fetchActiveApiKeys, fetchGatewayModels } from '@/api/imageStudio'
import type { StudioAsset, StudioJob, StudioTemplate } from '@/api/imageStudioServer'
import type { ApiKey } from '@/types'

const mocks = vi.hoisted(() => ({
  listStudioJobs: vi.fn(),
  listStudioTemplates: vi.fn(),
  listStudioAssets: vi.fn(),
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

const appStore = vi.hoisted(() => ({
  showError: vi.fn(),
  showSuccess: vi.fn(),
  showInfo: vi.fn(),
  showWarning: vi.fn(),
  siteName: 'Sub2API',
  siteLogo: ''
}))

vi.mock('@/components/layout/AppLayout.vue', () => ({ default: { template: '<div><slot /></div>' } }))
vi.mock('@/components/studio/StudioShell.vue', () => ({ default: { template: '<div><slot /></div>' } }))
vi.mock('@/components/common/BaseDialog.vue', () => ({
  default: {
    props: ['show', 'title', 'width'],
    emits: ['close'],
    template:
      '<div v-if="show" data-testid="studio-dialog"><h3>{{ title }}</h3><slot /><slot name="footer" /></div>'
  }
}))
vi.mock('vue-router', () => ({
  useRoute: () => ({ path: '/studio', params: {}, name: 'ImageStudio' }),
  useRouter: () => ({ push: vi.fn() }),
  RouterLink: { template: '<a><slot /></a>' }
}))
vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return { ...actual, useI18n: () => ({ t: (key: string) => key, locale: { value: 'en' } }) }
})
vi.mock('@/stores', () => ({ useAppStore: () => appStore }))
vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({ user: { username: 'tester' }, isAuthenticated: true, logout: vi.fn() })
}))
vi.mock('@/api/imageStudio', async () => {
  const actual = await vi.importActual<typeof import('@/api/imageStudio')>('@/api/imageStudio')
  return {
    ...actual,
    fetchActiveApiKeys: vi.fn(),
    fetchAvailableGroups: vi.fn(async () => []),
    createImageStudioKey: vi.fn(),
    fetchGatewayModels: vi.fn()
  }
})
vi.mock('@/api/imageStudioServer', () => mocks)
vi.mock('@/api/keys', () => ({ keysAPI: { list: vi.fn(), create: vi.fn() } }))
vi.mock('@/api/groups', () => ({ userGroupsAPI: { getAvailable: vi.fn() } }))

const fetchActiveApiKeysMock = vi.mocked(fetchActiveApiKeys)
const fetchGatewayModelsMock = vi.mocked(fetchGatewayModels)

function makeKey(): ApiKey {
  return {
    id: 1,
    user_id: 1,
    key: 'sk-test',
    name: 'Key A',
    group_id: 11,
    status: 'active',
    group: { name: 'OpenAI 组', platform: 'openai', allow_image_generation: true }
  } as ApiKey
}

function makeAsset(overrides: Partial<StudioAsset> = {}): StudioAsset {
  return {
    id: 21,
    job_id: 10,
    index: 0,
    mime_type: 'image/png',
    width: 1024,
    height: 1024,
    bytes: 1234,
    actual_size: '1024x1024',
    model: 'gpt-image-2',
    output_format: 'png',
    upscaled: false,
    created_at: '2026-12-17T00:00:00Z',
    job_prompt: 'a cat',
    job_model: 'gpt-image-2',
    job_params: { model: 'gpt-image-2', count: 1, aspect_ratio: '1:1', tier: 'auto' },
    job_status: 'succeeded',
    ...overrides
  }
}

function makeJob(overrides: Partial<StudioJob> = {}): StudioJob {
  return {
    id: 10,
    api_key_id: 1,
    api_key_name: 'Key A',
    status: 'queued',
    mode: 'generate',
    model: 'gpt-image-2',
    prompt: 'a cat',
    params: { model: 'gpt-image-2', count: 1, aspect_ratio: '1:1', tier: 'auto' },
    duration_ms: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    assets: [],
    ...overrides
  }
}

function makeTemplate(overrides: Partial<StudioTemplate> = {}): StudioTemplate {
  return {
    id: 7,
    name: '风景模板',
    prompt: '山野风景',
    tags: ['风景'],
    params: { model: 'gpt-image-2', count: 1, aspect_ratio: '16:9', tier: '2K' },
    favorite: false,
    use_count: 0,
    created_at: '2026-12-17T00:00:00Z',
    updated_at: '2026-12-17T00:00:00Z',
    ...overrides
  }
}

function page(items: unknown[] = [], total = items.length, pageSize = 100) {
  return { items, total, page: 1, page_size: pageSize, pages: total > 0 ? 1 : 0 }
}

const wrappers: Array<ReturnType<typeof mount>> = []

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

function promptInput(wrapper: ReturnType<typeof mount>) {
  return wrapper.find('[data-testid="studio-prompt-input-side"]')
}

beforeEach(() => {
  localStorage.clear()
  document.body.innerHTML = ''
  fetchActiveApiKeysMock.mockReset().mockResolvedValue([makeKey()])
  fetchGatewayModelsMock.mockReset().mockResolvedValue(['gpt-image-2'])
  mocks.listStudioJobs.mockReset().mockResolvedValue(page([], 0, 50))
  mocks.listStudioTemplates.mockReset().mockResolvedValue([])
  mocks.listStudioAssets.mockReset().mockResolvedValue(page([], 0, 100))
  mocks.getStudioJob.mockReset()
  mocks.createStudioJob.mockReset()
  mocks.cancelStudioJob.mockReset()
  mocks.deleteStudioJob.mockReset()
  mocks.deleteStudioAsset.mockReset()
  mocks.fetchStudioAssetBlob.mockReset().mockResolvedValue(new Blob(['img'], { type: 'image/png' }))
  mocks.fetchStudioInputBlob.mockReset().mockResolvedValue(new Blob(['ref'], { type: 'image/png' }))
  mocks.createStudioTemplate.mockReset()
  mocks.updateStudioTemplate.mockReset()
  mocks.deleteStudioTemplate.mockReset()
  appStore.showError.mockClear()
  appStore.showSuccess.mockClear()
  appStore.showInfo.mockClear()
  appStore.showWarning.mockClear()
  URL.createObjectURL = vi.fn(() => 'blob:mock-asset')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('ImageStudioView workbench generation', () => {
  it('prefers gpt-image-2.6-flare as the default model and keeps later manual choices', async () => {
    fetchGatewayModelsMock.mockResolvedValue([
      'gpt-image-2',
      'gpt-image-2.5-flare',
      'gpt-image-2.6-sunburst',
      'gpt-image-2.6-flare'
    ])
    // 模拟旧版本默认自动写入的 gpt-image-2：首次加载应切换到新的默认模型
    localStorage.setItem('imagestudio.model.1', 'gpt-image-2')
    const first = mountPage()
    await flushPromises()
    expect(first.text()).toContain('gpt-image-2.6-flare')
    expect(localStorage.getItem('imagestudio.default_model_rev')).toBe('2')
    first.unmount()
    wrappers.splice(wrappers.indexOf(first), 1)

    // 迁移完成后，用户手动选择的模型下次加载应被保留
    localStorage.setItem('imagestudio.model.1', 'gpt-image-2.6-sunburst')
    const second = mountPage()
    await flushPromises()
    expect(second.text()).toContain('gpt-image-2.6-sunburst')
  })

  it('submits a job through the server queue and polls it to render result assets', async () => {
    vi.useFakeTimers()
    mocks.createStudioJob.mockResolvedValue(makeJob({ id: 10, status: 'queued', prompt: 'a cat' }))
    mocks.getStudioJob.mockResolvedValue(
      makeJob({
        id: 10,
        status: 'succeeded',
        prompt: 'a cat',
        duration_ms: 1500,
        assets: [makeAsset()]
      })
    )
    mocks.listStudioAssets
      .mockResolvedValueOnce(page([], 0, 100))
      .mockResolvedValue(page([makeAsset()], 1, 100))
    const wrapper = mountPage()
    await flushPromises()

    await promptInput(wrapper).setValue('a cat')
    await wrapper.get('[data-testid="studio-generate-side"]').trigger('click')
    await flushPromises()

    expect(mocks.createStudioJob).toHaveBeenCalledTimes(1)
    const payload = mocks.createStudioJob.mock.calls[0]?.[0]
    expect(payload).toMatchObject({
      api_key_id: 1,
      mode: 'generate',
      model: 'gpt-image-2',
      prompt: 'a cat',
      count: 1,
      aspect_ratio: '1:1',
      tier: ''
    })
    expect(wrapper.find('[data-testid="studio-queue"]').exists()).toBe(true)

    await vi.advanceTimersByTimeAsync(1600)
    await flushPromises()

    expect(mocks.getStudioJob).toHaveBeenCalledWith(10)
    expect(mocks.fetchStudioAssetBlob).toHaveBeenCalledWith(21)
    expect(wrapper.find('[data-testid="studio-asset-card"] img').attributes('src')).toBe('blob:mock-asset')
    expect(wrapper.find('[data-testid="studio-queue"]').exists()).toBe(false)
  })

  it('shows the backend error message when job submission fails', async () => {
    mocks.createStudioJob.mockRejectedValue(new Error('Image generation is not enabled for this group'))
    const wrapper = mountPage()
    await flushPromises()
    await promptInput(wrapper).setValue('a cat')
    await wrapper.get('[data-testid="studio-generate-side"]').trigger('click')
    await flushPromises()
    expect(appStore.showError).toHaveBeenCalledWith('Image generation is not enabled for this group')
  })

  it('switches between bottom composer and side workbench layouts', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('[data-testid="studio-side-panel"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-composer"]').exists()).toBe(false)

    await wrapper.get('[data-testid="studio-layout-bottom"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="studio-composer"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-side-panel"]').exists()).toBe(false)
    expect(localStorage.getItem('infinite-canvas:image-workbench-layout')).toBe('bottom')

    await wrapper.get('[data-testid="studio-switch-side"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="studio-side-panel"]').exists()).toBe(true)
  })

  it('renders failed jobs from history with a retry action', async () => {
    const failed = makeJob({
      id: 11,
      status: 'failed',
      error_message: 'upstream failed',
      prompt: 'broken prompt'
    })
    mocks.listStudioJobs.mockResolvedValue(page([failed], 1, 50))
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('[data-testid="studio-focused-failed"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('upstream failed')

    mocks.createStudioJob.mockResolvedValue(makeJob({ id: 12, status: 'queued', prompt: 'broken prompt' }))
    await wrapper.get('[data-testid="studio-failed-retry"]').trigger('click')
    await flushPromises()
    expect(mocks.createStudioJob).toHaveBeenCalledTimes(1)
  })
})

describe('ImageStudioView results, categories and templates', () => {
  it('loads result assets and reuses an asset parameters back into the draft', async () => {
    const asset = makeAsset({
      id: 31,
      job_id: 30,
      job_prompt: 'old prompt',
      job_model: 'gpt-image-2',
      job_params: {
        model: 'gpt-image-2',
        count: 2,
        aspect_ratio: '16:9',
        tier: '2K',
        size: '2048x1152'
      },
      job_status: 'succeeded'
    })
    mocks.listStudioAssets.mockResolvedValue(page([asset], 1, 100))
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('[data-testid="studio-asset-card"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('old prompt')

    await wrapper.get('[data-testid="studio-asset-reuse"]').trigger('click')
    await flushPromises()
    expect((promptInput(wrapper).element as HTMLTextAreaElement).value).toBe('old prompt')
  })

  it('uses a result asset as a reference image and submits an edit job', async () => {
    const asset = makeAsset({ id: 41, job_id: 40, job_prompt: 'gallery prompt' })
    mocks.listStudioAssets.mockResolvedValue(page([asset], 1, 100))
    mocks.createStudioJob.mockResolvedValue(makeJob({ id: 42, status: 'queued', prompt: 'make it brighter' }))
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('[data-testid="studio-asset-use-reference"]').trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await flushPromises()

    await promptInput(wrapper).setValue('make it brighter')
    await wrapper.get('[data-testid="studio-generate-side"]').trigger('click')
    await flushPromises()
    expect(mocks.createStudioJob).toHaveBeenCalledTimes(1)
    const payload = mocks.createStudioJob.mock.calls[0]?.[0]
    expect(payload.mode).toBe('edit')
    expect(payload.input_images).toHaveLength(1)
    expect(payload.input_images[0]).toMatch(/^data:image\/png;base64,/)
  })

  it('creates categories, assigns results and persists them to localStorage', async () => {
    const asset = makeAsset({ id: 51, job_id: 50, job_prompt: 'poster prompt' })
    mocks.listStudioAssets.mockResolvedValue(page([asset], 1, 100))
    const wrapper = mountPage()
    await flushPromises()

    await wrapper.get('[data-testid="studio-view-mode-category"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="studio-new"]').trigger('click')
    await flushPromises()
    const dialog = document.body.querySelector('[data-testid="studio-new-category-dialog"]')
    expect(dialog).not.toBeNull()
    const input = dialog!.querySelector('input') as HTMLInputElement
    input.value = '海报'
    input.dispatchEvent(new Event('input'))
    const confirm = dialog!.querySelector(
      '[data-testid="studio-create-category-confirm"]'
    ) as HTMLButtonElement
    confirm.click()
    await flushPromises()

    expect(wrapper.find('[data-testid="studio-category-card"]').exists()).toBe(true)
    const stored = JSON.parse(localStorage.getItem('infinite-canvas:image_generation_categories') || '{}')
    expect(stored.categories).toEqual([expect.objectContaining({ name: '海报' })])

    // 切回全部展示后，把图片分配进分类
    await wrapper.get('[data-testid="studio-view-mode-all"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="studio-asset-category"]').trigger('click')
    await flushPromises()
    const assignDialog = document.body.querySelector('[data-testid="studio-assign-category-dialog"]')
    expect(assignDialog).not.toBeNull()
    const option = assignDialog!.querySelector('button') as HTMLButtonElement
    option.click()
    await flushPromises()
    const storedAfter = JSON.parse(
      localStorage.getItem('infinite-canvas:image_generation_categories') || '{}'
    )
    expect(Object.values(storedAfter.assignments as Record<string, string[]>)[0]).toHaveLength(1)
  })

  it('selects result assets and deletes the selected ones', async () => {
    const asset = makeAsset({ id: 61, job_id: 60, job_prompt: 'to delete' })
    mocks.listStudioAssets.mockResolvedValue(page([asset], 1, 100))
    mocks.deleteStudioAsset.mockResolvedValue(undefined)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const wrapper = mountPage()
    await flushPromises()

    await wrapper.get('[data-testid="studio-select-all"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="studio-delete-selected"]').trigger('click')
    await flushPromises()
    expect(mocks.deleteStudioAsset).toHaveBeenCalledWith(61)
    expect(wrapper.find('[data-testid="studio-asset-card"]').exists()).toBe(false)
  })

  it('applies a template from the workflow drawer and saves a new template', async () => {
    mocks.listStudioTemplates.mockResolvedValue([makeTemplate()])
    mocks.createStudioTemplate.mockResolvedValue(makeTemplate({ id: 8, name: '我的模板' }))
    const wrapper = mountPage()
    await flushPromises()

    await wrapper.get('[data-testid="studio-workflow-button"]').trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('风景模板')

    const runButton = document.body.querySelector(
      '[data-testid="studio-workflow-run"]'
    ) as HTMLButtonElement
    expect(runButton).not.toBeNull()
    runButton.click()
    await flushPromises()
    expect((promptInput(wrapper).element as HTMLTextAreaElement).value).toBe('山野风景')

    // 再次打开工作流抽屉并新建模板
    await wrapper.get('[data-testid="studio-workflow-button"]').trigger('click')
    await flushPromises()
    const newButton = [...document.body.querySelectorAll('button')].find((button) =>
      (button.textContent || '').includes('imageStudio.workflow.newWorkflow')
    ) as HTMLButtonElement | undefined
    expect(newButton).toBeDefined()
    newButton!.click()
    await flushPromises()
    await wrapper.get('[data-testid="studio-template-name"]').setValue('我的模板')
    await wrapper.get('[data-testid="studio-template-prompt"]').setValue('安静的湖面')
    await wrapper.get('[data-testid="studio-template-save"]').trigger('click')
    await flushPromises()
    expect(mocks.createStudioTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ name: '我的模板', prompt: '安静的湖面' })
    )
  })

  it('shows an info toast for AI polish and clears the draft on new session', async () => {
    const wrapper = mountPage()
    await flushPromises()
    await promptInput(wrapper).setValue('a cat')
    await wrapper.get('[data-testid="studio-ai-polish"]').trigger('click')
    expect(appStore.showInfo).toHaveBeenCalledWith('imageStudio.composer.aiPolishUnsupported')

    await wrapper.get('[data-testid="studio-new"]').trigger('click')
    await flushPromises()
    expect((promptInput(wrapper).element as HTMLTextAreaElement).value).toBe('')
  })
})
