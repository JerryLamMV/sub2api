import { describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import ImageStudioTemplateDialog from '../ImageStudioTemplateDialog.vue'
import type { StudioTemplate } from '@/api/imageStudioServer'

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return { ...actual, useI18n: () => ({ t: (key: string) => key }) }
})
vi.mock('@/components/common/BaseDialog.vue', () => ({
  default: {
    props: ['show', 'title'],
    emits: ['close'],
    template: '<div><slot /><slot name="footer" /></div>'
  }
}))

enableAutoUnmount(afterEach)

describe('ImageStudioTemplateDialog', () => {
  it('submits a new template payload from the form', async () => {
    const wrapper = mount(ImageStudioTemplateDialog, {
      props: { show: true, template: null, models: ['gpt-image-2', 'gpt-image-2.6-flare'], saving: false }
    })
    await wrapper.get('[data-testid="studio-template-name"]').setValue('  风景  ')
    await wrapper.get('[data-testid="studio-template-prompt"]').setValue('山野日出')
    await wrapper.get('[data-testid="studio-template-tags"]').setValue('风景, 电影感，风景')
    await wrapper.get('[data-testid="studio-template-save"]').trigger('click')
    const payload = wrapper.emitted('submit')?.[0]?.[0] as Record<string, any>
    expect(payload.name).toBe('风景')
    expect(payload.prompt).toBe('山野日出')
    expect(payload.tags).toEqual(['风景', '电影感'])
    expect(payload.params).toMatchObject({ count: 1, aspect_ratio: '1:1', tier: '2K' })
    expect(payload.favorite).toBe(false)
  })

  it('prefills from an existing template and emits close', async () => {
    const template: StudioTemplate = {
      id: 3,
      name: '旧模板',
      prompt: '旧提示词',
      tags: ['a', 'b'],
      params: {
        model: 'gpt-image-2',
        count: 2,
        aspect_ratio: '16:9',
        tier: '4K',
        quality: 'high',
        output_format: 'webp',
        style: 'soft',
        upscale: '4k'
      },
      favorite: true,
      use_count: 1,
      created_at: '2026-12-17T00:00:00Z',
      updated_at: '2026-12-17T00:00:00Z'
    }
    const wrapper = mount(ImageStudioTemplateDialog, {
      props: { show: true, template, models: ['gpt-image-2'], saving: false }
    })
    expect((wrapper.get('[data-testid="studio-template-name"]').element as HTMLInputElement).value).toBe('旧模板')
    expect((wrapper.get('[data-testid="studio-template-prompt"]').element as HTMLTextAreaElement).value).toBe('旧提示词')
    expect((wrapper.get('[data-testid="studio-template-tags"]').element as HTMLInputElement).value).toBe('a, b')
    await wrapper.findAll('button').find((button) => button.text() === 'imageStudio.actions.cancel')!.trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
