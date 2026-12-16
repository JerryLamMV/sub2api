import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createImageStudioKey,
  fetchActiveApiKeys,
  fetchAvailableGroups,
  fetchGatewayModels,
  postImageGeneration,
  ImageStudioGatewayError
} from '../imageStudio'
import type { ApiKey, Group } from '@/types'

const { list, create, getAvailable } = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  getAvailable: vi.fn()
}))
vi.mock('@/api/keys', () => ({ keysAPI: { list, create } }))
vi.mock('@/api/groups', () => ({ userGroupsAPI: { getAvailable } }))

function makeKey(id: number): ApiKey {
  return {
    id,
    user_id: 1,
    key: `sk-key-${id}`,
    name: `key-${id}`,
    group_id: null,
    status: 'active',
    ip_whitelist: [],
    ip_blacklist: [],
    last_used_at: null,
    last_used_ip: null,
    quota: 0,
    quota_used: 0,
    expires_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    current_concurrency: 0,
    rate_limit_5h: 0,
    rate_limit_1d: 0,
    rate_limit_7d: 0,
    usage_5h: 0,
    usage_1d: 0,
    usage_7d: 0,
    window_5h_start: null,
    window_1d_start: null,
    window_7d_start: null,
    reset_5h_at: null,
    reset_1d_at: null,
    reset_7d_at: null
  }
}

interface FakeResponseInit {
  ok?: boolean
  status?: number
  body?: string
  contentType?: string | null
}

function makeResponse({ ok = true, status = 200, body = '', contentType = null }: FakeResponseInit = {}) {
  return {
    ok,
    status,
    text: async () => body,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? contentType : null) }
  }
}

