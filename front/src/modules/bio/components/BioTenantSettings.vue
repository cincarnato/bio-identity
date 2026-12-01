<script setup lang="ts">
import {onMounted, ref, watch} from 'vue'
import {useAuth, useAuthStore, useTenant} from '@drax/identity-vue'
import {useI18n} from 'vue-i18n'
import {bioProvider, type BioSettings, type BioTenant} from '../providers/BioProvider'

const {t} = useI18n()
const {hasPermission} = useAuth()
const store = useAuthStore()
const {fetchTenant} = useTenant()
const tenants = ref<BioTenant[]>([])
const tenant = ref('')
const settings = ref<BioSettings>()
const loading = ref(false)
const saving = ref(false)
const message = ref('')
const saved = ref(false)
let version = 0
const intervals = ['retryIntervalSeconds','retryTimeoutSeconds','webhookRetryIntervalSeconds','webhookRetryTimeoutSeconds'] as const

watch(tenant, async id => {
  const requestVersion = ++version
  settings.value = undefined
  message.value = ''
  saved.value = false
  if (!id) { loading.value = false; return }
  loading.value = true
  try {
    const config = await bioProvider.settings(id)
    if (requestVersion === version) settings.value = config
  } catch {
    if (requestVersion === version) message.value = t('bio.networkError')
  } finally {
    if (requestVersion === version) loading.value = false
  }
})

onMounted(async () => {
  const current = store.authUser?.tenant
  tenants.value = current ? [current] : await fetchTenant() ?? []
  tenant.value = current?._id ?? ''
})

async function save() {
  if (!settings.value || !tenant.value || saving.value) return
  const values = {...settings.value}
  for (const key of intervals) {
    values[key] = Number(values[key])
    if (!Number.isSafeInteger(values[key]) || values[key] <= 0) {
      message.value = t('bio.invalidIntervals')
      saved.value = false
      return
    }
  }
  saving.value = true
  message.value = ''
  saved.value = false
  try {
    settings.value = await bioProvider.saveSettings(tenant.value, {
      ...values, webhookUrl: values.webhookUrl?.trim() || null, webhookSecretRef: values.webhookSecretRef?.trim() || null,
    })
    saved.value = true
  } catch {
    message.value = t('bio.settingsError')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <v-card variant="outlined" class="pa-5 mb-5">
    <h2 class="text-h6 mb-4">{{ t('bio.settingsTitle') }}</h2>
    <v-select v-model="tenant" :items="tenants" item-title="name" item-value="_id" :label="t('bio.tenant')" :disabled="saving" :loading="loading" />
    <v-alert v-if="message" type="error" variant="tonal" class="mb-3">{{ message }}</v-alert>
    <v-alert v-if="saved" type="success" variant="tonal" class="mb-3">{{ t('bio.saved') }}</v-alert>
    <v-form v-if="settings" :disabled="!hasPermission('tenant:update') || saving" @submit.prevent="save">
      <v-row dense>
        <v-col cols="12" md="6"><v-switch v-model="settings.enabled" :label="t('bio.enabled')" color="primary" hide-details /></v-col>
        <v-col cols="12" md="6"><v-switch v-model="settings.publicValidationEnabled" :label="t('bio.publicEnabled')" color="primary" hide-details /></v-col>
        <v-col v-for="key in intervals" :key="key" cols="12" md="6">
          <v-text-field v-model.number="settings[key]" type="number" min="1" step="1" suffix="s" :label="t('bio.fields.' + key)" />
        </v-col>
        <v-col cols="12" md="6"><v-text-field v-model="settings.webhookUrl" type="url" :label="t('bio.webhookUrl')" /></v-col>
        <v-col cols="12" md="6"><v-text-field v-model="settings.webhookSecretRef" :label="t('bio.secretRef')" :hint="t('bio.secretHelp')" persistent-hint /></v-col>
      </v-row>
      <v-btn v-if="hasPermission('tenant:update')" type="submit" color="primary" :loading="saving">{{ t('bio.save') }}</v-btn>
    </v-form>
  </v-card>
</template>
