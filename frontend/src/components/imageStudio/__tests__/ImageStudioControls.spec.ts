import { describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import ImageStudioControls from '../ImageStudioControls.vue'
import ImageStudioSpecs from '../ImageStudioSpecs.vue'
import Select from '@/components/common/Select.vue'
import type { SelectOption } from '@/components/common/Select.vue'
import type { ApiKey } from '@/types'
import type { ImageStudioDraft } from '@/utils/imageStudio/specs'

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key })
  }
})

enableAutoUnmount(afterEach)

function makeKey(
  id: number,
  name: string,
  group?: { name: string; platform: string; allow_image_generation: boolean }
): ApiKey {
  return {
    id,
    user_id: 1,
    key: `sk-${id}`,
    name,
    group_id: group ? 11 : 99,
    status: 'active',
    group
  } as ApiKey
}

function makeDraft(overrides: Partial<ImageStudioDraft> = {}): ImageStudioDraft {
  return {
    model: '',
    prompt: '',
    count: 1,
    aspectRatio: '1:1',
    tier: 'auto',
    backgroundTransparent: false,
    outputFormat: '',
    ...overrides
  }
}

interface ControlsOverrides {
  keys?: ApiKey[]
  models?: string[]
  loadingModels?: boolean
  running?: boolean
  elapsedSeconds?: number
  draft?: Partial<ImageStudioDraft>
  selectedKeyId?: number | null
  showAll?: boolean
  layout?: 'side' | 'bottom'
}

function mountControls(overrides: ControlsOverrides = {}) {
  const drafts: ImageStudioDraft[] = []
  const wrapper = mount(ImageStudioControls, {
    props: {
      keys: overrides.keys ?? [],
      models: overrides.models ?? [],
      loadingModels: overrides.loadingModels ?? false,
      running: overrides.running ?? false,
      elapsedSeconds: overrides.elapsedSeconds ?? 0,
      draft: makeDraft(overrides.draft),
      selectedKeyId: overrides.selectedKeyId ?? null,
      showAll: overrides.showAll ?? false,
      layout: overrides.layout ?? 'side',
      'onUpdate:draft': (value: ImageStudioDraft) => {
        drafts.push(value)
        void wrapper.setProps({ draft: value })
      },
      'onUpdate:selectedKeyId': (value: number | null) => {
        void wrapper.setProps({ selectedKeyId: value })
      },
      'onUpdate:showAll': (value: boolean) => {
        void wrapper.setProps({ showAll: value })
      }
    }
  })
  return { wrapper, drafts }
}

function findSelect(wrapper: VueWrapper, id: string) {
  const node = wrapper
    .findAllComponents(Select)
    .find((candidate) => candidate.props('id') === id)
  expect(node, `Select with id ${id} should exist`).toBeDefined()
  return node!
}

