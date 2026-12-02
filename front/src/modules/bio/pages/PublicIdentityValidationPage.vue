<script setup lang="ts">
import {computed, onMounted, onUnmounted, reactive, ref, watch} from 'vue'
import {useI18n} from 'vue-i18n'
import {useRouter} from 'vue-router'
import FacialCapture from '../components/FacialCapture.vue'
import BioStatusChip from '../components/BioStatusChip.vue'
import {bioProvider, type BioInput, type BioTenant, type PublicValidation} from '../providers/BioProvider'

const props = defineProps<{tenantId?: string; transactionId?: string; invitationToken?: string}>()
const {t} = useI18n()
const router = useRouter()
const firstStep = props.tenantId || props.transactionId ? 2 : 1
const tenants = ref<BioTenant[]>([])
const tenant = ref('')
const tenantName = ref('')
const tenantUnavailable = ref(false)
const invitationReady = ref(false)
const tenantPage = ref(1)
const loadingTenants = ref(false)
const step = ref(firstStep)
const photo = ref('')
const accepted = ref(false)
const busy = ref(false)
const error = ref('')
const result = ref<PublicValidation>()
const copied = ref(false)
const linkFeedback = ref<'copied' | 'failed'>()
const tenantLink = computed(() => {
  if (!tenant.value) return ''
  const {href} = router.resolve({name: 'PublicTenantIdentityValidation', params: {tenantId: tenant.value}})
  return new URL(href, window.location.origin).href
})
watch(tenant, () => { linkFeedback.value = undefined })
const emptyInput: BioInput = {documentNumber: '', idTramite: '', gender: '', birthDate: '', name: '', lastName: ''}
const input = reactive({...emptyInput})
let timer: ReturnType<typeof setTimeout> | undefined
let polling: AbortController | undefined
let disposed = false

async function loadTenant(id: string) {
  loadingTenants.value = true
  error.value = ''
  try {
    const organization = await bioProvider.tenant(id)
    tenant.value = organization._id
    tenantName.value = organization.name
  } catch (failure) {
    const status = failure instanceof Error ? failure.message : ''
    tenantUnavailable.value = status === '400' || status === '404'
    error.value = t(tenantUnavailable.value ? 'bio.tenantUnavailable' : status === '429' ? 'bio.rateLimit' : 'bio.networkError')
  } finally {
    loadingTenants.value = false
  }
}

async function loadInvitation(id: string) {
  loadingTenants.value = true
  error.value = ''
  try {
    const invitation = await bioProvider.publicInvitation(id, props.invitationToken ?? '')
    tenantName.value = invitation.tenantName
    invitationReady.value = invitation.status === 'WAITING_SUBMISSION'
    if (!invitationReady.value) {
      result.value = invitation
      schedulePolling()
    }
  } catch (failure) {
    const status = failure instanceof Error ? failure.message : ''
    tenantUnavailable.value = ['400', '403', '404'].includes(status)
    error.value = t(tenantUnavailable.value ? 'bio.invitation.unavailable' : status === '429' ? 'bio.rateLimit' : 'bio.networkError')
  } finally {
    loadingTenants.value = false
  }
}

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
  if (!(props.transactionId ? invitationReady.value : tenant.value) || !accepted.value || !photo.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    result.value = props.transactionId
      ? await bioProvider.submitInvitation(props.transactionId, props.invitationToken ?? '', input, photo.value)
      : await bioProvider.submit(tenant.value, input, photo.value)
    Object.assign(input, emptyInput)
    photo.value = ''
    schedulePolling()
  } catch (failure) {
    const status = failure instanceof Error ? failure.message : ''
    if (props.transactionId && ['403', '404'].includes(status)) {
      invitationReady.value = false
      tenantUnavailable.value = true
      Object.assign(input, emptyInput)
      photo.value = ''
      error.value = t('bio.invitation.unavailable')
    } else {
      error.value = t(status === '429' ? 'bio.rateLimit' : status === '403' ? 'bio.tenantUnavailable' : 'bio.submitError')
    }
  } finally {
    busy.value = false
  }
}

