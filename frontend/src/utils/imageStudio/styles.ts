export interface ImageStylePreset {
  id: string
  prompt: string
}

// 风格预设与 codex2api 保持一致：选中后作为风格词附加在提示词正文之后，
// 存储与展示仍分开，便于复用与修改。
export const IMAGE_STYLE_PRESETS: readonly ImageStylePreset[] = [
  {
    id: 'cinematic',
    prompt:
      'Cinematic realistic photography, natural light, subtle film grain, rich but controlled color grading, soft shadows, professional composition, high detail.'
  },
  {
    id: 'commerce',
    prompt:
      'Clean commercial product photography, premium studio lighting, crisp edges, realistic materials, neutral background, catalog-ready composition, high detail.'
  },
  {
    id: 'sticker',
    prompt:
      'Cute sticker illustration, bold clean outline, simple readable shapes, vibrant colors, playful expression, isolated subject, transparent-background friendly.'
  },
  {
    id: 'toy',
    prompt:
      'Premium 3D designer toy style, soft rounded forms, glossy vinyl material, studio render lighting, collectible figure presentation, charming details.'
  },
  {
    id: 'icon',
    prompt:
      'Modern flat vector icon style, geometric shapes, simple silhouette, balanced negative space, clean edges, limited color palette, app-icon ready.'
  },
  {
    id: 'poster',
    prompt:
      'Vintage editorial poster style, bold typography space, textured print grain, strong focal composition, retro color palette, dramatic visual hierarchy.'
  },
  {
    id: 'anime',
    prompt:
      'Polished anime illustration style, expressive character design, clean line art, soft cel shading, luminous color accents, detailed atmosphere.'
  },
  {
    id: 'wallpaper',
    prompt:
      'Minimal premium wallpaper style, spacious composition, refined lighting, elegant color contrast, calm background depth, suitable for desktop or mobile wallpaper.'
  }
]

export const findImageStylePresetId = (style: string): string | null => {
  const normalized = style.trim()
  if (!normalized) return null
  return IMAGE_STYLE_PRESETS.find((preset) => preset.prompt === normalized)?.id ?? null
}
