import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils'
import ImageStudioGallery from '../ImageStudioGallery.vue'
import type { GalleryItem } from '../ImageStudioGallery.vue'
import { createDefaultDraft } from '@/utils/imageStudio/request'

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

enableAutoUnmount(afterEach)

function makeItem(overrides: Partial<GalleryItem> = {}): GalleryItem {
  return {
    id: 'item-1',
    status: 'done',
    createdAt: Date.now(),
    durationMs: 1234,
    draft: { ...createDefaultDraft('gpt-image-2'), prompt: 'a cat in a teacup' },
    keyId: 1,
    blob: null,
    objectUrl: 'blob:test-1',
    remoteUrl: null,
    expiresRisk: false,
    actualSize: '1024x1024',
    error: null,
    ...overrides
  }
}

function mountGallery(
  items: GalleryItem[],
  selectedIds: Set<string> = new Set(),
  previewIndex: number | null = null
): VueWrapper {
  return mount(ImageStudioGallery, { props: { items, selectedIds, previewIndex } })
}

afterEach(() => {
  appStore.showSuccess.mockClear()
  appStore.showError.mockClear()
  appStore.showInfo.mockClear()
  appStore.showWarning.mockClear()
})

describe('ImageStudioGallery toolbar', () => {
  it('工具栏只有全选、删除选中、清空，没有任何下载按钮', () => {
    const wrapper = mountGallery([makeItem()])

    expect(wrapper.text()).toContain('imageStudio.gallery.title')
    expect(wrapper.text()).toContain('imageStudio.gallery.selectAll')
    expect(wrapper.text()).toContain('imageStudio.gallery.deleteSelected')
    expect(wrapper.text()).toContain('imageStudio.actions.clearAll')
    // 没有下载相关的按钮
    expect(wrapper.text().toLowerCase()).not.toContain('download')
    expect(wrapper.text()).not.toContain('imageStudio.actions.copyImage')
  })

  it('空列表显示 gallery.noResultsYet', () => {
    const wrapper = mountGallery([])
    expect(wrapper.text()).toContain('imageStudio.gallery.noResultsYet')
  })
})

describe('ImageStudioGallery card statuses', () => {
  it('pending 卡片显示 gallery.generating', () => {
    const wrapper = mountGallery([makeItem({ status: 'pending', objectUrl: null, durationMs: null })])
    const card = wrapper.get('[data-testid="studio-card"]')
    expect(card.attributes('data-status')).toBe('pending')
    expect(wrapper.text()).toContain('imageStudio.gallery.generating')
    expect(card.find('img').exists()).toBe(false)
  })

  it('done 卡片渲染图片、模型名、耗时与实际尺寸', () => {
    const wrapper = mountGallery([makeItem({ durationMs: 1234, actualSize: '2048x1152' })])
    const card = wrapper.get('[data-testid="studio-card"]')
    expect(card.attributes('data-status')).toBe('done')
    expect(card.get('img').attributes('src')).toBe('blob:test-1')
    expect(wrapper.text()).toContain('gpt-image-2')
    expect(wrapper.text()).toContain('1.2s')
    expect(wrapper.text()).toContain('2048x1152')
  })

  it('failed 卡片显示错误摘要（title 全文）与重试；点重试/删除发对应 emit', async () => {
    const item = makeItem({ status: 'failed', objectUrl: null, error: 'Image generation is not enabled' })
    const wrapper = mountGallery([item])
    const card = wrapper.get('[data-testid="studio-card"]')
    expect(card.attributes('data-status')).toBe('failed')
    expect(wrapper.text()).toContain('Image generation is not enabled')
    expect(card.get('[data-testid="studio-card-error"]').attributes('title')).toBe(
      'Image generation is not enabled'
    )

    await wrapper.get('[data-testid="studio-card-retry"]').trigger('click')
    expect(wrapper.emitted('retry')).toEqual([[item]])
    await wrapper.get('[data-testid="studio-card-delete"]').trigger('click')
    expect(wrapper.emitted('delete')).toEqual([['item-1']])
  })

  it('missing 卡片显示 gallery.missingFromUpstream', () => {
    const wrapper = mountGallery([makeItem({ status: 'missing', objectUrl: null, durationMs: null })])
    expect(wrapper.get('[data-testid="studio-card"]').attributes('data-status')).toBe('missing')
    expect(wrapper.text()).toContain('imageStudio.gallery.missingFromUpstream')
  })

  it('expiresRisk 卡片显示 gallery.expiresRisk 标记', () => {
    const wrapper = mountGallery([
      makeItem({ blob: null, objectUrl: null, remoteUrl: 'https://cdn.example.com/a.png', expiresRisk: true })
    ])
    expect(wrapper.text()).toContain('imageStudio.gallery.expiresRisk')
    expect(wrapper.get('[data-testid="studio-card"] img').attributes('src')).toBe(
      'https://cdn.example.com/a.png'
    )
  })

  it('done 卡片操作层：窄屏/触屏常显，lg 起依赖 hover 与键盘聚焦', () => {
    const wrapper = mountGallery([makeItem()])
    const actions = wrapper.get('[data-testid="studio-card-actions"]')
    // 触屏/窄屏兜底：默认可见（opacity-100），lg 起才隐藏并改为 hover / focus-within 显示
    expect(actions.classes()).toContain('opacity-100')
    expect(actions.classes()).toContain('lg:opacity-0')
    expect(actions.classes()).toContain('lg:group-hover:opacity-100')
    expect(actions.classes()).toContain('lg:group-focus-within:opacity-100')
    expect(actions.classes()).toContain('transition-opacity')
  })
})

