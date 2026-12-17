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
  showWarning: vi.fn()
}))

vi.mock('@/components/layout/AppLayout.vue', () => ({ default: { template: '<div><slot /></div>' } }))
vi.mock('@/components/common/BaseDialog.vue', () => ({
  default: {
    props: ['show', 'title', 'width'],
    emits: ['close'],
    template: '<div v-if="show" data-testid="studio-dialog"><slot /><slot name="footer" /></div>'
  }
}))
vi.mock('vue-router', () => ({
  useRoute: () => ({ path: '/studio', params: {} }),
  useRouter: () => ({ push: vi.fn() }),
  RouterLink: { template: '<a><slot /></a>' }
}))
vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return { ...actual, useI18n: () => ({ t: (key: string) => key, locale: { value: 'en' } }) }
})
vi.mock('@/stores', () => ({ useAppStore: () => appStore }))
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
    created_at: '2026-12-17T00:00:00Z',
    updated_at: '2026-12-17T00:00:00Z',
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

const emptyPage = { items: [], total: 0, page: 1, page_size: 10, pages: 1 }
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

function findButton(wrapper: ReturnType<typeof mount>, label: string) {
  return wrapper.findAll('button').find((button) => button.text().includes(label))
}

beforeEach(() => {
  localStorage.clear()
  fetchActiveApiKeysMock.mockReset().mockResolvedValue([makeKey()])
  fetchGatewayModelsMock.mockReset().mockResolvedValue(['gpt-image-2'])
  mocks.listStudioJobs.mockReset().mockResolvedValue(emptyPage)
  mocks.listStudioTemplates.mockReset().mockResolvedValue([])
  mocks.listStudioAssets.mockReset().mockResolvedValue({ ...emptyPage, page_size: 16 })
  mocks.getStudioJob.mockReset()
  mocks.createStudioJob.mockReset()
  mocks.fetchStudioAssetBlob.mockReset().mockResolvedValue(new Blob(['img'], { type: 'image/png' }))
  mocks.fetchStudioInputBlob.mockReset().mockResolvedValue(new Blob(['ref'], { type: 'image/png' }))
  mocks.createStudioTemplate.mockReset()
  mocks.deleteStudioAsset.mockReset()
  appStore.showError.mockClear()
  appStore.showSuccess.mockClear()
  appStore.showInfo.mockClear()
  URL.createObjectURL = vi.fn(() => 'blob:mock-asset')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.useRealTimers()
})

