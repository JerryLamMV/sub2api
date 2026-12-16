import { describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import ImageStudioSpecs from '../ImageStudioSpecs.vue'
import { resolveGptImageSize } from '@/utils/imageStudio/specs'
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
    ...overrides
  }
}

// v-model:draft 接到本地，模拟父组件回传：emit 之后 props 里是最新值，界面按新值渲染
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

describe('ImageStudioSpecs', () => {
  it('gpt-image 1:1 + 1K：1K/2K 可选，4K 置灰；比例按钮永不禁用', () => {
    const { wrapper } = mountSpecs(makeDraft({ aspectRatio: '1:1', tier: '1K' }))

    for (const aspect of ['1:1', '16:9', '9:16']) {
      expect(isDisabled(wrapper, `studio-aspect-${aspect}`)).toBe(false)
    }
    expect(isDisabled(wrapper, 'studio-tier-1K')).toBe(false)
    expect(isDisabled(wrapper, 'studio-tier-2K')).toBe(false)
    expect(isDisabled(wrapper, 'studio-tier-4K')).toBe(true)
  })

  it('选 16:9 后 1K 置灰；选中档为 auto 时显示 auto 说明', async () => {
    const { wrapper, updates } = mountSpecs(makeDraft({ aspectRatio: '1:1', tier: '1K' }))

    await testIdButton(wrapper, 'studio-aspect-16:9').trigger('click')
    await nextTick()
    expect(updates[0]?.aspectRatio).toBe('16:9')
    expect(isDisabled(wrapper, 'studio-tier-1K')).toBe(true)
    expect(isDisabled(wrapper, 'studio-tier-2K')).toBe(false)
    expect(isDisabled(wrapper, 'studio-tier-4K')).toBe(false)

    const autoWrapper = mountSpecs(makeDraft({ aspectRatio: '1:1', tier: 'auto' })).wrapper
    expect(autoWrapper.text()).toContain('imageStudio.specs.tierAutoHint')
  })

  it('1K 档选中时不显示 auto 说明', () => {
    const { wrapper } = mountSpecs(makeDraft({ aspectRatio: '1:1', tier: '1K' }))
    expect(wrapper.text()).not.toContain('imageStudio.specs.tierAutoHint')
  })

  it('9:16 + 4K：发出的 update:draft 对应 size 2160x3840，1K 置灰', async () => {
    const { wrapper, updates } = mountSpecs(makeDraft({ aspectRatio: '16:9', tier: '4K' }))

    await testIdButton(wrapper, 'studio-aspect-9:16').trigger('click')
    await nextTick()
    expect(isDisabled(wrapper, 'studio-tier-1K')).toBe(true)
    expect(isDisabled(wrapper, 'studio-tier-2K')).toBe(false)
    expect(isDisabled(wrapper, 'studio-tier-4K')).toBe(false)

    const emitted = updates[0]
    expect(emitted?.aspectRatio).toBe('9:16')
    expect(emitted?.tier).toBe('4K')
    expect(resolveGptImageSize(emitted!.aspectRatio, emitted!.tier)).toBe('2160x3840')
  })

  it('换到该档不存在的比例时，tier 回退为 auto', async () => {
    const { wrapper, updates } = mountSpecs(makeDraft({ aspectRatio: '1:1', tier: '1K' }))

    await testIdButton(wrapper, 'studio-aspect-16:9').trigger('click')
    await nextTick()

    expect(updates[0]?.aspectRatio).toBe('16:9')
    expect(updates[0]?.tier).toBe('auto')
  })

  it('非 gpt-image 模型只显示通用说明，不渲染比例/清晰度/高级区', () => {
    const { wrapper } = mountSpecs(makeDraft({ model: 'flux-pro' }), 'flux-pro')

    expect(wrapper.text()).toContain('imageStudio.specs.genericHint')
    for (const aspect of ['1:1', '16:9', '9:16']) {
      expect(wrapper.find(`[data-testid="studio-aspect-${aspect}"]`).exists()).toBe(false)
    }
    for (const tier of ['auto', '1K', '2K', '4K']) {
      expect(wrapper.find(`[data-testid="studio-tier-${tier}"]`).exists()).toBe(false)
    }
    expect(wrapper.find('details').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('imageStudio.advanced.title')
  })

  it('张数：点「2」得 2；输入 99 收敛为 10；输入框 min=1 max=10', async () => {
    const { wrapper, updates } = mountSpecs(makeDraft({ aspectRatio: '1:1', tier: 'auto' }))

    await testIdButton(wrapper, 'studio-count-2').trigger('click')
    await nextTick()
    expect(updates[0]?.count).toBe(2)

    const input = wrapper.get('[data-testid="studio-count-input"]')
    expect(input.attributes('min')).toBe('1')
    expect(input.attributes('max')).toBe('10')
    await input.setValue('99')
    await input.trigger('change')
    await nextTick()
    expect(updates[1]?.count).toBe(10)
  })

  it('disabled: true 时所有控件禁用（按钮、输入框、高级区）', () => {
    const { wrapper } = mountSpecs(
      makeDraft({ aspectRatio: '1:1', tier: '1K' }),
      'gpt-image-2',
      true
    )

    for (const aspect of ['1:1', '16:9', '9:16']) {
      expect(isDisabled(wrapper, `studio-aspect-${aspect}`)).toBe(true)
    }
    for (const tier of ['auto', '1K', '2K', '4K']) {
      expect(isDisabled(wrapper, `studio-tier-${tier}`)).toBe(true)
    }
    expect(wrapper.get('[data-testid="studio-count-input"]').attributes('disabled')).toBeDefined()
    for (const count of [1, 2, 4]) {
      expect(isDisabled(wrapper, `studio-count-${count}`)).toBe(true)
    }
    expect(wrapper.get('[data-testid="studio-advanced-transparent"]').attributes('disabled')).toBe(
      ''
    )
  })

  it('layout="bottom"：根节点横排、比例/清晰度降为行内项；默认 side 仍纵向网格', () => {
    const bottom = mountSpecs(makeDraft(), 'gpt-image-2', false, 'bottom')
    expect(bottom.wrapper.attributes('class')).toContain('flex flex-wrap items-center gap-x-6')
    // 比例/清晰度这一对在 bottom 下变成 display: contents，直接参与根节点的横排
    const bottomPair = bottom.wrapper.get('div.contents')
    expect(bottomPair.find('[data-testid="studio-aspect-1:1"]').exists()).toBe(true)
    expect(bottomPair.find('[data-testid="studio-tier-1K"]').exists()).toBe(true)

    const side = mountSpecs(makeDraft())
    expect(side.wrapper.attributes('class')).toContain('space-y-4')
    expect(side.wrapper.attributes('class')).not.toContain('gap-x-6')
    expect(side.wrapper.find('div.contents').exists()).toBe(false)
    expect(side.wrapper.get('div.grid').classes()).toContain('sm:grid-cols-2')
  })
})
