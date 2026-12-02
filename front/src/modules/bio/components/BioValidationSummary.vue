<script setup lang="ts">
import {computed, ref, watch} from 'vue'
import {useAuth, useAuthStore} from '@drax/identity-vue'
import {useI18n} from 'vue-i18n'
import {bioProvider} from '../providers/BioProvider'

const {t, n} = useI18n()
const {isAuthenticated, hasPermission} = useAuth()
const auth = useAuthStore()
const tenant = computed(() => auth.authUser?.tenant?._id)
const canView = computed(() => isAuthenticated() && hasPermission('identityvalidation:view') &&
  (!!tenant.value || hasPermission('identityvalidation:viewAllTenants')))
const metrics = ref<Awaited<ReturnType<typeof bioProvider.metrics>>>()
const failed = ref(false)
const retry = ref(0)

watch([canView, tenant, () => auth.accessToken, retry], async ([allowed], _, onCleanup) => {
  let active = true
  onCleanup(() => { active = false })
  metrics.value = undefined
  failed.value = false
  if (!allowed) return

  try {
    const response = await bioProvider.metrics()
    if (active) metrics.value = response
  } catch {
    if (active) failed.value = true
  }
}, {immediate: true})

const cards = computed(() => {
  const counts = metrics.value?.byStatus
  return [
    {key: 'total', icon: 'mdi-chart-box-outline', color: 'primary',
      value: counts && Object.values(counts).reduce((total, count) => total + count, 0)},
    {key: 'completed', icon: 'mdi-check-circle-outline', color: 'success',
      value: counts && (counts.COMPLETED ?? 0)},
    {key: 'inProgress', icon: 'mdi-progress-clock', color: 'info',
      value: counts && ((counts.WAITING_SUBMISSION ?? 0) + (counts.PENDING ?? 0) + (counts.PROCESSING ?? 0))},
    {key: 'unsuccessful', icon: 'mdi-alert-circle-outline', color: 'warning',
      value: counts && ((counts.FAILED ?? 0) + (counts.EXPIRED ?? 0))},
  ]
})
</script>

<template>
  <section v-if="canView" aria-labelledby="bio-summary-title">
    <div class="d-flex align-baseline flex-wrap ga-2 ga-sm-4 mb-4">
      <h2 id="bio-summary-title" class="text-h5 font-weight-bold">{{ t('bio.summary.title') }}</h2>
      <span class="text-body-2 text-medium-emphasis">{{ t('bio.summary.period') }}</span>
    </div>
    <v-alert v-if="failed" color="warning" variant="tonal" density="comfortable" role="status">
      <div class="d-flex align-center justify-space-between flex-wrap ga-2">
        <span>{{ t('bio.summary.unavailable') }}</span>
        <v-btn variant="text" size="small" @click="retry++">{{ t('bio.summary.retry') }}</v-btn>
      </div>
    </v-alert>
    <v-row v-else :aria-busy="!metrics" aria-live="polite">
      <v-col v-for="{key, icon, color, value} in cards" :key="key" cols="6" lg="3">
        <v-card class="d-flex align-start align-sm-center flex-column flex-sm-row ga-2 ga-sm-3 h-100 pa-3 pa-sm-4">
          <v-avatar :color="color" variant="tonal" size="36" aria-hidden="true">
            <v-icon :icon="icon" size="20" />
          </v-avatar>
          <div>
            <p class="text-body-2 text-medium-emphasis">{{ t('bio.summary.' + key) }}</p>
            <p class="text-h5 font-weight-bold">{{ value === undefined ? '—' : n(value) }}</p>
          </div>
        </v-card>
      </v-col>
    </v-row>
  </section>
</template>
