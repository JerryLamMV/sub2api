import type { StudioJobParams } from '@/api/imageStudioServer'

export interface StudioTemplateStarterDef {
  key: 'landscape' | 'product' | 'architecture' | 'poster'
  params: Partial<StudioJobParams>
}

export interface StudioTemplateStarter {
  key: string
  title: string
  prompt: string
  params: Partial<StudioJobParams>
}

export const STUDIO_TEMPLATE_STARTERS: readonly StudioTemplateStarterDef[] = [
  { key: 'landscape', params: { aspect_ratio: '16:9', tier: '2K', count: 1 } },
  { key: 'product', params: { aspect_ratio: '1:1', tier: '2K', count: 1 } },
  { key: 'architecture', params: { aspect_ratio: '9:16', tier: '2K', count: 1 } },
  { key: 'poster', params: { aspect_ratio: '1:1', tier: '2K', count: 1 } }
]