describe('ImageStudioControls', () => {
  it('不可用的 Key：选项 disabled 并在 label 里写明原因', async () => {
    const { wrapper } = mountControls({
      keys: [
        makeKey(1, 'Key A', { name: 'OpenAI 组', platform: 'openai', allow_image_generation: true }),
        makeKey(2, 'Key B', { name: 'GPT 组', platform: 'openai', allow_image_generation: false }),
        makeKey(3, 'Key C', { name: 'Gemini 组', platform: 'gemini', allow_image_generation: true }),
        makeKey(4, 'Key D')
      ]
    })

    const keySelect = findSelect(wrapper, 'studio-key-select')
    const options = keySelect.props('options') as SelectOption[]

    expect(options).toHaveLength(4)
    expect(options[0]).toMatchObject({ value: 1, disabled: false })
    expect(options[0]?.label).toBe('Key A · OpenAI 组')

    expect(options[1]?.disabled).toBe(true)
    expect(options[1]?.label).toContain('imageStudio.key.unusable.imageDisabled')
    expect(options[2]?.disabled).toBe(true)
    expect(options[2]?.label).toContain('imageStudio.key.unusable.platformUnsupported')
    expect(options[3]?.disabled).toBe(true)
    expect(options[3]?.label).toContain('imageStudio.key.unusable.groupMissing')
    expect(options[3]?.label).toContain('99')

    // 选中 Key 走 v-model:selectedKeyId 发出去
    await keySelect.vm.$emit('update:modelValue', 1)
    await nextTick()
    expect(wrapper.emitted('update:selectedKeyId')).toEqual([[1]])
  })

  it('分组名和 group_id 都缺失时，选项 label 不出现字面量 null', () => {
    const orphanKey = { ...makeKey(5, 'Key E'), group_id: null, group: undefined }
    const { wrapper } = mountControls({ keys: [orphanKey] })

    const options = findSelect(wrapper, 'studio-key-select').props('options') as SelectOption[]
    expect(options).toHaveLength(1)
    // 没有 group 必然带 group_missing 原因后缀，但基础 label 就是 key 名本身
    expect(options[0]?.label).toBe('Key E — imageStudio.key.unusable.groupMissing')
    expect(options[0]?.label).not.toContain('null')
  })

  it('showAll=false 只传识别出的生图模型；打开开关后传全部', async () => {
    const { wrapper } = mountControls({
      models: ['gpt-image-2', 'gpt-6.2-sol', 'flux-pro'],
      showAll: false
    })

    const modelSelect = findSelect(wrapper, 'studio-model-select')
    let options = modelSelect.props('options') as SelectOption[]
    expect(options.map((option) => option.value)).toEqual(['gpt-image-2', 'flux-pro'])

    await wrapper.get('[data-testid="studio-show-all-toggle"]').trigger('click')
    expect(wrapper.emitted('update:showAll')).toEqual([[true]])
    await wrapper.setProps({ showAll: true })
    await nextTick()
    options = modelSelect.props('options') as SelectOption[]
    expect(options.map((option) => option.value)).toEqual([
      'gpt-image-2',
      'gpt-6.2-sol',
      'flux-pro'
    ])
  })

  it('draft.model 不在当前目录时补进选项最前面，避免回退 placeholder', () => {
    const { wrapper } = mountControls({
      models: ['gpt-image-2', 'gpt-6.2-sol', 'flux-pro'],
      draft: { model: 'old-model-from-other-key' },
      showAll: false
    })

    const modelSelect = findSelect(wrapper, 'studio-model-select')
    const options = modelSelect.props('options') as SelectOption[]
    expect(options.map((option) => option.value)).toEqual([
      'old-model-from-other-key',
      'gpt-image-2',
      'flux-pro'
    ])
    // 当前值能匹配到选项，Select 不会显示 placeholder
    expect(modelSelect.props('modelValue')).toBe('old-model-from-other-key')
  })

  it('draft.model 已在目录里时不重复添加', () => {
    const { wrapper } = mountControls({
      models: ['gpt-image-2', 'flux-pro'],
      draft: { model: 'gpt-image-2' },
      showAll: false
    })

    const options = findSelect(wrapper, 'studio-model-select').props('options') as SelectOption[]
    expect(options.map((option) => option.value)).toEqual(['gpt-image-2', 'flux-pro'])
  })

  it('没识别出生图模型时显示 model.empty 提示', () => {
    const { wrapper } = mountControls({ models: ['gpt-6.2-sol'], showAll: false })
    expect(wrapper.text()).toContain('imageStudio.model.empty')
  })

  it('生成中：显示等待秒数与取消按钮，点取消 emit cancel，开始生成禁用，Ctrl+Enter 不触发', async () => {
    const { wrapper } = mountControls({ running: true, elapsedSeconds: 12 })

    expect(wrapper.text()).toContain('imageStudio.actions.generating')
    expect(
      wrapper.get('[data-testid="studio-generate"]').attributes('disabled')
    ).toBeDefined()

    await wrapper.get('[data-testid="studio-cancel"]').trigger('click')
    expect(wrapper.emitted('cancel')).toHaveLength(1)

    await wrapper.find('textarea').trigger('keydown', { key: 'Enter', ctrlKey: true })
    expect(wrapper.emitted('generate')).toBeUndefined()
  })

  it('非生成中：Ctrl+Enter 与点击开始生成都 emit generate；普通回车不触发', async () => {
    const { wrapper } = mountControls({ draft: { model: 'gpt-image-2' } })

    await wrapper.find('textarea').trigger('keydown', { key: 'Enter', ctrlKey: true })
    expect(wrapper.emitted('generate')).toHaveLength(1)

    await wrapper.find('textarea').trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('generate')).toHaveLength(1)

    await wrapper.get('[data-testid="studio-generate"]').trigger('click')
    expect(wrapper.emitted('generate')).toHaveLength(2)
  })

  it('提示词输入与清空都通过整对象替换 draft', async () => {
    const { wrapper, drafts } = mountControls()

    await wrapper.find('textarea').setValue('a cat in a teacup')
    expect(drafts.at(-1)?.prompt).toBe('a cat in a teacup')
    expect(drafts.at(-1)?.count).toBe(1)

    await wrapper.get('[data-testid="studio-prompt-clear"]').trigger('click')
    expect(drafts.at(-1)?.prompt).toBe('')
  })

  it('layout="bottom"：顶层排成横向一行且 layout 传给 Specs；默认 side 纵向堆叠', () => {
    const { wrapper: bottom } = mountControls({ layout: 'bottom' })
    expect(bottom.attributes('class')).toContain('lg:flex-row')
    expect(bottom.attributes('class')).toContain('lg:flex-wrap')
    expect(bottom.attributes('class')).not.toContain('space-y-4')
    // 横向行内的四个区块：提示词 / Key·模型 / 规格 / 动作
    expect(bottom.find('div.min-w-\\[280px\\].flex-1').exists()).toBe(true)
    expect(bottom.findComponent(ImageStudioSpecs).props('layout')).toBe('bottom')

    const { wrapper: side } = mountControls()
    expect(side.attributes('class')).toContain('space-y-4')
    expect(side.attributes('class')).not.toContain('lg:flex-row')
    expect(side.findComponent(ImageStudioSpecs).props('layout')).toBe('side')
  })
})
