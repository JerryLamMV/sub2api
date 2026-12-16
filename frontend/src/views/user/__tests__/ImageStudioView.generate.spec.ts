import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, nextTick } from 'vue'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import ImageStudioView from '../ImageStudioView.vue'
import Select from '@/components/common/Select.vue'
import type { SelectOption } from '@/components/common/Select.vue'
import {
  fetchActiveApiKeys,
  fetchGatewayModels,
  postImageGeneration,
  ImageStudioGatewayError
} from '@/api/imageStudio'
import type { ApiKey } from '@/types'

vi.mock('@/components/layout/AppLayout.vue', () => ({ default: { template: '<div><slot /></div>' } }))
// BaseDialog 用 Teleport 挂到 body，这里替换成同步渲染的桩，便于断言预览内容
vi.mock('@/components/common/BaseDialog.vue', () => ({
  default: {
    props: ['show', 'title', 'width'],
    emits: ['close'],
    template:
      '<div v-if="show" data-testid="studio-preview-dialog"><button data-testid="studio-preview-close" @click="$emit(\'close\')">x</button><h3>{{ title }}</h3><slot /></div>'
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

const appStore = {
  showSuccess: vi.fn(),
  showError: vi.fn(),
  showInfo: vi.fn(),
  showWarning: vi.fn()
}
vi.mock('@/stores', () => ({ useAppStore: () => appStore }))

const refreshMock = vi.fn(async () => true)
vi.mock('@/composables/useImageStudioAccess', () => ({
  useImageStudioAccess: () => ({
    canUseImageStudio: computed(() => true),
    imageStudioAccessLoaded: computed(() => true),
    refreshImageStudioAccess: refreshMock
  })
}))

// 保留真实的 ImageStudioGatewayError（view 里 instanceof 判断依赖它），只 mock 三个函数
vi.mock('@/api/imageStudio', async () => {
  const actual = await vi.importActual<typeof import('@/api/imageStudio')>('@/api/imageStudio')
  return {
    ...actual,
    fetchActiveApiKeys: vi.fn(),
    fetchGatewayModels: vi.fn(),
    postImageGeneration: vi.fn()
  }
})

const fetchActiveApiKeysMock = vi.mocked(fetchActiveApiKeys)
const fetchGatewayModelsMock = vi.mocked(fetchGatewayModels)
const postImageGenerationMock = vi.mocked(postImageGeneration)

const originalCreateObjectURL = URL.createObjectURL
const originalRevokeObjectURL = URL.revokeObjectURL

const wrappers: VueWrapper[] = []

function mountPage(): VueWrapper {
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

type DeferredModels = { promise: Promise<string[]>; resolve: (value: string[]) => void }

function deferredModels(): DeferredModels {
  let resolve!: (value: string[]) => void
  const promise = new Promise<string[]>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

type PostResult = { status: number; bodyText: string; contentType: string | null }

// 请求挂在手动控制的 Promise 上，便于先断言占位卡片
function deferPost(): { resolve: (value: PostResult) => void } {
  let resolve!: (value: PostResult) => void
  postImageGenerationMock.mockImplementation(() => {
    return new Promise<PostResult>((res) => {
      resolve = res
    })
  })
  // 包装一层，调用时再读取闭包里的 resolve
  return {
    resolve: (value: PostResult) => resolve(value)
  }
}

async function mountReadyPage(): Promise<VueWrapper> {
  fetchActiveApiKeysMock.mockResolvedValue([usableOpenaiKey()])
  fetchGatewayModelsMock.mockResolvedValue(['gpt-image-2', 'gpt-6.2-sol', 'flux-pro'])
  const wrapper = mountPage()
  await flushPromises()
  await nextTick()
  return wrapper
}

async function fillPromptAndGenerate(wrapper: VueWrapper, prompt = 'a cat in a teacup'): Promise<void> {
  await wrapper.find('textarea').setValue(prompt)
  await wrapper.get('[data-testid="studio-generate"]').trigger('click')
  await flushPromises()
  await nextTick()
}

beforeEach(() => {
  localStorage.clear()
  fetchActiveApiKeysMock.mockReset()
  fetchGatewayModelsMock.mockReset()
  postImageGenerationMock.mockReset()
  appStore.showSuccess.mockClear()
  appStore.showError.mockClear()
  appStore.showInfo.mockClear()
  appStore.showWarning.mockClear()
  URL.createObjectURL = vi.fn(() => 'blob:mock')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.unstubAllGlobals()
  URL.createObjectURL = originalCreateObjectURL
  URL.revokeObjectURL = originalRevokeObjectURL
})

describe('ImageStudioView generation flow', () => {
  it('选中 Key 后自动拉模型并默认取第一个识别出的生图模型；点开始生成先出占位，完成后换成图片', async () => {
    const wrapper = await mountReadyPage()

    expect(fetchGatewayModelsMock).toHaveBeenCalledWith('sk-test')
    const modelSelect = wrapper
      .findAllComponents(Select)
      .find((candidate) => candidate.props('id') === 'studio-model-select')
    expect(modelSelect?.props('modelValue')).toBe('gpt-image-2')

    const { resolve } = deferPost()
    await fillPromptAndGenerate(wrapper)

    let cards = wrapper.findAll('[data-testid="studio-card"]')
    expect(cards).toHaveLength(1)
    expect(cards[0]!.attributes('data-status')).toBe('pending')
    expect(wrapper.text()).toContain('imageStudio.gallery.generating')
    expect(postImageGenerationMock).toHaveBeenCalledTimes(1)
    expect(postImageGenerationMock).toHaveBeenCalledWith(
      'sk-test',
      expect.objectContaining({ model: 'gpt-image-2', prompt: 'a cat in a teacup', n: 1 }),
      expect.any(AbortSignal)
    )

    resolve({
      status: 200,
      bodyText: JSON.stringify({ data: [{ b64_json: 'aGVsbG8=' }] }),
      contentType: 'application/json'
    })
    await flushPromises()

    cards = wrapper.findAll('[data-testid="studio-card"]')
    expect(cards).toHaveLength(1)
    expect(cards[0]!.attributes('data-status')).toBe('done')
    expect(cards[0]!.get('img').attributes('src')).toBe('blob:mock')
  })

  it('切换 Key 后旧 Key 的模型响应被丢弃：模型列表与默认模型不被覆盖', async () => {
    fetchActiveApiKeysMock.mockResolvedValue([
      usableOpenaiKey({ id: 1, key: 'sk-a', name: 'Key A' }),
      usableOpenaiKey({ id: 2, key: 'sk-b', name: 'Key B' })
    ])
    // 第一次（Key A，后将过期）与第二次（Key B，当前）请求各挂一个手动 deferred
    const stale = deferredModels()
    const current = deferredModels()
    const queue: DeferredModels[] = [stale, current]
    fetchGatewayModelsMock.mockImplementation(() => queue.shift()!.promise)

    const wrapper = mountPage()
    await flushPromises()
    await nextTick()

    // 切换到 Key B（Key A 的请求仍在途）
    const keySelect = wrapper
      .findAllComponents(Select)
      .find((candidate) => candidate.props('id') === 'studio-key-select')
    await keySelect!.vm.$emit('update:modelValue', 2)
    await flushPromises()

    // 当前 Key B 的响应先到，随后过期的 Key A 响应才到
    current.resolve(['gpt-image-2'])
    await flushPromises()
    stale.resolve(['dall-e-3'])
    await flushPromises()

    const modelSelect = wrapper
      .findAllComponents(Select)
      .find((candidate) => candidate.props('id') === 'studio-model-select')
    const options = modelSelect!.props('options') as SelectOption[]
    expect(options.map((option) => option.value)).toEqual(['gpt-image-2'])
    expect(modelSelect!.props('modelValue')).toBe('gpt-image-2')
    // 没有过期默认模型被写进 localStorage
    expect(localStorage.getItem('imagestudio.model.2')).toBe('gpt-image-2')
    expect(localStorage.getItem('imagestudio.model.1')).toBeNull()
  })

  it('心跳 200 失败：卡片失败态并显示响应体里的错误信息', async () => {
    const wrapper = await mountReadyPage()
    postImageGenerationMock.mockResolvedValue({
      status: 200,
      bodyText: '{"error":{"message":"Image generation is not enabled for this group"}}',
      contentType: 'application/json'
    })

    await fillPromptAndGenerate(wrapper)

    const card = wrapper.get('[data-testid="studio-card"]')
    expect(card.attributes('data-status')).toBe('failed')
    expect(wrapper.text()).toContain('Image generation is not enabled for this group')
  })

  it('网关 403 拒绝：卡片原样显示 ImageStudioGatewayError 的 message', async () => {
    const wrapper = await mountReadyPage()
    postImageGenerationMock.mockRejectedValue(
      new ImageStudioGatewayError('Image generation is not enabled for this group', 403)
    )

    await fillPromptAndGenerate(wrapper)

    const card = wrapper.get('[data-testid="studio-card"]')
    expect(card.attributes('data-status')).toBe('failed')
    expect(wrapper.text()).toContain('Image generation is not enabled for this group')
  })

  it('上游少返回：count=2 只有 1 张图，第 2 张占位标 missing，不重复请求', async () => {
    const wrapper = await mountReadyPage()
    await wrapper.get('[data-testid="studio-count-2"]').trigger('click')

    postImageGenerationMock.mockResolvedValue({
      status: 200,
      bodyText: JSON.stringify({ data: [{ b64_json: 'aGVsbG8=' }] }),
      contentType: 'application/json'
    })
    await fillPromptAndGenerate(wrapper)

    const cards = wrapper.findAll('[data-testid="studio-card"]')
    expect(cards).toHaveLength(2)
    expect(cards[0]!.attributes('data-status')).toBe('done')
    expect(cards[1]!.attributes('data-status')).toBe('missing')
    expect(wrapper.text()).toContain('imageStudio.gallery.missingFromUpstream')
    expect(postImageGenerationMock).toHaveBeenCalledTimes(1)
    expect(appStore.showInfo).toHaveBeenCalledTimes(1)
    expect(appStore.showInfo).toHaveBeenCalledWith('imageStudio.gallery.upstreamDidNotReturn')
  })

  it('远程图跨域取不到：卡片 done 显示远程地址和链接可能过期，无复制图片按钮', async () => {
    const wrapper = await mountReadyPage()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('cross-origin fetch blocked')))
    postImageGenerationMock.mockResolvedValue({
      status: 200,
      bodyText: JSON.stringify({ data: [{ url: 'https://cdn.example.com/a.png' }] }),
      contentType: 'application/json'
    })

    await fillPromptAndGenerate(wrapper)

    const card = wrapper.get('[data-testid="studio-card"]')
    expect(card.attributes('data-status')).toBe('done')
    expect(card.get('img').attributes('src')).toBe('https://cdn.example.com/a.png')
    expect(wrapper.text()).toContain('imageStudio.gallery.expiresRisk')
    expect(wrapper.find('[data-testid="studio-card-copy-image"]').exists()).toBe(false)
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it('取消：卡片失败并提示上游可能仍在计费，loading 结束', async () => {
    const wrapper = await mountReadyPage()
    postImageGenerationMock.mockImplementation(
      (_apiKey: string, _payload: Record<string, unknown>, signal: AbortSignal) =>
        new Promise<PostResult>((_resolve, reject) => {
          signal.addEventListener('abort', () =>
            reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }))
          )
        })
    )

    await fillPromptAndGenerate(wrapper)
    expect(wrapper.find('[data-testid="studio-cancel"]').exists()).toBe(true)

    await wrapper.get('[data-testid="studio-cancel"]').trigger('click')
    await flushPromises()

    const card = wrapper.get('[data-testid="studio-card"]')
    expect(card.attributes('data-status')).toBe('failed')
    expect(wrapper.text()).toContain('imageStudio.gallery.cancelConfirm')
    expect(wrapper.find('[data-testid="studio-cancel"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="studio-generate"]').attributes('disabled')).toBeUndefined()
  })

  it('删除卡片时释放对象 URL', async () => {
    const wrapper = await mountReadyPage()
    postImageGenerationMock.mockResolvedValue({
      status: 200,
      bodyText: JSON.stringify({ data: [{ b64_json: 'aGVsbG8=' }] }),
      contentType: 'application/json'
    })
    await fillPromptAndGenerate(wrapper)
    vi.mocked(URL.revokeObjectURL).mockClear()

    await wrapper.get('[data-testid="studio-card-delete"]').trigger('click')
    await nextTick()

    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock')
    expect(wrapper.findAll('[data-testid="studio-card"]')).toHaveLength(0)
  })

  it('组件卸载时释放对象 URL', async () => {
    const wrapper = await mountReadyPage()
    postImageGenerationMock.mockResolvedValue({
      status: 200,
      bodyText: JSON.stringify({ data: [{ b64_json: 'aGVsbG8=' }] }),
      contentType: 'application/json'
    })
    await fillPromptAndGenerate(wrapper)
    vi.mocked(URL.revokeObjectURL).mockClear()

    wrapper.unmount()

    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock')
  })

  it('删除选中：一次点击删光相邻的选中卡片并释放各自的对象 URL', async () => {
    const wrapper = await mountReadyPage()
    postImageGenerationMock.mockResolvedValue({
      status: 200,
      bodyText: JSON.stringify({
        data: [{ b64_json: 'aGVsbG8=' }, { b64_json: 'aGVsbG8=' }, { b64_json: 'aGVsbG8=' }]
      }),
      contentType: 'application/json'
    })

    await wrapper.find('textarea').setValue('a cat in a teacup')
    const countInput = wrapper.get('[data-testid="studio-count-input"]')
    await countInput.setValue('3')
    await countInput.trigger('change')
    await wrapper.get('[data-testid="studio-generate"]').trigger('click')
    await flushPromises()

    expect(wrapper.findAll('[data-testid="studio-card"]')).toHaveLength(3)

    // 选中最前面两张「相邻」卡片
    const checkboxes = wrapper.findAll('[data-testid="studio-card-select"]')
    await checkboxes[0]!.setValue(true)
    await checkboxes[1]!.setValue(true)
    vi.mocked(URL.revokeObjectURL).mockClear()

    await wrapper.get('[data-testid="studio-delete-selected"]').trigger('click')
    await nextTick()

    const remaining = wrapper.findAll('[data-testid="studio-card"]')
    expect(remaining).toHaveLength(1)
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock')
  })

  it('卸载时远程取图仍在途：完成后不再创建对象 URL', async () => {
    const wrapper = await mountReadyPage()
    let resolveFetch!: (value?: unknown) => void
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        () =>
          new Promise((res) => {
            resolveFetch = res
          })
      )
    )
    postImageGenerationMock.mockResolvedValue({
      status: 200,
      bodyText: JSON.stringify({ data: [{ url: 'https://cdn.example.com/a.png' }] }),
      contentType: 'application/json'
    })

    await fillPromptAndGenerate(wrapper)
    wrapper.unmount()

    resolveFetch()
    await flushPromises()

    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it('预览：点卡片预览打开对话框显示大图与提示词，关闭后消失', async () => {
    const wrapper = await mountReadyPage()
    postImageGenerationMock.mockResolvedValue({
      status: 200,
      bodyText: JSON.stringify({ data: [{ b64_json: 'aGVsbG8=' }] }),
      contentType: 'application/json'
    })
    await fillPromptAndGenerate(wrapper)

    await wrapper.get('[data-testid="studio-card-preview"]').trigger('click')
    await nextTick()

    const dialog = wrapper.get('[data-testid="studio-preview-dialog"]')
    expect(dialog.text()).toContain('imageStudio.preview.title')
    expect(dialog.get('img').attributes('src')).toBe('blob:mock')
    expect(dialog.text()).toContain('a cat in a teacup')
    expect(dialog.get('[data-testid="studio-preview-previous"]').attributes('disabled')).toBeDefined()
    expect(dialog.get('[data-testid="studio-preview-next"]').attributes('disabled')).toBeDefined()

    await wrapper.get('[data-testid="studio-preview-close"]').trigger('click')
    await nextTick()
    expect(wrapper.find('[data-testid="studio-preview-dialog"]').exists()).toBe(false)
  })

  it('预览上一张/下一张只在 done 卡片间切换：跳过 failed，到头禁用', async () => {
    const wrapper = await mountReadyPage()
    postImageGenerationMock
      .mockResolvedValueOnce({
        status: 200,
        bodyText: JSON.stringify({ data: [{ b64_json: 'aGVsbG8=' }] }),
        contentType: 'application/json'
      })
      .mockRejectedValueOnce(new ImageStudioGatewayError('boom', 500))
      .mockResolvedValueOnce({
        status: 200,
        bodyText: JSON.stringify({ data: [{ b64_json: 'aGVsbG8=' }] }),
        contentType: 'application/json'
      })

    await fillPromptAndGenerate(wrapper, 'a cat in a teacup')
    await fillPromptAndGenerate(wrapper, 'second prompt')
    await fillPromptAndGenerate(wrapper, 'third prompt')

    // 数组顺序：[新 done, failed, 旧 done]
    const cards = wrapper.findAll('[data-testid="studio-card"]')
    expect(cards).toHaveLength(3)
    expect(cards[0]!.attributes('data-status')).toBe('done')
    expect(cards[1]!.attributes('data-status')).toBe('failed')
    expect(cards[2]!.attributes('data-status')).toBe('done')

    // 打开第 0 张（done）的预览：上一张到头禁用
    await cards[0]!.get('[data-testid="studio-card-preview"]').trigger('click')
    await nextTick()
    const dialog = wrapper.get('[data-testid="studio-preview-dialog"]')
    expect(dialog.get('img').attributes('src')).toBe('blob:mock')
    expect(dialog.text()).toContain('third prompt')
    expect(dialog.get('[data-testid="studio-preview-previous"]').attributes('disabled')).toBeDefined()

    // next 跳过中间的 failed 卡直达最后一张 done
    await dialog.get('[data-testid="studio-preview-next"]').trigger('click')
    await nextTick()
    const after = wrapper.get('[data-testid="studio-preview-dialog"]')
    expect(after.text()).toContain('a cat in a teacup')
    expect(after.text()).not.toContain('second prompt')
    expect(after.get('img').attributes('src')).toBe('blob:mock')
    // 已到最后一张 done：next 禁用
    expect(after.get('[data-testid="studio-preview-next"]').attributes('disabled')).toBeDefined()

    // previous 同样跳过 failed 回到第 0 张
    await after.get('[data-testid="studio-preview-previous"]').trigger('click')
    await nextTick()
    const back = wrapper.get('[data-testid="studio-preview-dialog"]')
    expect(back.text()).toContain('third prompt')
    expect(back.get('[data-testid="studio-preview-previous"]').attributes('disabled')).toBeDefined()
  })
})

describe('ImageStudioView reuse, retry and gallery eviction', () => {
  it('再来一张：先恢复卡片原参数再发新请求，新占位在最前而旧卡片保留', async () => {
    const wrapper = await mountReadyPage()
    postImageGenerationMock.mockResolvedValue({
      status: 200,
      bodyText: JSON.stringify({ data: [{ b64_json: 'aGVsbG8=' }, { b64_json: 'aGVsbG8=' }] }),
      contentType: 'application/json'
    })

    await wrapper.get('[data-testid="studio-count-2"]').trigger('click')
    await fillPromptAndGenerate(wrapper, 'a cat in a teacup')
    expect(wrapper.findAll('[data-testid="studio-card"]')).toHaveLength(2)

    // 改掉提示词后点 done 卡片的「再来一张」
    await wrapper.find('textarea').setValue('changed prompt')
    postImageGenerationMock.mockClear()
    const { resolve } = deferPost()
    await wrapper.get('[data-testid="studio-card-reuse"]').trigger('click')
    await flushPromises()
    await nextTick()

    // 发出的请求带卡片原参数（不是面板上改过的提示词），张数也一并恢复
    expect(postImageGenerationMock).toHaveBeenCalledTimes(1)
    expect(postImageGenerationMock).toHaveBeenCalledWith(
      'sk-test',
      expect.objectContaining({ model: 'gpt-image-2', prompt: 'a cat in a teacup', n: 2 }),
      expect.any(AbortSignal)
    )
    // 面板提示词被恢复成卡片原参数
    expect(wrapper.find('textarea').element.value).toBe('a cat in a teacup')

    // 新占位出现在最前面，旧卡片保留
    const cards = wrapper.findAll('[data-testid="studio-card"]')
    expect(cards).toHaveLength(4)
    expect(cards[0]!.attributes('data-status')).toBe('pending')
    expect(cards[1]!.attributes('data-status')).toBe('pending')
    expect(cards[2]!.attributes('data-status')).toBe('done')
    expect(cards[3]!.attributes('data-status')).toBe('done')

    resolve({
      status: 200,
      bodyText: JSON.stringify({ data: [{ b64_json: 'aGVsbG8=' }, { b64_json: 'aGVsbG8=' }] }),
      contentType: 'application/json'
    })
    await flushPromises()
    expect(wrapper.findAll('[data-testid="studio-card"]')).toHaveLength(4)
  })

  it('重试：失败的卡片用同一 payload 再发一次请求', async () => {
    const wrapper = await mountReadyPage()
    postImageGenerationMock
      .mockRejectedValueOnce(new ImageStudioGatewayError('boom', 500))
      .mockResolvedValueOnce({
        status: 200,
        bodyText: JSON.stringify({ data: [{ b64_json: 'aGVsbG8=' }] }),
        contentType: 'application/json'
      })

    await fillPromptAndGenerate(wrapper, 'a cat in a teacup')
    const failedCard = wrapper.get('[data-testid="studio-card"]')
    expect(failedCard.attributes('data-status')).toBe('failed')

    await wrapper.get('[data-testid="studio-card-retry"]').trigger('click')
    await flushPromises()

    // 第二次请求与第一次的 payload 完全一致
    expect(postImageGenerationMock).toHaveBeenCalledTimes(2)
    expect(postImageGenerationMock.mock.calls[1]![1]).toEqual(postImageGenerationMock.mock.calls[0]![1])

    // 新占位替换为 done，失败的旧卡片保留
    const cards = wrapper.findAll('[data-testid="studio-card"]')
    expect(cards).toHaveLength(2)
    expect(cards[0]!.attributes('data-status')).toBe('done')
    expect(cards[1]!.attributes('data-status')).toBe('failed')
  })

  it('超过 200 张时从最旧端淘汰并释放被淘汰卡片的对象 URL', async () => {
    const wrapper = await mountReadyPage()
    postImageGenerationMock.mockResolvedValue({
      status: 200,
      bodyText: JSON.stringify({
        data: Array.from({ length: 10 }, () => ({ b64_json: 'aGVsbG8=' }))
      }),
      contentType: 'application/json'
    })

    // 20 轮 × 每轮 10 张 = 200 张，每轮用独立提示词区分批次
    const countInput = wrapper.get('[data-testid="studio-count-input"]')
    await countInput.setValue('10')
    await countInput.trigger('change')
    for (let round = 0; round < 20; round += 1) {
      await wrapper.find('textarea').setValue(`batch-${round}`)
      await wrapper.get('[data-testid="studio-generate"]').trigger('click')
      await flushPromises()
    }
    expect(wrapper.findAll('[data-testid="studio-card"]')).toHaveLength(200)

    // 再生成 2 张：总数回到 200，最旧端的 2 张被淘汰
    vi.mocked(URL.revokeObjectURL).mockClear()
    await wrapper.get('[data-testid="studio-count-2"]').trigger('click')
    await wrapper.get('[data-testid="studio-generate"]').trigger('click')
    await flushPromises()
    await nextTick()

    const cards = wrapper.findAll('[data-testid="studio-card"]')
    expect(cards).toHaveLength(200)
    // 新的两张在最前
    expect(cards[0]!.find('img').attributes('alt')).toBe('batch-19')
    expect(cards[1]!.find('img').attributes('alt')).toBe('batch-19')
    // 淘汰的是最旧端（数组尾部）：batch-0 从 10 张变 8 张，尾部仍是 batch-0
    const alts = cards.map((card) => card.find('img').attributes('alt'))
    expect(alts.filter((alt) => alt === 'batch-0')).toHaveLength(8)
    expect(alts.at(-1)).toBe('batch-0')
    // 被淘汰的 2 张对象 URL 被释放
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock')
  })
})
