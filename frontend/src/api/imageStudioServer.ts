/**
 * Image Studio 服务端接口（用户登录态）。
 * 负责持久化任务队列、任务历史、图库资产与提示词模板库。
 */

import { apiClient } from './client'
import type { PaginatedResponse } from '@/types'

export type StudioJobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled'
export type StudioJobMode = 'generate' | 'edit'

export interface StudioJobParams {
  model?: string
  count: number
  aspect_ratio?: string
  tier?: string
  size?: string
  quality?: string
  background_transparent?: boolean
  output_format?: string
  style?: string
  upscale?: string
}

export interface StudioAsset {
  id: number
  job_id: number
  index: number
  file_name?: string
  mime_type: string
  width: number
  height: number
  bytes: number
  requested_size?: string
  actual_size?: string
  model?: string
  quality?: string
  output_format?: string
  revised_prompt?: string
  upscaled: boolean
  created_at: string
  job_prompt?: string
  job_model?: string
  job_mode?: StudioJobMode
  job_status?: StudioJobStatus
  job_params?: StudioJobParams
}

export interface StudioInputFile {
  index: number
  file_name?: string
  mime_type: string
  bytes: number
}

export interface StudioJob {
  id: number
  api_key_id: number
  api_key_name?: string
  status: StudioJobStatus
  mode: StudioJobMode
  model: string
  prompt: string
  params: StudioJobParams
  inputs?: StudioInputFile[]
  error_message?: string
  warning?: string
  duration_ms: number
  started_at?: string
  finished_at?: string
  created_at: string
  updated_at: string
  assets: StudioAsset[]
}

export interface StudioTemplate {
  id: number
  name: string
  prompt: string
  tags: string[]
  params: StudioJobParams
  favorite: boolean
  use_count: number
  last_used_at?: string
  created_at: string
  updated_at: string
}

export interface CreateStudioJobPayload {
  api_key_id: number
  mode: StudioJobMode
  model: string
  prompt: string
  count: number
  aspect_ratio?: string
  tier?: string
  size?: string
  quality?: string
  background_transparent?: boolean
  output_format?: string
  style?: string
  upscale?: string
  template_id?: number
  input_images?: string[]
}

export interface StudioJobListParams {
  page?: number
  page_size?: number
  status?: StudioJobStatus | 'all' | ''
  q?: string
}

export interface StudioAssetListParams {
  page?: number
  page_size?: number
  q?: string
  model?: string
  orientation?: 'all' | 'landscape' | 'portrait' | 'square' | ''
}

export interface StudioTemplateListParams {
  q?: string
  tag?: string
  sort?: 'updated' | 'used' | 'name'
  favorite?: boolean
}

export interface StudioTemplateInput {
  name?: string
  prompt?: string
  tags?: string[]
  params?: Partial<StudioJobParams>
  favorite?: boolean
}

function cleanParams(params: object): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '' || value === 'all') continue
    out[key] = value
  }
  return out
}

export async function createStudioJob(payload: CreateStudioJobPayload): Promise<StudioJob> {
  const { data } = await apiClient.post<StudioJob>('/image-studio/jobs', payload, { timeout: 60000 })
  return data
}

export async function listStudioJobs(params: StudioJobListParams = {}): Promise<PaginatedResponse<StudioJob>> {
  const { data } = await apiClient.get<PaginatedResponse<StudioJob>>('/image-studio/jobs', {
    params: cleanParams(params)
  })
  return data
}

export async function getStudioJob(id: number): Promise<StudioJob> {
  const { data } = await apiClient.get<StudioJob>(`/image-studio/jobs/${id}`)
  return data
}

export async function cancelStudioJob(id: number): Promise<StudioJob> {
  const { data } = await apiClient.post<StudioJob>(`/image-studio/jobs/${id}/cancel`)
  return data
}

export async function deleteStudioJob(id: number): Promise<void> {
  await apiClient.delete(`/image-studio/jobs/${id}`)
}

export async function listStudioAssets(params: StudioAssetListParams = {}): Promise<PaginatedResponse<StudioAsset>> {
  const { data } = await apiClient.get<PaginatedResponse<StudioAsset>>('/image-studio/assets', {
    params: cleanParams(params)
  })
  return data
}

export async function deleteStudioAsset(id: number): Promise<void> {
  await apiClient.delete(`/image-studio/assets/${id}`)
}

export async function fetchStudioAssetBlob(id: number): Promise<Blob> {
  const { data } = await apiClient.get<Blob>(`/image-studio/assets/${id}/file`, { responseType: 'blob' })
  return data
}

export async function fetchStudioInputBlob(jobId: number, index: number): Promise<Blob> {
  const { data } = await apiClient.get<Blob>(`/image-studio/jobs/${jobId}/inputs/${index}`, {
    responseType: 'blob'
  })
  return data
}

export async function listStudioTemplates(params: StudioTemplateListParams = {}): Promise<StudioTemplate[]> {
  const { data } = await apiClient.get<{ items: StudioTemplate[] }>('/image-studio/templates', {
    params: cleanParams(params)
  })
  return data.items ?? []
}

export async function createStudioTemplate(payload: StudioTemplateInput): Promise<StudioTemplate> {
  const { data } = await apiClient.post<StudioTemplate>('/image-studio/templates', payload)
  return data
}

export async function updateStudioTemplate(
  id: number,
  payload: StudioTemplateInput
): Promise<StudioTemplate> {
  const { data } = await apiClient.patch<StudioTemplate>(`/image-studio/templates/${id}`, payload)
  return data
}

export async function deleteStudioTemplate(id: number): Promise<void> {
  await apiClient.delete(`/image-studio/templates/${id}`)
}

export async function useStudioTemplate(id: number): Promise<StudioTemplate> {
  const { data } = await apiClient.post<StudioTemplate>(`/image-studio/templates/${id}/use`)
  return data
}
