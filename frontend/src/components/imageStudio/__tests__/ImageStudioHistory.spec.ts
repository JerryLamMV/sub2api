import { describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import ImageStudioHistory from '../ImageStudioHistory.vue'
import type { StudioJob } from '@/api/imageStudioServer'

vi.mock('vue-i18n', async () => {
  const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
  return { ...actual, useI18n: () => ({ t: (key: string) => key }) }
})

enableAutoUnmount(afterEach)

function makeJob(overrides: Partial<StudioJob> = {}): StudioJob {
  return {
    id: 1,
    api_key_id: 1,
    api_key_name: 'Key A',
    status: 'succeeded',
    mode: 'generate',
    model: 'gpt-image-2',
    prompt: '山野日出',
    params: { count: 2, size: '2048x2048', tier: '2K' },
    duration_ms: 1200,
    created_at: '2026-12-17T00:00:00Z',
    updated_at: '2026-12-17T00:00:00Z',
    assets: [
      {
        id: 11,
        job_id: 1,
        index: 0,
        mime_type: 'image/png',
        width: 2048,
        height: 2048,
        bytes: 100,
        upscaled: false,
        created_at: '2026-12-17T00:00:00Z'
      }
    ],
    ...overrides
  }
}

function mountHistory(overrides: Partial<InstanceType<typeof ImageStudioHistory>['$props']> = {}) {
  return mount(ImageStudioHistory, {
    props: {
      jobs: [makeJob()],
      urls: { 11: 'blob:11' },
      loading: false,
      total: 1,
      page: 1,
      pages: 1,
      status: 'all',
      query: '',
      ...overrides
    }
  })
}

describe('ImageStudioHistory', () => {
  it('renders jobs with prompt, assets and actions', async () => {
    const job = makeJob()
    const wrapper = mountHistory({ jobs: [job] })
    expect(wrapper.text()).toContain('山野日出')
    expect(wrapper.text()).toContain('imageStudio.history.status.succeeded')
    expect(wrapper.find('img').attributes('src')).toBe('blob:11')

    await wrapper.get('[data-testid="studio-history-reuse"]').trigger('click')
    expect(wrapper.emitted('reuse')).toEqual([[job]])
    await wrapper.get('[data-testid="studio-history-focus"]').trigger('click')
    expect(wrapper.emitted('focus')).toEqual([[job]])
    await wrapper.get('[data-testid="studio-history-delete"]').trigger('click')
    expect(wrapper.emitted('delete')).toEqual([[job]])
    await wrapper.get('button img').exists()
    await wrapper.findAll('button').find((b) => b.attributes('title') !== undefined)?.trigger('click')
    expect(wrapper.emitted('preview')).toBeDefined()
  })

  it('shows cancel/retry for active and failed jobs and emits events', async () => {
    const active = makeJob({ id: 2, status: 'running', assets: [] })
    const failed = makeJob({ id: 3, status: 'failed', error_message: 'boom', assets: [] })
    const wrapper = mountHistory({ jobs: [active, failed], total: 2 })
    expect(wrapper.text()).toContain('boom')
    await wrapper.get('[data-testid="studio-history-cancel"]').trigger('click')
    expect(wrapper.emitted('cancel')).toEqual([[active]])
    await wrapper.get('[data-testid="studio-history-retry"]').trigger('click')
    expect(wrapper.emitted('retry')).toEqual([[failed]])
    expect(wrapper.find('[data-testid="studio-history-delete"]').exists()).toBe(true)
  })

  it('shows empty state, emits refresh, status/query/page changes', async () => {
    const wrapper = mountHistory({
      jobs: [],
      total: 0,
      pages: 3,
      page: 2
    })
    expect(wrapper.text()).toContain('imageStudio.history.empty')
    await wrapper.get('[data-testid="studio-history-refresh"]').trigger('click')
    expect(wrapper.emitted('refresh')).toHaveLength(1)
    await wrapper.get('[data-testid="studio-history-search"]').setValue('cat')
    await wrapper.get('[data-testid="studio-history-search"]').trigger('keydown.enter')
    expect(wrapper.emitted('update:query')).toEqual([['cat']])
    await wrapper.get('[data-testid="studio-history-next"]').trigger('click')
    expect(wrapper.emitted('update:page')).toEqual([[3]])
    await wrapper.get('[data-testid="studio-history-prev"]').trigger('click')
    expect(wrapper.emitted('update:page')).toEqual([[3], [1]])
  })
})