async function copyTenantLink() {
  const link = tenantLink.value
  try {
    await navigator.clipboard.writeText(link)
    if (link === tenantLink.value) linkFeedback.value = 'copied'
  } catch {
    if (link === tenantLink.value) linkFeedback.value = 'failed'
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
  step.value = firstStep
  error.value = ''
}

onMounted(() => props.transactionId ? loadInvitation(props.transactionId) : props.tenantId ? loadTenant(props.tenantId) : loadTenants())
onUnmounted(() => { disposed = true; clearTimeout(timer); polling?.abort() })
</script>

<template>
  <v-container class="py-8 py-md-12" style="max-width: 690px">
    <div class="mb-6">
      <h1 class="text-h4 font-weight-bold">{{ t('bio.publicTitle') }}</h1>
      <p v-if="tenantName" class="text-subtitle-1 mt-2">{{ t('bio.organizationName', {name: tenantName}) }}</p>
    </div>
    <v-card rounded="lg" class="pa-5 pa-md-8">
      <v-alert v-if="error" type="warning" variant="tonal" class="mb-5" aria-live="polite">{{ error }}</v-alert>
      <template v-if="result">
        <h2 class="mb-3"><BioStatusChip :status="result.status" /></h2>
        <p class="mb-4" role="status">{{ t(result.status === 'COMPLETED' ? (result.valid ? 'bio.verified' : 'bio.notVerified')
          : ['PENDING', 'PROCESSING'].includes(result.status) ? 'bio.pending' : transactionId ? 'bio.invitation.ended' : 'bio.ended') }}</p>
        <p class="text-body-2">{{ t('bio.transaction') }}</p>
        <p class="font-weight-medium mb-3 text-break">{{ result.transactionId }}</p>
        <p class="mb-4">{{ t('bio.shareId') }}</p>
        <v-btn prepend-icon="mdi-content-copy" color="primary" variant="outlined" @click="copyTransaction">{{ t(copied ? 'bio.copied' : 'bio.copy') }}</v-btn>
        <v-btn v-if="!transactionId && (['EXPIRED', 'FAILED'].includes(result.status) || (result.status === 'COMPLETED' && !result.valid))"
               color="retry" variant="text" class="ml-2" @click="reset">{{ t('bio.restart') }}</v-btn>
      </template>
      <template v-else-if="transactionId && !invitationReady">
        <v-progress-linear v-if="loadingTenants" indeterminate color="primary" :aria-label="t('bio.loadingTenant')" />
        <v-btn v-else-if="!tenantUnavailable && error" color="retry" variant="text" @click="loadInvitation(transactionId)">{{ t('bio.retry') }}</v-btn>
      </template>
      <template v-else-if="tenantId && !tenant">
        <v-progress-linear v-if="loadingTenants" indeterminate color="primary" :aria-label="t('bio.loadingTenant')" />
        <v-btn v-else-if="!tenantUnavailable" color="retry" variant="text" @click="loadTenant(tenantId)">{{ t('bio.retry') }}</v-btn>
      </template>
      <v-form v-else @submit.prevent="step === 3 ? submit() : advance()">
        <v-progress-linear :model-value="(step - firstStep + 1) * 100 / (4 - firstStep)" color="primary" rounded class="mb-5" />
        <template v-if="step === 1">
          <h2 class="text-h6 mb-4">{{ t('bio.chooseTenant') }}</h2>
          <v-select v-model="tenant" :items="tenants" item-title="name" item-value="_id" :label="t('bio.tenant')"
                    :loading="loadingTenants" :no-data-text="t('bio.noTenants')" />
          <div class="d-flex flex-wrap ga-2">
            <v-btn v-if="tenantPage > 1" variant="text" :disabled="loadingTenants" @click="loadTenants(tenantPage - 1)">{{ t('bio.previousTenants') }}</v-btn>
            <v-btn v-if="tenants.length === 100" variant="text" :disabled="loadingTenants" @click="loadTenants(tenantPage + 1)">{{ t('bio.moreTenants') }}</v-btn>
            <v-btn v-if="error" color="retry" variant="text" @click="loadTenants()">{{ t('bio.retry') }}</v-btn>
          </div>
          <v-text-field v-if="tenantLink" class="mt-3" :model-value="tenantLink" :label="t('bio.tenantLink')" readonly
                        :error-messages="linkFeedback === 'failed' ? t('bio.tenantLinkCopyError') : undefined"
                        :messages="linkFeedback === 'copied' ? t('bio.tenantLinkCopied') : undefined">
            <template #append-inner>
              <v-btn icon="mdi-content-copy" variant="text" size="small" :aria-label="t('bio.copyTenantLink')"
                     :title="t('bio.copyTenantLink')" @click="copyTenantLink" />
            </template>
          </v-text-field>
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
          <v-btn v-if="step > firstStep" variant="text" :disabled="busy" @click="step--">{{ t('bio.back') }}</v-btn>
          <v-btn type="submit" color="primary" :loading="busy"
                 :disabled="(step === 1 && !tenant) || (step === 3 && (!photo || !accepted))">
            {{ t(step === 3 ? 'bio.submit' : 'bio.continue') }}
          </v-btn>
        </div>
      </v-form>
    </v-card>
  </v-container>
</template>
