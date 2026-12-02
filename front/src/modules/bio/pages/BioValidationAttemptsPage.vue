<script setup lang="ts">
import {computed, ref, watch} from 'vue'
import {useAuth, useAuthStore} from '@drax/identity-vue'
import {useI18n} from 'vue-i18n'
import BioStatusChip from '../components/BioStatusChip.vue'
import {bioProvider} from '../providers/BioProvider'

const {t} = useI18n()
const {hasPermission} = useAuth()
const auth = useAuthStore()
const tenant = computed(() => auth.authUser?.tenant?._id)
const canBrowse = computed(() => !!tenant.value || hasPermission('identityvalidation:viewAllTenants'))
const page = ref(1)
const limit = ref(25)
const data = ref<Awaited<ReturnType<typeof bioProvider.listAttempts>>>()
const loading = ref(false)
const error = ref(false)
const headers = computed(() => [
  'transactionId', 'tenantName', 'attemptNumber', 'status', 'startedAt', 'durationMs', 'stage', 'httpStatus',
].map(key => ({key, title: t('bio.fields.' + key), sortable: false})))

watch(tenant, () => {
  page.value = 1
  data.value = undefined
})

watch([page, limit, tenant, canBrowse], async ([currentPage, currentLimit, , allowed], _, onCleanup) => {
  let active = true
  onCleanup(() => { active = false })
  error.value = false
  loading.value = allowed
  if (!allowed) return

  try {
    const response = await bioProvider.listAttempts(currentPage, currentLimit)
    if (active) data.value = response
  } catch {
    if (active) error.value = true
  } finally {
    if (active) loading.value = false
  }
}, {immediate: true})
</script>

<template>
  <v-container fluid class="py-6">
    <h1 class="text-h4 mb-5">{{ t('bio.attemptsTitle') }}</h1>
    <v-alert v-if="!canBrowse" type="info" variant="tonal">{{ t('bio.selectAttemptTenant') }}</v-alert>
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" class="mb-4">{{ t('bio.networkError') }}</v-alert>
      <v-data-table-server v-model:page="page" v-model:items-per-page="limit" :headers="headers"
                           :items="data?.items ?? []" :items-length="data?.total ?? 0" :loading="loading"
                           :items-per-page-options="[10, 25, 50, 100]">
        <template #item.transactionId="{item}">{{ item.identityValidation.transactionId }}</template>
        <template #item.tenantName="{item}">{{ item.tenant.name }}</template>
        <template #item.status="{item}">
          <BioStatusChip :status="item.status" />
        </template>
        <template #item.startedAt="{item}">{{ new Date(item.startedAt).toLocaleString() }}</template>
        <template #item.stage="{item}">{{ item.stage ? t('bio.stages.' + item.stage) : '—' }}</template>
      </v-data-table-server>
    </template>
  </v-container>
</template>
