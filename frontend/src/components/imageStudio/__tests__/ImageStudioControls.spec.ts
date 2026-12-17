import { describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import ImageStudioControls from '../ImageStudioControls.vue'
import ImageStudioSpecs from '../ImageStudioSpecs.vue'
import ImageStudioReferencePanel from '../ImageStudioReferencePanel.vue'
import Select from '@/components/common/Select.vue'
import type { SelectOption } from '@/components/common/Select.vue'
import type { ApiKey } from '@/types'
import type { StudioTemplate } from '@/api/imageStudioServer'
import type { ImageStudioDraft } from '@/utils/imageStudio/specs'

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key })
  }
})

enableAutoUnmount(afterEach)

vi.mock('@/stores', () => ({
  useAppStore: () => ({ showError: vi.fn(), showSuccess: vi.fn(), showInfo: vi.fn(), showWarning: vi.fn() })
}))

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
    mode: 'generate',
    inputImages: [],
    style: '',
    quality: 'auto',
    upscale: '',
    ...overrides
  }
}

function makeTemplate(overrides: Partial<StudioTemplate> = {}): StudioTemplate {
  return {
    id: 1,
    name: '风景模板',
    prompt: '山野',
    tags: [],
    params: { count: 1 },
    favorite: false,
    use_count: 0,
    created_at: '2026-12-17T00:00:00Z',
    updated_at: '2026-12-17T00:00:00Z',
    ...overrides
  }
}

