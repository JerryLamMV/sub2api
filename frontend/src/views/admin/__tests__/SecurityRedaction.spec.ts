import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { useStepUp } from '@/composables/useStepUp'
import SecurityRedaction from '../settings/SecurityRedaction.vue'

const mocks = vi.hoisted(() => ({ getSecurityRedaction: vi.fn(), saveSecurityRedaction: vi.fn() }))
vi.mock('@/api/admin/settings', () => ({ settingsAPI: mocks }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError: vi.fn(), showSuccess: vi.fn() }) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))

it('retries the same rules after verification without enabling original access', async () => {
  const policy = { version: 1, extra_keys: [], store_full_prompt: false, show_full_prompt_to_super_admin: false }
  mocks.getSecurityRedaction.mockResolvedValue(policy)
  mocks.saveSecurityRedaction.mockRejectedValueOnce({ code: 'STEP_UP_REQUIRED' })
    .mockImplementationOnce(async payload => payload)
  const stepUp = useStepUp()
  const wrapper = mount(SecurityRedaction, { props: { stepUp } })
  await flushPromises()
  await wrapper.get('textarea').setValue('customer_token\norder_id')
  await wrapper.findAll('[role="switch"]')[0].trigger('click')
  await wrapper.get('button.btn-primary').trigger('click')
  await flushPromises()
  expect(stepUp.visible.value).toBe(true)
  stepUp.onVerified()
  await flushPromises()
  expect(mocks.saveSecurityRedaction).toHaveBeenCalledTimes(2)
  expect(mocks.saveSecurityRedaction).toHaveBeenLastCalledWith({
    version: 1, extra_keys: ['customer_token', 'order_id'], store_full_prompt: true, show_full_prompt_to_super_admin: false,
  })
})
