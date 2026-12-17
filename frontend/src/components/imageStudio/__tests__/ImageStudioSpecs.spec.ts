import { describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import ImageStudioSpecs from '../ImageStudioSpecs.vue'
import Select from '@/components/common/Select.vue'
import { IMAGE_STYLE_PRESETS } from '@/utils/imageStudio/styles'
import type { ImageStudioDraft } from '@/utils/imageStudio/specs'

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key })
  }
})

enableAutoUnmount(afterEach)

function makeDraft(overrides: Partial<ImageStudioDraft> = {}): ImageStudioDraft {
  return {
    model: 'gpt-image-2',
    prompt: '',
    count: 1,
    aspectRatio: '1:1',
    tier: 'auto',
    backgroundTransparent: false,
    outputFormat: '',
    mode: 'generate',
    inputImages: [],
    style: '',
    quality: 'auto',
    upscale: '',
    ...overrides
  }
}

function mountSpecs(
  draft: ImageStudioDraft,
  model = 'gpt-image-2',
  disabled = false,
  layout: 'side' | 'bottom' = 'side'
) {
  const updates: ImageStudioDraft[] = []
  const wrapper = mount(ImageStudioSpecs, {
    props: {
      model,
      disabled,
      layout,
      draft,
      'onUpdate:draft': (value: ImageStudioDraft) => {
        updates.push(value)
        void wrapper.setProps({ draft: value })
      }
    }
  })
  return { wrapper, updates }
}

const testIdButton = (wrapper: VueWrapper, testId: string) =>
  wrapper.get(`[data-testid="${testId}"]`)
const isDisabled = (wrapper: VueWrapper, testId: string) =>
  testIdButton(wrapper, testId).attributes('disabled') !== undefined

function findSelect(wrapper: VueWrapper, ariaLabel: string) {
  const node = wrapper
    .findAllComponents(Select)
    .find((candidate) => candidate.props('ariaLabel') === ariaLabel)
  expect(node, `Select with aria-label ${ariaLabel} should exist`).toBeDefined()
  return node!
}