describe('ImageStudioView queue generation', () => {
  it('submits a job through the server queue and polls it to render assets', async () => {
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
    const wrapper = mountPage()
    await flushPromises()

    await wrapper.find('textarea').setValue('a cat')
    await wrapper.get('[data-testid="studio-style-cinematic"]').trigger('click')
    await wrapper.get('[data-testid="studio-generate"]').trigger('click')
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
    expect(payload.style).toContain('Cinematic realistic photography')
    expect(wrapper.find('[data-testid="studio-queue"]').exists()).toBe(true)

    await vi.advanceTimersByTimeAsync(1600)
    await flushPromises()

    expect(mocks.getStudioJob).toHaveBeenCalledWith(10)
    expect(mocks.fetchStudioAssetBlob).toHaveBeenCalledWith(21)
    expect(wrapper.find('img').attributes('src')).toBe('blob:mock-asset')
    expect(wrapper.find('[data-testid="studio-queue"]').exists()).toBe(false)
  })

  it('shows the backend error message when job submission fails', async () => {
    mocks.createStudioJob.mockRejectedValue(new Error('Image generation is not enabled for this group'))
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.find('textarea').setValue('a cat')
    await wrapper.get('[data-testid="studio-generate"]').trigger('click')
    await flushPromises()
    expect(appStore.showError).toHaveBeenCalledWith('Image generation is not enabled for this group')
  })

  it('requires reference images when edit mode has none', async () => {
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.find('textarea').setValue('make it blue')
    await wrapper.get('[data-testid="studio-mode-edit"]').trigger('click')
    await wrapper.get('[data-testid="studio-generate"]').trigger('click')
    await flushPromises()
    expect(appStore.showError).toHaveBeenCalledWith('imageStudio.errors.referenceRequired')
    expect(mocks.createStudioJob).not.toHaveBeenCalled()
  })

  it('renders a failed focused job with retry and reuse actions', async () => {
    mocks.createStudioJob.mockResolvedValue(
      makeJob({
        id: 11,
        status: 'failed',
        error_message: 'upstream failed',
        prompt: 'broken prompt'
      })
    )
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.find('textarea').setValue('broken prompt')
    await wrapper.get('[data-testid="studio-generate"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="studio-focused-failed"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('upstream failed')

    mocks.createStudioJob.mockResolvedValue(makeJob({ id: 12, status: 'queued', prompt: 'broken prompt' }))
    await findButton(wrapper, 'imageStudio.actions.retry')!.trigger('click')
    await flushPromises()
    expect(mocks.createStudioJob).toHaveBeenCalledTimes(2)
  })
})

describe('ImageStudioView history, gallery and templates', () => {
  it('loads history, reuses a job parameters into the studio draft', async () => {
    const succeeded = makeJob({
      id: 30,
      status: 'succeeded',
      prompt: 'old prompt',
      model: 'gpt-image-2',
      params: { model: 'gpt-image-2', count: 2, aspect_ratio: '16:9', tier: '2K', size: '2048x1152' },
      assets: [makeAsset({ id: 31, job_id: 30 })]
    })
    mocks.listStudioJobs
      .mockResolvedValueOnce(emptyPage)
      .mockResolvedValue({ items: [succeeded], total: 1, page: 1, page_size: 10, pages: 1 })
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('[data-testid="studio-tab-history"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="studio-history-job"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('old prompt')

    await wrapper.get('[data-testid="studio-history-reuse"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('textarea').element.value).toBe('old prompt')
    expect(wrapper.find('[data-testid="studio-tab-studio"]').attributes('aria-current')).toBe('page')
  })

  it('gallery asset can be used as a reference image in edit mode', async () => {
    const asset = makeAsset({
      id: 41,
      job_id: 40,
      job_prompt: 'gallery prompt',
      job_model: 'gpt-image-2',
      job_mode: 'generate',
      job_status: 'succeeded'
    })
    mocks.listStudioAssets.mockResolvedValue({
      items: [asset],
      total: 1,
      page: 1,
      page_size: 16,
      pages: 1
    })
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('[data-testid="studio-tab-gallery"]').trigger('click')
    await flushPromises()
    expect(mocks.listStudioAssets).toHaveBeenCalled()
    await wrapper.get('[data-testid="studio-asset-use-reference"]').trigger('click')
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await flushPromises()
    expect(wrapper.find('[data-testid="studio-tab-studio"]').attributes('aria-current')).toBe('page')
    expect(wrapper.find('[data-testid="studio-reference-dropzone"]').exists()).toBe(true)

    await wrapper.find('textarea').setValue('make it brighter')
    await wrapper.get('[data-testid="studio-generate"]').trigger('click')
    await flushPromises()
    expect(mocks.createStudioJob).toHaveBeenCalledTimes(1)
    const payload = mocks.createStudioJob.mock.calls[0]?.[0]
    expect(payload.mode).toBe('edit')
    expect(payload.input_images).toHaveLength(1)
    expect(payload.input_images[0]).toMatch(/^data:image\/png;base64,/)
  })

  it('applies a template from the template library and saves a new template', async () => {
    mocks.listStudioTemplates.mockResolvedValue([makeTemplate()])
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('[data-testid="studio-tab-templates"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="studio-template-card"]').exists()).toBe(true)
    await wrapper.get('[data-testid="studio-template-apply"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('textarea').element.value).toBe('山野风景')
    expect(wrapper.find('[data-testid="studio-tab-studio"]').attributes('aria-current')).toBe('page')

    await wrapper.get('[data-testid="studio-tab-templates"]').trigger('click')
    await wrapper.get('[data-testid="studio-template-new"]').trigger('click')
    await wrapper.get('[data-testid="studio-template-name"]').setValue('我的模板')
    await wrapper.get('[data-testid="studio-template-prompt"]').setValue('安静的湖面')
    mocks.createStudioTemplate.mockResolvedValue(makeTemplate({ id: 8, name: '我的模板' }))
    await wrapper.get('[data-testid="studio-template-save"]').trigger('click')
    await flushPromises()
    expect(mocks.createStudioTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ name: '我的模板', prompt: '安静的湖面' })
    )
  })
})
