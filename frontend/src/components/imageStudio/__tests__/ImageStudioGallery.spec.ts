import { describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import ImageStudioGallery from '../ImageStudioGallery.vue'
import type { StudioAsset } from '@/api/imageStudioServer'

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return { ...actual, useI18n: () => ({ t: (key: string) => key }) }
})

enableAutoUnmount(afterEach)

function makeAsset(overrides: Partial<StudioAsset> = {}): StudioAsset {
  return {
    id: 1,
    job_id: 9,
    index: 0,
    mime_type: 'image/png',
    width: 2048,
    height: 2048,
    bytes: 1024,
    actual_size: '2048x2048',
    model: 'gpt-image-2',
    output_format: 'png',
    upscaled: true,
    created_at: '2026-12-17T00:00:00Z',
    job_prompt: 'a cat in a teacup',
    ...overrides
  }
}

describe('ImageStudioGallery', () => {
  it('空列表显示空文案与提示', () => {
    const wrapper = mount(ImageStudioGallery, {
      props: { assets: [], urls: {}, emptyText: 'empty', emptyHint: 'hint' }
    })
    expect(wrapper.text()).toContain('empty')
    expect(wrapper.text()).toContain('hint')
  })

  it('加载中且无数据时显示加载态', () => {
    const wrapper = mount(ImageStudioGallery, {
      props: { assets: [], urls: {}, loading: true }
    })
    expect(wrapper.find('.animate-spin').exists()).toBe(true)
  })

  it('渲染图片、提示词、模型与本地放大标记，并发出操作事件', async () => {
    const asset = makeAsset()
    const wrapper = mount(ImageStudioGallery, {
      props: { assets: [asset], urls: { 1: 'blob:asset-1' } }
    })
    expect(wrapper.find('img').attributes('src')).toBe('blob:asset-1')
    expect(wrapper.text()).toContain('a cat in a teacup')
    expect(wrapper.text()).toContain('imageStudio.gallery.upscaled')
    expect(wrapper.text()).toContain('gpt-image-2')

    await wrapper.get('[data-testid="studio-asset-preview"]').trigger('click')
    expect(wrapper.emitted('preview')).toEqual([[0]])
    await wrapper.get('[data-testid="studio-asset-download"]').trigger('click')
    expect(wrapper.emitted('download')).toEqual([[asset]])
    await wrapper.get('[data-testid="studio-asset-copy-prompt"]').trigger('click')
    expect(wrapper.emitted('copy-prompt')).toEqual([[asset]])
    await wrapper.get('[data-testid="studio-asset-use-reference"]').trigger('click')
    expect(wrapper.emitted('use-reference')).toEqual([[asset]])
    await wrapper.get('[data-testid="studio-asset-reuse"]').trigger('click')
    expect(wrapper.emitted('reuse')).toEqual([[asset]])
    await wrapper.get('[data-testid="studio-asset-delete"]').trigger('click')
    expect(wrapper.emitted('delete')).toEqual([[asset]])
  })

  it('无 URL 时显示加载占位且不渲染复制图片按钮', () => {
    const wrapper = mount(ImageStudioGallery, {
      props: { assets: [makeAsset()], urls: {} }
    })
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-asset-copy-image"]').exists()).toBe(false)
  })
})
