import { describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import ImageStudioTemplates from '../ImageStudioTemplates.vue'
import type { StudioTemplate } from '@/api/imageStudioServer'

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return { ...actual, useI18n: () => ({ t: (key: string) => key }) }
})

enableAutoUnmount(afterEach)

function makeTemplate(overrides: Partial<StudioTemplate> = {}): StudioTemplate {
  return {
    id: 1,
    name: '山野',
    prompt: '山野风景',
    tags: ['风景'],
    params: { model: 'gpt-image-2', count: 1, aspect_ratio: '16:9', tier: '2K' },
    favorite: false,
    use_count: 2,
    created_at: '2026-12-17T00:00:00Z',
    updated_at: '2026-12-17T00:00:00Z',
    ...overrides
  }
}

describe('ImageStudioTemplates', () => {
  it('renders starter templates and emits apply/save starter', async () => {
    const wrapper = mount(ImageStudioTemplates, {
      props: { templates: [makeTemplate()], loading: false }
    })
    expect(wrapper.find('[data-testid="studio-template-card"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('imageStudio.templates.startersTitle')
    await wrapper.get('[data-testid="studio-starter-apply"]').trigger('click')
    expect(wrapper.emitted('apply-starter')?.[0]?.[0]).toMatchObject({ key: 'landscape' })
    await wrapper.get('[data-testid="studio-starter-save"]').trigger('click')
    expect(wrapper.emitted('save-starter')?.[0]?.[0]).toMatchObject({ key: 'landscape' })
  })

  it('filters by search/favorite and emits template actions', async () => {
    const first = makeTemplate()
    const second = makeTemplate({ id: 2, name: '产品图', prompt: '静物', tags: ['产品'], favorite: true })
    const wrapper = mount(ImageStudioTemplates, { props: { templates: [first, second], loading: false } })
    await wrapper.get('[data-testid="studio-template-search"]').setValue('静物')
    expect(wrapper.findAll('[data-testid="studio-template-card"]')).toHaveLength(1)
    await wrapper.get('[data-testid="studio-template-search"]').setValue('')
    await wrapper.get('[data-testid="studio-template-favorites"]').trigger('click')
    expect(wrapper.findAll('[data-testid="studio-template-card"]')).toHaveLength(1)
    expect(wrapper.text()).toContain('产品图')

    await wrapper.get('[data-testid="studio-template-apply"]').trigger('click')
    expect(wrapper.emitted('apply')).toEqual([[second]])
    await wrapper.get('[data-testid="studio-template-edit"]').trigger('click')
    expect(wrapper.emitted('edit')).toEqual([[second]])
    await wrapper.get('[data-testid="studio-template-duplicate"]').trigger('click')
    expect(wrapper.emitted('duplicate')).toEqual([[second]])
    await wrapper.get('[data-testid="studio-template-delete"]').trigger('click')
    expect(wrapper.emitted('delete')).toEqual([[second]])
    await wrapper.get('[data-testid="studio-template-favorite"]').trigger('click')
    expect(wrapper.emitted('toggle-favorite')).toEqual([[second]])
    await wrapper.get('[data-testid="studio-template-new"]').trigger('click')
    expect(wrapper.emitted('create')).toHaveLength(1)
  })

  it('shows empty states', () => {
    const empty = mount(ImageStudioTemplates, { props: { templates: [], loading: false } })
    expect(empty.text()).toContain('imageStudio.templates.empty')
    const loading = mount(ImageStudioTemplates, { props: { templates: [], loading: true } })
    expect(loading.find('.animate-spin').exists()).toBe(true)
  })
})
