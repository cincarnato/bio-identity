<script setup lang="ts">
import {onMounted, onUnmounted, reactive, ref} from 'vue'
import {useI18n} from 'vue-i18n'
import FacialCapture from '../components/FacialCapture.vue'
import BioStatusChip from '../components/BioStatusChip.vue'
import {bioProvider, type BioInput, type BioTenant, type PublicValidation} from '../providers/BioProvider'

const {t} = useI18n()
const tenants = ref<BioTenant[]>([])
const tenant = ref('')
const tenantPage = ref(1)
const loadingTenants = ref(false)
const step = ref(1)
const photo = ref('')
const accepted = ref(false)
const busy = ref(false)
const error = ref('')
const result = ref<PublicValidation>()
const copied = ref(false)
const emptyInput: BioInput = {documentNumber: '', idTramite: '', gender: '', birthDate: '', name: '', lastName: ''}
const input = reactive({...emptyInput})
let timer: ReturnType<typeof setTimeout> | undefined
let polling: AbortController | undefined
let disposed = false

async function loadTenants(page = tenantPage.value) {
  loadingTenants.value = true
  error.value = ''
  try {
    tenants.value = await bioProvider.tenants(page)
    if (page !== tenantPage.value) tenant.value = ''
    tenantPage.value = page
  }
  catch { error.value = t('bio.networkError') }
  finally { loadingTenants.value = false }
}

function schedulePolling() {
  const token = result.value?.consultationToken
  const id = result.value?.transactionId
  if (disposed || !token || !id || !['PENDING', 'PROCESSING'].includes(result.value?.status ?? '')) return
  timer = setTimeout(async () => {
    polling = new AbortController()
    try { result.value = {...await bioProvider.poll(id, token, polling.signal), consultationToken: token} }
    catch (failure) {
      if (failure instanceof Error && failure.message === '404' && result.value) {
        result.value.consultationToken = undefined
        error.value = t('bio.pollExpired')
      }
    }
    finally { schedulePolling() }
  }, 5000)
}

function advance() {
  error.value = ''
  if (step.value === 1 && !tenant.value) return
  if (step.value === 2 && (!/^\d{1,32}$/.test(input.documentNumber) || !/^\d{1,32}$/.test(input.idTramite)
      || !input.gender || !input.birthDate || !input.name.trim() || !input.lastName.trim())) {
    error.value = t('bio.invalidInput')
    return
  }
  step.value++
}

async function submit() {
  if (!accepted.value || !photo.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    result.value = await bioProvider.submit(tenant.value, input, photo.value)
    Object.assign(input, emptyInput)
    photo.value = ''
    schedulePolling()
  } catch (failure) {
    error.value = t(failure instanceof Error && failure.message === '429' ? 'bio.rateLimit' : 'bio.submitError')
  } finally {
    busy.value = false
  }
}

async function copyTransaction() {
  if (!result.value) return
  try {
    await navigator.clipboard.writeText(result.value.transactionId)
    copied.value = true
  } catch { error.value = t('bio.copyError') }
}

function reset() {
  clearTimeout(timer)
  polling?.abort()
  copied.value = false
  accepted.value = false
  result.value = undefined
  step.value = 1
  error.value = ''
}

onMounted(() => loadTenants())
onUnmounted(() => { disposed = true; clearTimeout(timer); polling?.abort() })
</script>

