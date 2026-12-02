<script setup lang="ts">
import {computed, onMounted, reactive, ref} from 'vue'
import {useAuth, useAuthStore, useTenant} from '@drax/identity-vue'
import {useI18n} from 'vue-i18n'
import BioInvitationLink from '../components/BioInvitationLink.vue'
import BioStatusChip from '../components/BioStatusChip.vue'
import {bioProvider, type BioAttempt, type BioInvitation, type BioRecord, type BioTenant} from '../providers/BioProvider'

const {t} = useI18n()
const {hasPermission} = useAuth()
const auth = useAuthStore()
const tenants = ref<BioTenant[]>([])
const mayViewAll = computed(() => !auth.authUser?.tenant && hasPermission('identityvalidation:viewAllTenants'))
const mayViewSensitive = computed(() => hasPermission('identityvalidation:viewSensitive'))
const mayViewAttempts = computed(() => hasPermission('validationattempt:view'))
const mayCreateInvitation = computed(() => !!auth.authUser?.tenant && hasPermission('identityvalidation:submit'))
const data = ref<BioRecord[]>([])
const detail = ref<BioRecord>()
const detailOpen = ref(false)
const detailInvitation = ref<BioInvitation>()
const invitation = ref<BioInvitation>()
const invitationOpen = ref(false)
const creatingInvitation = ref(false)
const invitationError = ref('')
const attempts = ref<BioAttempt[]>([])
const totalAttempts = ref(0)
const attemptPage = ref(1)
const total = ref(0)
const page = ref(1)
const limit = ref(25)
const busy = ref(false)
const detailBusy = ref(false)
const error = ref('')
const detailError = ref('')
const emptyFilters = {transactionId: '', tenant: '', documentNumber: '', source: '', status: '', valid: '', webhookStatus: '', from: '', to: ''}
const filters = reactive({...emptyFilters})
const statuses = ['WAITING_SUBMISSION','PENDING','PROCESSING','COMPLETED','FAILED','EXPIRED']
const webhookStatuses = ['NOT_REQUIRED','WAITING_RESULT','PENDING','DELIVERED','FAILED']
const dates = ['createdAt','lastAttemptAt','nextAttemptAt','expiresAt','completedAt','webhookNextAttemptAt','webhookExpiresAt','webhookNotifiedAt'] as const
const {fetchTenant} = useTenant()
let searchVersion = 0
let detailVersion = 0
const headers = computed(() => [
  'transactionId', ...(mayViewAll.value ? ['tenantName'] : []), 'documentNumber',
  ...(mayViewSensitive.value ? ['person'] : []), 'source', 'status', 'valid', 'score', 'attemptCount',
  'createdAt', 'nextAttemptAt', 'expiresAt', 'webhookStatus', 'actions',
].map(key => ({key, title: t('bio.fields.' + key), sortable: false})))
const attemptHeaders = computed(() => [
  'attemptNumber','status','startedAt','durationMs','stage','httpStatus','errorCode','errorMessage',
].map(key => ({key, title: t('bio.fields.' + key), sortable: false})))

function date(value?: string) {
  return value ? new Date(value).toLocaleString() : '—'
}

async function load() {
  const version = ++searchVersion
  busy.value = true
  error.value = ''
  const query = Object.fromEntries(Object.entries(filters).filter(([, value]) => value))
  try {
    const response = await bioProvider.search({page: page.value, limit: limit.value, ...query})
    if (version === searchVersion) {
      data.value = response.items
      total.value = response.total
    }
  } catch {
    if (version === searchVersion) error.value = t('bio.networkError')
  } finally {
    if (version === searchVersion) busy.value = false
  }
}

async function loadAttempts(id: string, version = detailVersion) {
  try {
    const response = await bioProvider.attempts(id, attemptPage.value)
    if (version === detailVersion) {
      attempts.value = response.items
      totalAttempts.value = response.total
    }
  } catch {
    if (version === detailVersion) detailError.value = t('bio.networkError')
  }
}

async function createInvitation() {
  if (creatingInvitation.value) return
  invitationOpen.value = true
  creatingInvitation.value = true
  invitation.value = undefined
  invitationError.value = ''
  try {
    invitation.value = await bioProvider.createInvitation()
    void load()
  } catch {
    invitationError.value = t('bio.invitation.createError')
  } finally {
    creatingInvitation.value = false
  }
}

function checkInvitationStatus(transactionId: string) {
  Object.assign(filters, emptyFilters, {transactionId})
  page.value = 1
  invitationOpen.value = false
  void load()
}

