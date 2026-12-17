import { describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import ImageStudioReferencePanel from '../ImageStudioReferencePanel.vue'

const appStore = vi.hoisted(() => ({
  showError: vi.fn(),
  showSuccess: vi.fn(),
  showInfo: vi.fn(),
  showWarning: vi.fn()
}))
vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return { ...actual, useI18n: () => ({ t: (key: string) => key }) }
})
vi.mock('@/stores', () => ({ useAppStore: () => appStore }))

enableAutoUnmount(afterEach)

function makeFile(type = 'image/png', size = 4): File {
  return new File([new Uint8Array(size)], 'ref.png', { type })
}

describe('ImageStudioReferencePanel', () => {
  it('renders existing references, removes one and clears all', async () => {
    const wrapper = mount(ImageStudioReferencePanel, {
      props: { modelValue: ['data:image/png;base64,AAAA', 'data:image/png;base64,BBBB'] }
    })
    expect(wrapper.findAll('img')).toHaveLength(2)
    expect(wrapper.text()).toContain('imageStudio.references.count')
    await wrapper.get('[aria-label="imageStudio.references.remove"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')?.[0]?.[0]).toEqual(['data:image/png;base64,BBBB'])
    await wrapper.get('[data-testid="studio-reference-clear"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')?.[1]?.[0]).toEqual([])
  })

  it('emits pick-gallery and reads selected files as data URLs', async () => {
    const wrapper = mount(ImageStudioReferencePanel, { props: { modelValue: [] } })
    await wrapper.get('[data-testid="studio-reference-from-gallery"]').trigger('click')
    expect(wrapper.emitted('pick-gallery')).toHaveLength(1)

    const input = wrapper.get('input[type="file"]')
    Object.defineProperty(input.element, 'files', { value: [makeFile()], configurable: true })
    await input.trigger('change')
    await new Promise((resolve) => setTimeout(resolve, 20))
    const emitted = wrapper.emitted('update:modelValue')
    expect(emitted).toBeTruthy()
    expect((emitted!.at(-1)![0] as string[])[0]).toMatch(/^data:image\/png;base64,/)
  })

  it('rejects unsupported file types and too many references', async () => {
    appStore.showError.mockClear()
    const wrapper = mount(ImageStudioReferencePanel, { props: { modelValue: [] } })
    const input = wrapper.get('input[type="file"]')
    Object.defineProperty(input.element, 'files', { value: [makeFile('image/gif')], configurable: true })
    await input.trigger('change')
    expect(appStore.showError).toHaveBeenCalledWith('imageStudio.references.errors.type')

    const full = mount(ImageStudioReferencePanel, {
      props: { modelValue: ['a', 'b', 'c', 'd'] }
    })
    const fullInput = full.get('input[type="file"]')
    Object.defineProperty(fullInput.element, 'files', { value: [makeFile()], configurable: true })
    await fullInput.trigger('change')
    expect(appStore.showError).toHaveBeenCalledWith('imageStudio.references.errors.count')
  })
})
