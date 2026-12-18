/**
 * 复刻「无限画布 · 生图工作台」所需的本地视图类型与持久化键。
 */
export interface StudioCategory {
  id: string
  name: string
}

export interface StudioCategoryStore {
  categories: StudioCategory[]
  assignments: Record<string, string[]>
}

export const STUDIO_CATEGORY_STORAGE_KEY = 'infinite-canvas:image_generation_categories'
export const STUDIO_WORKBENCH_LAYOUT_KEY = 'infinite-canvas:image-workbench-layout'
export const STUDIO_RESULT_VIEW_MODE_KEY = 'infinite-canvas:image-result-view-mode'

export function createCategoryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `cat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function readCategoryStore(): StudioCategoryStore {
  try {
    const raw = localStorage.getItem(STUDIO_CATEGORY_STORAGE_KEY)
    if (!raw) return { categories: [], assignments: {} }
    const parsed = JSON.parse(raw) as Partial<StudioCategoryStore>
    const categories = Array.isArray(parsed.categories)
      ? parsed.categories.filter(
          (item): item is StudioCategory =>
            Boolean(item) && typeof item.id === 'string' && typeof item.name === 'string'
        )
      : []
    const assignments: Record<string, string[]> = {}
    if (parsed.assignments && typeof parsed.assignments === 'object') {
      for (const [key, value] of Object.entries(parsed.assignments)) {
        if (Array.isArray(value)) {
          assignments[key] = value.filter((id): id is string => typeof id === 'string')
        }
      }
    }
    return { categories, assignments }
  } catch {
    return { categories: [], assignments: {} }
  }
}

export function writeCategoryStore(store: StudioCategoryStore): void {
  try {
    localStorage.setItem(STUDIO_CATEGORY_STORAGE_KEY, JSON.stringify(store))
  } catch {
    // localStorage 不可用时静默降级为仅内存状态
  }
}