<template>
  <v-container class="py-8 py-md-12" style="max-width: 690px">
    <div class="d-flex align-start align-sm-center justify-space-between flex-wrap ga-2 mb-6">
      <h1 class="text-h4 font-weight-bold">{{ t('bio.publicTitle') }}</h1>
      <v-btn :to="{name: 'UserManual'}" variant="text" prepend-icon="mdi-book-open-page-variant-outline">
        {{ t('bio.manual.title') }}
      </v-btn>
    </div>
    <v-card rounded="lg" class="pa-5 pa-md-8">
      <v-alert v-if="error" type="warning" variant="tonal" class="mb-5" aria-live="polite">{{ error }}</v-alert>
      <template v-if="result">
        <h2 class="mb-3"><BioStatusChip :status="result.status" /></h2>
        <p class="mb-4" role="status">{{ t(result.status === 'COMPLETED' ? (result.valid ? 'bio.verified' : 'bio.notVerified')
          : ['PENDING', 'PROCESSING'].includes(result.status) ? 'bio.pending' : 'bio.ended') }}</p>
        <p class="text-body-2">{{ t('bio.transaction') }}</p>
        <p class="font-weight-medium mb-3 text-break">{{ result.transactionId }}</p>
        <p class="mb-4">{{ t('bio.shareId') }}</p>
        <v-btn prepend-icon="mdi-content-copy" color="primary" variant="outlined" @click="copyTransaction">{{ t(copied ? 'bio.copied' : 'bio.copy') }}</v-btn>
        <v-btn v-if="['EXPIRED', 'FAILED'].includes(result.status) || (result.status === 'COMPLETED' && !result.valid)"
               color="retry" variant="text" class="ml-2" @click="reset">{{ t('bio.restart') }}</v-btn>
      </template>
      <v-form v-else @submit.prevent="step === 3 ? submit() : advance()">
        <v-progress-linear :model-value="step * 100 / 3" color="primary" rounded class="mb-5" />
        <template v-if="step === 1">
          <h2 class="text-h6 mb-4">{{ t('bio.chooseTenant') }}</h2>
          <v-select v-model="tenant" :items="tenants" item-title="name" item-value="_id" :label="t('bio.tenant')"
                    :loading="loadingTenants" :no-data-text="t('bio.noTenants')" />
          <div class="d-flex flex-wrap ga-2">
            <v-btn v-if="tenantPage > 1" variant="text" :disabled="loadingTenants" @click="loadTenants(tenantPage - 1)">{{ t('bio.previousTenants') }}</v-btn>
            <v-btn v-if="tenants.length === 100" variant="text" :disabled="loadingTenants" @click="loadTenants(tenantPage + 1)">{{ t('bio.moreTenants') }}</v-btn>
            <v-btn v-if="error" color="retry" variant="text" @click="loadTenants()">{{ t('bio.retry') }}</v-btn>
          </div>
        </template>
        <template v-if="step === 2">
          <h2 class="text-h6 mb-4">{{ t('bio.personalDetails') }}</h2>
          <v-row dense>
            <v-col cols="12" sm="6"><v-text-field v-model="input.documentNumber" inputmode="numeric" maxlength="32" :label="t('bio.document')" required /></v-col>
            <v-col cols="12" sm="6"><v-text-field v-model="input.idTramite" inputmode="numeric" maxlength="32" :label="t('bio.procedure')" required /></v-col>
            <v-col cols="12" sm="6"><v-select v-model="input.gender" :items="['M','F']" :label="t('bio.gender')" /></v-col>
            <v-col cols="12" sm="6"><v-text-field v-model="input.birthDate" type="date" :label="t('bio.birthDate')" required /></v-col>
            <v-col cols="12" sm="6"><v-text-field v-model="input.name" maxlength="150" :label="t('bio.name')" required /></v-col>
            <v-col cols="12" sm="6"><v-text-field v-model="input.lastName" maxlength="150" :label="t('bio.lastName')" required /></v-col>
          </v-row>
        </template>
        <template v-if="step === 3">
          <h2 class="text-h6 mb-4">{{ t('bio.photoTitle') }}</h2>
          <FacialCapture v-model="photo" />
          <v-expansion-panels variant="accordion" class="mt-5 mb-2">
            <v-expansion-panel :title="t('bio.privacyTitle')" :text="t('bio.privacyBody')" />
          </v-expansion-panels>
          <v-checkbox v-model="accepted" :label="t('bio.consent')" density="compact" hide-details />
        </template>
        <div class="d-flex justify-end flex-wrap ga-2 mt-5">
          <v-btn v-if="step > 1" variant="text" :disabled="busy" @click="step--">{{ t('bio.back') }}</v-btn>
          <v-btn type="submit" color="primary" :loading="busy"
                 :disabled="(step === 1 && !tenant) || (step === 3 && (!photo || !accepted))">
            {{ t(step === 3 ? 'bio.submit' : 'bio.continue') }}
          </v-btn>
        </div>
      </v-form>
    </v-card>
  </v-container>
</template>