interface ControlsOverrides {
  keys?: ApiKey[]
  models?: string[]
  loadingModels?: boolean
  submitting?: boolean
  templates?: StudioTemplate[]
  selectedTemplateId?: number | null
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
      submitting: overrides.submitting ?? false,
      templates: overrides.templates ?? [],
      selectedTemplateId: overrides.selectedTemplateId ?? null,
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
    const options = findSelect(wrapper, 'studio-key-select').props('options') as SelectOption[]
    expect(options).toHaveLength(4)
    expect(options[0]).toMatchObject({ value: 1, disabled: false })
    expect(options[0]?.label).toBe('Key A · OpenAI 组')
    expect(options[1]?.disabled).toBe(true)
    expect(options[1]?.label).toContain('imageStudio.key.unusable.imageDisabled')
    expect(options[2]?.label).toContain('imageStudio.key.unusable.platformUnsupported')
    expect(options[3]?.label).toContain('imageStudio.key.unusable.groupMissing')
  })

  it('分组名和 group_id 都缺失时，选项 label 不出现字面量 null', () => {
    const orphanKey = { ...makeKey(5, 'Key E'), group_id: null, group: undefined }
    const { wrapper } = mountControls({ keys: [orphanKey] })
    const options = findSelect(wrapper, 'studio-key-select').props('options') as SelectOption[]
    expect(options[0]?.label).toBe('Key E — imageStudio.key.unusable.groupMissing')
    expect(options[0]?.label).not.toContain('null')
  })

  it('模型筛选与显示全部开关', async () => {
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
    expect(options.map((option) => option.value)).toEqual(['gpt-image-2', 'gpt-6.2-sol', 'flux-pro'])
  })

  it('draft.model 不在当前目录时补进选项最前面', () => {
    const { wrapper } = mountControls({
      models: ['gpt-image-2', 'gpt-6.2-sol', 'flux-pro'],
      draft: { model: 'old-model-from-other-key' },
      showAll: false
    })
    const options = findSelect(wrapper, 'studio-model-select').props('options') as SelectOption[]
    expect(options.map((option) => option.value)).toEqual([
      'old-model-from-other-key',
      'gpt-image-2',
      'flux-pro'
    ])
  })

  it('没识别出生图模型时显示 model.empty 提示', () => {
    const { wrapper } = mountControls({ models: ['gpt-6.2-sol'], showAll: false })
    expect(wrapper.text()).toContain('imageStudio.model.empty')
  })

  it('多档清晰度模型：渲染档位按钮，按比例禁用不可用档，点击发出 tier', async () => {
    const { wrapper, drafts } = mountControls({
      models: ['gpt-image-2'],
      draft: { model: 'gpt-image-2', aspectRatio: '16:9', tier: 'auto' }
    })
    expect(wrapper.get('[data-testid="studio-tier-1K"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="studio-tier-2K"]').attributes('disabled')).toBeUndefined()
    await wrapper.get('[data-testid="studio-tier-4K"]').trigger('click')
    expect(drafts.at(-1)?.tier).toBe('4K')
  })

  it('非 gpt-image 模型隐藏清晰度档位', () => {
    const { wrapper } = mountControls({ draft: { model: 'flux-pro' } })
    expect(wrapper.find('[data-testid="studio-tier-2K"]').exists()).toBe(false)
  })

  it('文生图/图生图切换：编辑模式显示参考图面板', async () => {
    const { wrapper, drafts } = mountControls({ draft: { model: 'gpt-image-2' } })
    expect(wrapper.findComponent(ImageStudioReferencePanel).exists()).toBe(false)
    await wrapper.get('[data-testid="studio-mode-edit"]').trigger('click')
    expect(drafts.at(-1)?.mode).toBe('edit')
    await wrapper.setProps({ draft: { ...makeDraft({ model: 'gpt-image-2' }), mode: 'edit' } })
    await nextTick()
    expect(wrapper.findComponent(ImageStudioReferencePanel).exists()).toBe(true)
  })

  it('模板快速选择：选择模板发 apply-template', async () => {
    const { wrapper } = mountControls({ templates: [makeTemplate()] })
    const select = wrapper
      .findAllComponents(Select)
      .find((candidate) => candidate.props('ariaLabel') === 'imageStudio.templates.quickLabel')
    expect(select).toBeDefined()
    await select!.vm.$emit('update:modelValue', 1)
    expect(wrapper.emitted('apply-template')).toEqual([[1]])
  })

  it('提交中禁用生成与 Ctrl+Enter；非提交中点击生成 emit generate', async () => {
    const submitting = mountControls({ submitting: true, draft: { model: 'gpt-image-2' } })
    expect(submitting.wrapper.get('[data-testid="studio-generate"]').attributes('disabled')).toBeDefined()
    await submitting.wrapper.find('textarea').trigger('keydown', { key: 'Enter', ctrlKey: true })
    expect(submitting.wrapper.emitted('generate')).toBeUndefined()

    const idle = mountControls({ draft: { model: 'gpt-image-2' } })
    await idle.wrapper.find('textarea').trigger('keydown', { key: 'Enter', ctrlKey: true })
    expect(idle.wrapper.emitted('generate')).toHaveLength(1)
    await idle.wrapper.find('textarea').trigger('keydown', { key: 'Enter' })
    expect(idle.wrapper.emitted('generate')).toHaveLength(1)
    await idle.wrapper.get('[data-testid="studio-generate"]').trigger('click')
    expect(idle.wrapper.emitted('generate')).toHaveLength(2)
  })

  it('提示词输入与清空都通过整对象替换 draft', async () => {
    const { wrapper, drafts } = mountControls()
    await wrapper.find('textarea').setValue('a cat in a teacup')
    expect(drafts.at(-1)?.prompt).toBe('a cat in a teacup')
    await wrapper.get('[data-testid="studio-prompt-clear"]').trigger('click')
    expect(drafts.at(-1)?.prompt).toBe('')
  })

  it('layout="bottom"：横排布局并把 layout 传给 Specs', () => {
    const { wrapper } = mountControls({ layout: 'bottom' })
    expect(wrapper.attributes('class')).toContain('lg:flex-row')
    expect(wrapper.attributes('class')).toContain('lg:flex-wrap')
    expect(wrapper.findComponent(ImageStudioSpecs).props('layout')).toBe('bottom')
    const { wrapper: side } = mountControls()
    expect(side.attributes('class')).toContain('space-y-4')
    expect(side.findComponent(ImageStudioSpecs).props('layout')).toBe('side')
  })
})
