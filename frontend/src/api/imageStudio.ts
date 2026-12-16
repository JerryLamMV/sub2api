/**
 * Image Studio gateway client
 * Browser-direct gateway calls authenticated with the user's own API key.
 * Only handles HTTP concerns here; business success/failure of a generation
 * response is decided by the response parser (utils/imageStudio/response).
 */

import { keysAPI } from './keys'
import { userGroupsAPI } from './groups'
import { buildGatewayUrl } from './client'
import { parseModelCatalog } from '@/utils/imageStudio/models'
import type { ApiKey, Group } from '@/types'

export class ImageStudioGatewayError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message)
    this.name = 'ImageStudioGatewayError'
  }
}

function extractErrorMessage(bodyText: string, status: number): string {
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: unknown } }
    const message = parsed?.error?.message
    if (typeof message === 'string' && message.trim()) {
      return message
    }
  } catch {
    // Not JSON — fall through and use the raw text.
  }
  return bodyText.trim().slice(0, 300) || 'HTTP ' + status
}

// 2xx 响应体的读取失败与连接失败同一口径：收敛成 ImageStudioGatewayError(message, 0)；中止照旧原样抛出。
async function readSuccessBody(response: Response): Promise<string> {
  try {
    return await response.text()
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      throw err
    }
    const message = err instanceof Error && err.message ? err.message : String(err)
    throw new ImageStudioGatewayError(message, 0)
  }
}

async function gatewayFetch(path: string, apiKey: string, init: RequestInit = {}): Promise<Response> {
  let response: Response
  try {
    response = await fetch(buildGatewayUrl(path), {
      ...init,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(init.headers ?? {})
      }
    })
  } catch (err) {
    // Abort must surface untouched so the page can show its own cancelled state.
    if ((err as { name?: string })?.name === 'AbortError') {
      throw err
    }
    const message = err instanceof Error && err.message ? err.message : String(err)
    throw new ImageStudioGatewayError(message, 0)
  }
  if (!response.ok) {
    let bodyText: string
    try {
      bodyText = await response.text()
    } catch (err) {
      // 读错误响应体本身的网络错误也要收敛成 ImageStudioGatewayError；中止照旧原样抛出。
      if ((err as { name?: string })?.name === 'AbortError') {
        throw err
      }
      throw new ImageStudioGatewayError('HTTP ' + response.status, response.status)
    }
    throw new ImageStudioGatewayError(extractErrorMessage(bodyText, response.status), response.status)
  }
  return response
}

/**
 * List all active API keys, paging through the whole collection (pageSize 100).
 */
export async function fetchActiveApiKeys(signal?: AbortSignal): Promise<ApiKey[]> {
  const items: ApiKey[] = []
  let page = 1
  while (true) {
    const response = await keysAPI.list(
      page,
      100,
      { status: 'active', sort_by: 'created_at', sort_order: 'desc' },
      { signal }
    )
    const pageItems = response.items || []
    items.push(...pageItems)
    // A missing/invalid `pages` value must not cause an infinite loop.
    const pages =
      typeof response.pages === 'number' && Number.isFinite(response.pages) && response.pages > 0
        ? response.pages
        : 1
    if (page >= pages || pageItems.length === 0) {
      break
    }
    page += 1
  }
  return items
}

/**
 * Fetch the gateway model catalog and parse the model ids.
 * A 200 whose body is not JSON (e.g. a proxy HTML page) yields [] instead of throwing.
 */
export async function fetchGatewayModels(apiKey: string, signal?: AbortSignal): Promise<string[]> {
  const response = await gatewayFetch('/v1/models', apiKey, { signal })
  const bodyText = await readSuccessBody(response)
  let body: unknown = null
  try {
    body = JSON.parse(bodyText)
  } catch {
    body = null
  }
  return parseModelCatalog(body)
}

/**
 * Submit one image generation request. HTTP concerns only — a 200 body carrying
 * an `error` object is returned as-is for the response parser to judge.
 */
export async function postImageGeneration(
  apiKey: string,
  payload: Record<string, unknown>,
  signal: AbortSignal
): Promise<{ status: number; bodyText: string; contentType: string | null }> {
  const response = await gatewayFetch('/v1/images/generations', apiKey, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal
  })
  return {
    status: response.status,
    bodyText: await readSuccessBody(response),
    contentType: response.headers.get('content-type')
  }
}

/**
 * List the groups the current user may bind keys to (GET /api/v1/groups/available).
 * Used to pick a candidate group when offering to auto-create an image key.
 */
export function fetchAvailableGroups(): Promise<Group[]> {
  return userGroupsAPI.getAvailable()
}

/**
 * Create an image key in the given group (POST /api/v1/keys).
 * Only name and group are set — quota / expiry use the API defaults.
 */
export function createImageStudioKey(group: Group, name: string): Promise<ApiKey> {
  return keysAPI.create(name, group.id)
}