describe('ImageStudioGallery card actions', () => {
  it('blob 为 null 时不显示复制图片按钮', () => {
    const wrapper = mountGallery([makeItem({ blob: null })])
    expect(wrapper.find('[data-testid="studio-card-copy-image"]').exists()).toBe(false)
    // 其余操作都在
    expect(wrapper.find('[data-testid="studio-card-preview"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-card-copy-prompt"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-card-reuse"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-card-delete"]').exists()).toBe(true)
  })

  it('浏览器支持 ClipboardItem 且 blob 存在时显示复制图片，点击 emit copy-image', async () => {
    const originalClipboard = Object.getOwnPropertyDescriptor(window.navigator, 'clipboard')
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { write: vi.fn().mockResolvedValue(undefined) },
      configurable: true
    })
    vi.stubGlobal('ClipboardItem', class MockClipboardItem {})
    try {
      const item = makeItem({ blob: new Blob(['x'], { type: 'image/png' }) })
      const wrapper = mountGallery([item])
      const copyImage = wrapper.get('[data-testid="studio-card-copy-image"]')
      await copyImage.trigger('click')
      expect(wrapper.emitted('copy-image')).toEqual([[item]])
    } finally {
      vi.unstubAllGlobals()
      if (originalClipboard) {
        Object.defineProperty(window.navigator, 'clipboard', originalClipboard)
      } else {
        // @ts-expect-error 测试环境清理桩属性
        delete window.navigator.clipboard
      }
    }
  })

  it('点预览 emit update:previewIndex（items 的下标），选中态高亮当前卡片', async () => {
    const items = [makeItem({ id: 'a' }), makeItem({ id: 'b', status: 'pending', objectUrl: null, durationMs: null })]
    const wrapper = mountGallery(items, new Set(), 0)
    await wrapper.get('[data-testid="studio-card-preview"]').trigger('click')
    expect(wrapper.emitted('update:previewIndex')).toEqual([[0]])
  })

  it('勾选卡片 emit update:selectedIds；全选发所有 id', async () => {
    const items = [makeItem({ id: 'a' }), makeItem({ id: 'b' })]
    const wrapper = mountGallery(items)

    await wrapper.get('[data-testid="studio-card-select"]').setValue(true)
    const emitted = wrapper.emitted('update:selectedIds')
    expect(emitted?.at(-1)?.[0]).toEqual(new Set(['a']))

    await wrapper.get('[data-testid="studio-select-all"]').trigger('click')
    const selectAllEmitted = wrapper.emitted('update:selectedIds')
    expect(selectAllEmitted?.at(-1)?.[0]).toEqual(new Set(['a', 'b']))
  })

  it('复制提示词按钮 emit copy-prompt', async () => {
    const item = makeItem()
    const wrapper = mountGallery([item])
    await wrapper.get('[data-testid="studio-card-copy-prompt"]').trigger('click')
    expect(wrapper.emitted('copy-prompt')).toEqual([[item]])
  })

  it('选中为空时点删除选中：toast gallery.empty，不发 delete', async () => {
    const wrapper = mountGallery([makeItem()])
    await wrapper.get('[data-testid="studio-delete-selected"]').trigger('click')
    expect(appStore.showInfo).toHaveBeenCalledWith('imageStudio.gallery.empty')
    expect(wrapper.emitted('delete')).toBeUndefined()
  })

  it('选中不为空时点删除选中：对每个选中 id 发 delete', async () => {
    const items = [makeItem({ id: 'a' }), makeItem({ id: 'b' }), makeItem({ id: 'c' })]
    const wrapper = mountGallery(items, new Set(['a', 'c']))
    await wrapper.get('[data-testid="studio-delete-selected"]').trigger('click')
    expect(wrapper.emitted('delete')).toEqual([['a'], ['c']])
  })

  it('点清空 emit clear（确认由父级处理）', async () => {
    const wrapper = mountGallery([makeItem()])
    await wrapper.get('[data-testid="studio-clear-all"]').trigger('click')
    expect(wrapper.emitted('clear')).toHaveLength(1)
  })
})
