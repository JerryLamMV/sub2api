<template>
  <section class="card space-y-4 p-6">
    <h2 class="text-lg font-semibold">{{ t('admin.promptAudit.security.title') }}</h2>
    <template v-if="policy">
      <label class="block">
        <span class="input-label">{{ t('admin.promptAudit.security.keys') }}</span>
        <textarea v-model="keys" class="input mt-2 w-full font-mono" rows="3" placeholder="customer_token" />
      </label>
      <p class="text-sm text-gray-500 dark:text-dark-300">{{ t('admin.promptAudit.security.hint') }}</p>
      <div class="flex items-center justify-between gap-4">
        {{ t('admin.promptAudit.security.store') }}
        <Toggle v-model="policy.store_full_prompt" :aria-label="t('admin.promptAudit.security.store')" />
      </div>
      <div class="flex items-center justify-between gap-4">
        {{ t('admin.promptAudit.security.show') }}
        <Toggle v-model="policy.show_full_prompt_to_super_admin" :aria-label="t('admin.promptAudit.security.show')" />
      </div>
      <p class="text-sm text-amber-700 dark:text-amber-300">{{ t('admin.promptAudit.security.warning') }}</p>
      <button type="button" class="btn btn-primary" :disabled="busy" @click="save">{{ t('admin.promptAudit.security.save') }}</button>
    </template>
    <button v-else-if="!busy" type="button" class="btn btn-secondary" @click="load">{{ t('admin.promptAudit.actions.retry') }}</button>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Toggle from '@/components/common/Toggle.vue'
import { settingsAPI, type SecurityRedaction } from '@/api/admin/settings'
import { useAppStore } from '@/stores/app'
import { isStepUpBlocked, isStepUpCancelled, type StepUpController } from '@/composables/useStepUp'

const props = defineProps<{ stepUp: StepUpController }>()
const app = useAppStore()
const { t } = useI18n()
const policy = ref<SecurityRedaction>()
const keys = ref('')
const busy = ref(true)

async function load() {
  busy.value = true
  try {
    policy.value = await settingsAPI.getSecurityRedaction()
    keys.value = policy.value.extra_keys.join('\n')
  } catch {
    app.showError(t('admin.promptAudit.security.failed'))
  } finally {
    busy.value = false
  }
}

async function save() {
  if (!policy.value || busy.value) return
  const payload = { ...policy.value, extra_keys: keys.value.split(/[,\s]+/).filter(Boolean) }
  busy.value = true
  try {
    policy.value = await props.stepUp.run(() => settingsAPI.saveSecurityRedaction(payload))
    keys.value = policy.value.extra_keys.join('\n')
    app.showSuccess(t('admin.promptAudit.messages.saved'))
  } catch (error) {
    if (!isStepUpCancelled(error)) app.showError(t(isStepUpBlocked(error) ? 'stepUp.notEnabled' : 'admin.promptAudit.security.invalid'))
  } finally {
    busy.value = false
  }
}
onMounted(load)
</script>
