import { computed, ref } from 'vue'
import { fetchActiveApiKeys } from '@/api/imageStudio'
import { hasUsableImageStudioKey } from '@/utils/imageStudio/keys'
import { useAuthStore } from '@/stores/auth'

const loaded = ref(false)
const loading = ref(false)
const hasUsableKey = ref(false)
let pendingLoad: Promise<boolean> | null = null

async function loadImageStudioAccess(force = false): Promise<boolean> {
  const authStore = useAuthStore()
  if (!authStore.isAuthenticated) {
    loaded.value = true
    hasUsableKey.value = false
    return false
  }

  if (loaded.value && !force) {
    return hasUsableKey.value
  }

  if (pendingLoad && !force) {
    return pendingLoad
  }

  loading.value = true
  pendingLoad = (async () => {
    const keys = await fetchActiveApiKeys()
    const usable = hasUsableImageStudioKey(keys)
    hasUsableKey.value = usable
    loaded.value = true
    return usable
  })()
    .catch(() => {
      hasUsableKey.value = false
      loaded.value = false
      return false
    })
    .finally(() => {
      loading.value = false
      pendingLoad = null
    })

  return pendingLoad
}

export function useImageStudioAccess() {
  const canUseImageStudio = computed(() => hasUsableKey.value)

  return {
    canUseImageStudio,
    imageStudioAccessLoaded: computed(() => loaded.value),
    refreshImageStudioAccess: loadImageStudioAccess,
  }
}