async function open(id: string) {
  const version = ++detailVersion
  detailOpen.value = true
  detailBusy.value = true
  detail.value = undefined
  detailInvitation.value = undefined
  detailError.value = ''
  attempts.value = []
  totalAttempts.value = 0
  attemptPage.value = 1
  try {
    const item = await bioProvider.detail(id)
    if (version !== detailVersion) return
    detail.value = item
    if (item.status === 'WAITING_SUBMISSION' && mayCreateInvitation.value) {
      const link = await bioProvider.invitation(item.transactionId)
      if (version !== detailVersion) return
      detailInvitation.value = link
      if (link.status !== item.status) {
        const updated = await bioProvider.detail(id)
        if (version !== detailVersion) return
        detail.value = updated
      }
    }
    if (mayViewAttempts.value) await loadAttempts(id, version)
  } catch {
    if (version === detailVersion) detailError.value = t('bio.networkError')
  } finally {
    if (version === detailVersion) detailBusy.value = false
  }
}

onMounted(async () => {
  if (mayViewAll.value) tenants.value = await fetchTenant() ?? []
})
</script>

<template>
  <v-container fluid class="py-6">
    <div class="d-flex align-center justify-space-between flex-wrap ga-3 mb-5">
      <h1 class="text-h4">{{ t('bio.backofficeTitle') }}</h1>
      <v-btn v-if="mayCreateInvitation" color="primary" prepend-icon="mdi-link-plus" @click="createInvitation">
        {{ t('bio.invitation.create') }}
      </v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-4">{{ error }}</v-alert>
    <v-card class="pa-4 mb-4" variant="outlined">
      <v-form @submit.prevent="page = 1; load()">
        <v-row dense>
          <v-col cols="12" md="4"><v-text-field v-model="filters.transactionId" :label="t('bio.transaction')" clearable /></v-col>
          <v-col v-if="mayViewAll" cols="12" md="4"><v-select v-model="filters.tenant" :items="tenants" item-title="name" item-value="_id" :label="t('bio.tenant')" clearable /></v-col>
          <v-col v-if="mayViewSensitive" cols="12" md="4"><v-text-field v-model="filters.documentNumber" :label="t('bio.document')" inputmode="numeric" clearable /></v-col>
          <v-col cols="6" md="3"><v-select v-model="filters.source" :items="['API','WEB']" :label="t('bio.fields.source')" clearable /></v-col>
          <v-col cols="6" md="3"><v-select v-model="filters.status" :items="statuses.map(value => ({value, title: t('bio.status.' + value)}))" :label="t('bio.fields.status')" clearable /></v-col>
          <v-col cols="6" md="3"><v-select v-model="filters.valid" :items="[{value:'true',title:t('bio.yes')},{value:'false',title:t('bio.no')}]" :label="t('bio.fields.valid')" clearable /></v-col>
          <v-col cols="6" md="3"><v-select v-model="filters.webhookStatus" :items="webhookStatuses.map(value => ({value, title: t('bio.status.' + value)}))" :label="t('bio.fields.webhookStatus')" clearable /></v-col>
          <v-col cols="6" md="3"><v-text-field v-model="filters.from" type="date" :label="t('bio.from')" /></v-col>
          <v-col cols="6" md="3"><v-text-field v-model="filters.to" type="date" :label="t('bio.to')" /></v-col>
          <v-col cols="12" md="3"><v-btn type="submit" color="primary" :loading="busy">{{ t('bio.search') }}</v-btn></v-col>
        </v-row>
      </v-form>
    </v-card>
    <v-data-table-server v-model:page="page" v-model:items-per-page="limit" :headers="headers" :items="data"
                         :items-length="total" :loading="busy" :items-per-page-options="[10,25,50,100]" @update:options="load">
      <template #item.tenantName="{item}">{{ item.tenant.name }}</template>
      <template #item.person="{item}">{{ [item.name, item.lastName].filter(Boolean).join(' ') || '—' }}</template>
      <template #item.status="{item}"><BioStatusChip :status="item.status" /></template>
      <template #item.valid="{item}">{{ item.result ? t(item.result.valid ? 'bio.yes' : 'bio.no') : '—' }}</template>
      <template #item.score="{item}">{{ item.result?.score ?? '—' }}</template>
      <template #item.createdAt="{item}">{{ date(item.createdAt) }}</template>
      <template #item.nextAttemptAt="{item}">{{ date(item.nextAttemptAt) }}</template>
      <template #item.expiresAt="{item}">{{ date(item.expiresAt) }}</template>
      <template #item.webhookStatus="{item}"><BioStatusChip :status="item.webhookStatus" /></template>
      <template #item.actions="{item}"><v-btn variant="text" size="small" @click="open(item._id)">{{ t('bio.detail') }}</v-btn></template>
    </v-data-table-server>
    <v-dialog v-model="detailOpen" max-width="1000" scrollable>
      <v-card :title="t('bio.detail')">
        <v-card-text>
          <v-progress-linear v-if="detailBusy" indeterminate />
          <v-alert v-if="detailError" type="error" variant="tonal">{{ detailError }}</v-alert>
          <template v-if="detail">
            <BioInvitationLink v-if="detailInvitation?.validationUrl" :url="detailInvitation.validationUrl"
                               :qr-code-data-url="detailInvitation.qrCodeDataUrl" />
            <v-row dense class="mb-4">
              <v-col cols="12" sm="6"><strong>{{ t('bio.transaction') }}</strong><div class="text-break">{{ detail.transactionId }}</div></v-col>
              <v-col cols="12" sm="6"><strong>{{ t('bio.tenant') }}</strong><div>{{ detail.tenant.name }}</div></v-col>
              <v-col cols="6" sm="3"><strong>{{ t('bio.fields.status') }}</strong><div class="mt-1"><BioStatusChip :status="detail.status" /></div></v-col>
              <v-col cols="6" sm="3"><strong>{{ t('bio.fields.webhookStatus') }}</strong><div class="mt-1"><BioStatusChip :status="detail.webhookStatus" /></div></v-col>
              <v-col cols="6" sm="3"><strong>{{ t('bio.fields.valid') }}</strong><div>{{ detail.result ? t(detail.result.valid ? 'bio.yes' : 'bio.no') : '—' }}</div></v-col>
              <v-col cols="6" sm="3"><strong>{{ t('bio.fields.score') }}</strong><div>{{ detail.result?.score ?? '—' }}</div></v-col>
              <v-col v-for="key in dates" :key="key" cols="6" sm="3"><strong>{{ t('bio.fields.' + key) }}</strong><div>{{ date(detail[key]) }}</div></v-col>
              <template v-if="detail.input">
                <v-col v-for="(value, key) in detail.input" :key="key" cols="6" sm="3"><strong>{{ t('bio.fields.' + key) }}</strong><div>{{ value }}</div></v-col>
              </template>
            </v-row>
            <template v-if="mayViewAttempts">
              <h2 class="text-h6 mb-2">{{ t('bio.attempts') }}</h2>
              <v-data-table :headers="attemptHeaders" :items="attempts" :items-per-page="25" hide-default-footer>
                <template #item.startedAt="{item}">{{ date(item.startedAt) }}</template>
                <template #item.status="{item}"><BioStatusChip :status="item.status" /></template>
              </v-data-table>
              <v-pagination v-if="totalAttempts > 25" v-model="attemptPage" :length="Math.ceil(totalAttempts / 25)" @update:model-value="loadAttempts(detail._id)" />
            </template>
          </template>
        </v-card-text>
        <v-card-actions><v-spacer /><v-btn @click="detailOpen = false">{{ t('bio.close') }}</v-btn></v-card-actions>
      </v-card>
    </v-dialog>
    <v-dialog v-model="invitationOpen" :persistent="creatingInvitation" max-width="600" scrollable>
      <v-card :title="t('bio.invitation.title')">
        <v-card-text>
          <v-progress-linear v-if="creatingInvitation" indeterminate />
          <v-alert v-if="invitationError" type="error" variant="tonal">{{ invitationError }}</v-alert>
          <template v-if="invitation">
            <p class="text-body-2 mb-2 text-break">{{ t('bio.transaction') }} {{ invitation.transactionId }}</p>
            <p class="text-body-2 mb-4">{{ t('bio.invitation.expires', {date: date(invitation.expiresAt)}) }}</p>
            <BioInvitationLink v-if="invitation.validationUrl" :url="invitation.validationUrl"
                               :qr-code-data-url="invitation.qrCodeDataUrl" />
          </template>
        </v-card-text>
        <v-card-actions>
          <v-btn v-if="invitation" color="primary" @click="checkInvitationStatus(invitation.transactionId)">
            {{ t('bio.invitation.checkStatus') }}
          </v-btn>
          <v-spacer />
          <v-btn :disabled="creatingInvitation" @click="invitationOpen = false">{{ t('bio.close') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-container>
</template>