describe('image studio gateway client', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    list.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  describe('image studio key and group helpers', () => {
    beforeEach(() => {
      create.mockReset()
      getAvailable.mockReset()
    })

    it('fetchAvailableGroups delegates to userGroupsAPI.getAvailable', async () => {
      const groups = [
        { id: 3, name: 'OpenAI 组', status: 'active', platform: 'openai', allow_image_generation: true }
      ] as Group[]
      getAvailable.mockResolvedValue(groups)

      const result = await fetchAvailableGroups()

      expect(result).toBe(groups)
      expect(getAvailable).toHaveBeenCalledTimes(1)
      expect(getAvailable).toHaveBeenCalledWith()
    })

    it('propagates a getAvailable failure without wrapping', async () => {
      const originalError = new Error('network down')
      getAvailable.mockRejectedValue(originalError)

      await expect(fetchAvailableGroups()).rejects.toBe(originalError)
    })

    it('createImageStudioKey calls keysAPI.create with (name, group.id) and no quota/expiry args', async () => {
      const created = makeKey(9)
      create.mockResolvedValue(created)
      const group = { id: 3, name: 'OpenAI 组' } as Group

      const result = await createImageStudioKey(group, '生图工作台')

      expect(result).toBe(created)
      expect(create).toHaveBeenCalledTimes(1)
      // 恰好两个参数：名称 + 分组 id；限额与有效期走接口默认值
      expect(create.mock.calls[0]).toEqual(['生图工作台', 3])
    })

    it('propagates a create failure without wrapping', async () => {
      const originalError = new Error('quota invalid')
      create.mockRejectedValue(originalError)

      await expect(createImageStudioKey({ id: 5 } as Group, '生图工作台')).rejects.toBe(originalError)
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('fetchActiveApiKeys', () => {
    it('pages through active keys with pageSize 100 and the documented filters', async () => {
      const k1 = makeKey(1)
      const k2 = makeKey(2)
      list.mockImplementation((page: number) =>
        page === 1
          ? Promise.resolve({ items: [k1], total: 2, page: 1, page_size: 100, pages: 2 })
          : Promise.resolve({ items: [k2], total: 2, page: 2, page_size: 100, pages: 2 })
      )
      const controller = new AbortController()

      const result = await fetchActiveApiKeys(controller.signal)

      expect(result).toEqual([k1, k2])
      const filters = { status: 'active', sort_by: 'created_at', sort_order: 'desc' }
      expect(list).toHaveBeenCalledTimes(2)
      expect(list.mock.calls.map((call) => call.slice(0, 3))).toEqual([
        [1, 100, filters],
        [2, 100, filters]
      ])
      // signal 必须是同一个实例透传，而不是结构相等
      expect(list.mock.calls[0][3].signal).toBe(controller.signal)
      expect(list.mock.calls[1][3].signal).toBe(controller.signal)
    })

    it('stops after the first page when pages is missing to avoid looping forever', async () => {
      const k1 = makeKey(7)
      list.mockResolvedValue({ items: [k1], total: 1, page: 1, page_size: 100 })

      const result = await fetchActiveApiKeys()

      expect(result).toEqual([k1])
      expect(list).toHaveBeenCalledTimes(1)
    })

    it('stops immediately on an empty page', async () => {
      list.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 100, pages: 5 })

      const result = await fetchActiveApiKeys()

      expect(result).toEqual([])
      expect(list).toHaveBeenCalledTimes(1)
    })

    it('propagates the original keysAPI.list error without wrapping', async () => {
      const originalError = new Error('request failed with status 500')
      list.mockRejectedValue(originalError)

      await expect(fetchActiveApiKeys()).rejects.toBe(originalError)
    })
  })

  describe('fetchGatewayModels', () => {
    it('requests the gateway models endpoint with a bearer token and parses the catalog', async () => {
      fetchMock.mockResolvedValue(
        makeResponse({ body: JSON.stringify({ data: [{ id: 'gpt-image-2' }] }) })
      )

      const models = await fetchGatewayModels('sk-test')

      expect(fetchMock).toHaveBeenCalledTimes(1)
      const [url, init] = fetchMock.mock.calls[0]
      expect(url.endsWith('/v1/models')).toBe(true)
      expect(init.headers).toEqual({ Authorization: 'Bearer sk-test' })
      expect(models).toEqual(['gpt-image-2'])
    })

    it('throws ImageStudioGatewayError with the API error message on HTTP 401', async () => {
      fetchMock.mockResolvedValue(
        makeResponse({ ok: false, status: 401, body: '{"error":{"message":"Invalid API key"}}' })
      )

      const error = await fetchGatewayModels('sk-test').catch((caught) => caught)

      expect(error).toBeInstanceOf(ImageStudioGatewayError)
      expect(error.name).toBe('ImageStudioGatewayError')
      expect(error.status).toBe(401)
      expect(error.message).toBe('Invalid API key')
    })

    it('returns an empty list when a 200 body is not JSON (e.g. a proxy HTML page)', async () => {
      fetchMock.mockResolvedValue(makeResponse({ body: '<html><body>proxy page</body></html>' }))

      await expect(fetchGatewayModels('sk-test')).resolves.toEqual([])
    })
  })

  describe('postImageGeneration', () => {
    const payload = { model: 'gpt-image-2', prompt: 'a cat' }

    it('POSTs JSON with the bearer token, passes the signal through and returns the raw result', async () => {
      fetchMock.mockResolvedValue(
        makeResponse({ body: '{"id":"gen_1"}', contentType: 'application/json' })
      )
      const controller = new AbortController()

      const result = await postImageGeneration('sk-test', payload, controller.signal)

      expect(fetchMock).toHaveBeenCalledTimes(1)
      const [url, init] = fetchMock.mock.calls[0]
      expect(url.endsWith('/v1/images/generations')).toBe(true)
      expect(init.method).toBe('POST')
      expect(init.headers).toEqual({
        Authorization: 'Bearer sk-test',
        'Content-Type': 'application/json'
      })
      expect(init.body).toBe(JSON.stringify(payload))
      expect(init.signal).toBe(controller.signal)
      expect(result).toEqual({
        status: 200,
        bodyText: '{"id":"gen_1"}',
        contentType: 'application/json'
      })
    })

    it('returns a 200 body untouched even when it carries an error object', async () => {
      const bodyText = JSON.stringify({ error: { message: 'upstream failed', code: 'upstream_error' } })
      fetchMock.mockResolvedValue(makeResponse({ body: bodyText, contentType: 'application/json' }))

      const result = await postImageGeneration('sk-test', payload, new AbortController().signal)

      expect(result).toEqual({ status: 200, bodyText, contentType: 'application/json' })
    })

    it('throws ImageStudioGatewayError on non-2xx responses', async () => {
      fetchMock.mockResolvedValue(
        makeResponse({ ok: false, status: 429, body: '{"error":{"message":"rate limited"}}' })
      )

      const error = await postImageGeneration('sk-test', payload, new AbortController().signal).catch(
        (caught) => caught
      )

      expect(error).toBeInstanceOf(ImageStudioGatewayError)
      expect(error.status).toBe(429)
      expect(error.message).toBe('rate limited')
    })
  })

  describe('error handling', () => {
    it('rethrows AbortError untouched', async () => {
      const abortError = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' })
      fetchMock.mockRejectedValue(abortError)
      const controller = new AbortController()

      await expect(postImageGeneration('sk-test', {}, controller.signal)).rejects.toBe(abortError)
      await expect(fetchGatewayModels('sk-test', controller.signal)).rejects.toBe(abortError)
    })

    it('wraps non-abort fetch failures as ImageStudioGatewayError with status 0', async () => {
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))

      const error = await fetchGatewayModels('sk-test').catch((caught) => caught)

      expect(error).toBeInstanceOf(ImageStudioGatewayError)
      expect(error.status).toBe(0)
      expect(error.message).toBe('Failed to fetch')
    })

    it('uses String(err) for rejections that are not Error instances', async () => {
      fetchMock.mockRejectedValue('network down')

      const error = await fetchGatewayModels('sk-test').catch((caught) => caught)

      expect(error).toBeInstanceOf(ImageStudioGatewayError)
      expect(error.status).toBe(0)
      expect(error.message).toBe('network down')
    })

    it('falls back to raw body text (or the HTTP status) when an error body is not JSON', async () => {
      fetchMock.mockResolvedValue(makeResponse({ ok: false, status: 502, body: '  Bad Gateway  ' }))
      const textError = await fetchGatewayModels('sk-test').catch((caught) => caught)
      expect(textError).toBeInstanceOf(ImageStudioGatewayError)
      expect(textError.status).toBe(502)
      expect(textError.message).toBe('Bad Gateway')

      fetchMock.mockResolvedValue(makeResponse({ ok: false, status: 500, body: '   ' }))
      const emptyError = await fetchGatewayModels('sk-test').catch((caught) => caught)
      expect(emptyError).toBeInstanceOf(ImageStudioGatewayError)
      expect(emptyError.status).toBe(500)
      expect(emptyError.message).toBe('HTTP 500')
    })

    it('still throws ImageStudioGatewayError when reading the error body itself fails', async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 502,
        text: async () => {
          throw new TypeError('boom')
        }
      })

      const error = await fetchGatewayModels('sk-test').catch((caught) => caught)

      expect(error).toBeInstanceOf(ImageStudioGatewayError)
      expect(error.status).toBe(502)
      expect(error.message).toBe('HTTP 502')
    })

    it('wraps a 2xx body read failure in fetchGatewayModels as ImageStudioGatewayError with status 0', async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => {
          throw new TypeError('Failed to fetch')
        },
        headers: { get: () => null }
      })

      const error = await fetchGatewayModels('sk-test').catch((caught) => caught)

      expect(error).toBeInstanceOf(ImageStudioGatewayError)
      expect(error.status).toBe(0)
      expect(error.message).toBe('Failed to fetch')
    })

    it('wraps a 2xx body read failure in postImageGeneration as ImageStudioGatewayError with status 0', async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => {
          throw new TypeError('Failed to fetch')
        },
        headers: { get: () => null }
      })

      const error = await postImageGeneration(
        'sk-test',
        { model: 'gpt-image-2' },
        new AbortController().signal
      ).catch((caught) => caught)

      expect(error).toBeInstanceOf(ImageStudioGatewayError)
      expect(error.status).toBe(0)
      expect(error.message).toBe('Failed to fetch')
    })

    it('rethrows an AbortError raised while reading a 2xx body untouched', async () => {
      const abortError = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' })
      const abortedResponse = {
        ok: true,
        status: 200,
        text: async () => {
          throw abortError
        },
        headers: { get: () => null }
      }

      fetchMock.mockResolvedValue(abortedResponse)
      await expect(fetchGatewayModels('sk-test')).rejects.toBe(abortError)

      fetchMock.mockResolvedValue(abortedResponse)
      await expect(
        postImageGeneration('sk-test', {}, new AbortController().signal)
      ).rejects.toBe(abortError)
    })
  })
})