describe('ImageStudioSpecs', () => {
  it('gpt-image 模型渲染比例、质量、放大、风格、张数与高级区', () => {
    const { wrapper } = mountSpecs(makeDraft())
    for (const aspect of ['1:1', '16:9', '9:16']) {
      expect(isDisabled(wrapper, `studio-aspect-${aspect}`)).toBe(false)
    }
    expect(wrapper.find('details').exists()).toBe(true)
    expect(wrapper.text()).toContain('imageStudio.specs.quality')
    expect(wrapper.text()).toContain('imageStudio.specs.upscale')
    expect(wrapper.text()).toContain('imageStudio.specs.style')
    for (const preset of IMAGE_STYLE_PRESETS) {
      expect(wrapper.find(`[data-testid="studio-style-${preset.id}"]`).exists()).toBe(true)
    }
  })

  it('切换比例时若当前清晰度不可用则回退到 auto', async () => {
    const { wrapper, updates } = mountSpecs(makeDraft({ aspectRatio: '1:1', tier: '1K' }))
    await testIdButton(wrapper, 'studio-aspect-16:9').trigger('click')
    await nextTick()
    expect(updates[0]?.aspectRatio).toBe('16:9')
    expect(updates[0]?.tier).toBe('auto')
  })

  it('选择风格预设会写入 draft.style，再点一次取消；清空按钮生效', async () => {
    const { wrapper, updates } = mountSpecs(makeDraft())
    const preset = IMAGE_STYLE_PRESETS[0]
    await testIdButton(wrapper, `studio-style-${preset?.id}`).trigger('click')
    await nextTick()
    expect(updates[0]?.style).toBe(preset?.prompt)

    await testIdButton(wrapper, `studio-style-${preset?.id}`).trigger('click')
    await nextTick()
    expect(updates.at(-1)?.style).toBe('')

    await wrapper.get('[data-testid="studio-style-input"]').setValue('warm light')
    await nextTick()
    expect(updates.at(-1)?.style).toBe('warm light')

    await testIdButton(wrapper, 'studio-style-clear').trigger('click')
    await nextTick()
    expect(updates.at(-1)?.style).toBe('')
  })

  it('质量下拉：2.6 支持 max，老模型回退 high', async () => {
    const high = mountSpecs(makeDraft({ model: 'gpt-image-2.6-flare', quality: 'auto' }), 'gpt-image-2.6-flare')
    const qualitySelect = findSelect(high.wrapper, 'imageStudio.specs.quality')
    await qualitySelect.vm.$emit('update:modelValue', 'max')
    await nextTick()
    expect(high.updates.at(-1)?.quality).toBe('max')

    const legacy = mountSpecs(makeDraft({ model: 'gpt-image-2', quality: 'auto' }), 'gpt-image-2')
    await findSelect(legacy.wrapper, 'imageStudio.specs.quality').vm.$emit('update:modelValue', 'max')
    await nextTick()
    expect(legacy.updates.at(-1)?.quality).toBe('high')
  })

  it('本地放大下拉写入 upscale 并显示提示', async () => {
    const { wrapper, updates } = mountSpecs(makeDraft())
    await findSelect(wrapper, 'imageStudio.specs.upscale').vm.$emit('update:modelValue', '4k')
    await nextTick()
    expect(updates.at(-1)?.upscale).toBe('4k')
    expect(wrapper.text()).toContain('imageStudio.specs.upscaleHint')
  })

  it('非 gpt-image 模型只显示通用说明、风格与张数，不渲染比例/质量/高级区', () => {
    const { wrapper } = mountSpecs(makeDraft({ model: 'flux-pro' }), 'flux-pro')
    expect(wrapper.text()).toContain('imageStudio.specs.genericHint')
    for (const aspect of ['1:1', '16:9', '9:16']) {
      expect(wrapper.find(`[data-testid="studio-aspect-${aspect}"]`).exists()).toBe(false)
    }
    expect(wrapper.find('details').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-style-cinematic"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-count-2"]').exists()).toBe(true)
  })

  it('张数：点 2 得 2；输入 99 收敛为 10', async () => {
    const { wrapper, updates } = mountSpecs(makeDraft())
    await testIdButton(wrapper, 'studio-count-2').trigger('click')
    await nextTick()
    expect(updates[0]?.count).toBe(2)
    const input = wrapper.get('[data-testid="studio-count-input"]')
    expect(input.attributes('min')).toBe('1')
    expect(input.attributes('max')).toBe('10')
    await input.setValue('99')
    await input.trigger('change')
    await nextTick()
    expect(updates.at(-1)?.count).toBe(10)
  })

  it('disabled: true 时禁用所有控件', () => {
    const { wrapper } = mountSpecs(makeDraft({ aspectRatio: '1:1', tier: '1K' }), 'gpt-image-2', true)
    for (const aspect of ['1:1', '16:9', '9:16']) {
      expect(isDisabled(wrapper, `studio-aspect-${aspect}`)).toBe(true)
    }
    for (const count of [1, 2, 4]) {
      expect(isDisabled(wrapper, `studio-count-${count}`)).toBe(true)
    }
    expect(isDisabled(wrapper, 'studio-style-cinematic')).toBe(true)
    expect(wrapper.get('[data-testid="studio-count-input"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="studio-advanced-transparent"]').attributes('disabled')).toBe('')
    expect(findSelect(wrapper, 'imageStudio.specs.quality').props('disabled')).toBe(true)
    expect(findSelect(wrapper, 'imageStudio.specs.upscale').props('disabled')).toBe(true)
  })

  it('layout="bottom" 使用横排布局类', () => {
    const bottom = mountSpecs(makeDraft(), 'gpt-image-2', false, 'bottom')
    expect(bottom.wrapper.attributes('class')).toContain('flex flex-wrap items-start gap-x-6')
    const side = mountSpecs(makeDraft())
    expect(side.wrapper.attributes('class')).toContain('space-y-4')
    expect(side.wrapper.attributes('class')).not.toContain('gap-x-6')
  })
})
