<script setup lang="ts">
import {ref} from 'vue'
import {useI18n} from 'vue-i18n'
import {bioProvider, type BioWebhookKeyStatus} from '../providers/BioProvider'

const props = defineProps<{tenantId: string}>()
const {t} = useI18n()
const open = ref(false)
const busy = ref(false)
const status = ref<BioWebhookKeyStatus>()
const secret = ref('')
const error = ref('')
const copied = ref(false)

async function loadStatus() {
  busy.value = true
  error.value = ''
  status.value = undefined
  try {
    status.value = await bioProvider.webhookKeyStatus(props.tenantId)
  } catch {
    error.value = 'bio.webhookKey.statusError'
  } finally {
    busy.value = false
  }
}

function changeOpen(value: boolean) {
  open.value = value
  if (value) {
    void loadStatus()
  } else {
    secret.value = ''
    copied.value = false
  }
}

async function generate() {
  if (!status.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const result = await bioProvider.generateWebhookKey(props.tenantId, status.value.version)
    status.value = {configured: result.configured, version: result.version}
    secret.value = result.secret
  } catch {
    status.value = undefined
    error.value = 'bio.webhookKey.generateError'
  } finally {
    busy.value = false
  }
}

async function copy() {
  try {
    await navigator.clipboard.writeText(secret.value)
    copied.value = true
    error.value = ''
  } catch {
    error.value = 'bio.webhookKey.copyError'
  }
}
</script>

<template>
  <v-dialog :model-value="open" :aria-label="t('bio.webhookKey.title')" persistent max-width="560"
            @update:model-value="changeOpen">
    <template #activator="{props: activator}">
      <v-btn v-bind="activator" icon="mdi-key" :aria-label="t('bio.webhookKey.title')"
             :title="t('bio.webhookKey.title')" />
    </template>
    <v-card :title="t('bio.webhookKey.title')" :loading="busy">
      <v-card-text>
        <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ t(error) }}</v-alert>
        <template v-if="secret">
          <p class="mb-3">{{ t('bio.webhookKey.oneTime') }}</p>
          <v-text-field :model-value="secret" :label="t('bio.webhookKey.title')" readonly hide-details
                        autocomplete="off" spellcheck="false" />
        </template>
        <p v-else-if="status">
          {{ t(status.configured ? 'bio.webhookKey.rotateHelp' : 'bio.webhookKey.generateHelp') }}
        </p>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn :disabled="busy" @click="changeOpen(false)">{{ t('bio.webhookKey.close') }}</v-btn>
        <v-btn v-if="secret" color="primary" @click="copy">
          {{ t(copied ? 'bio.webhookKey.copied' : 'bio.webhookKey.copy') }}
        </v-btn>
        <v-btn v-else-if="status" color="primary" :loading="busy" @click="generate">
          {{ t(status.configured ? 'bio.webhookKey.rotate' : 'bio.webhookKey.generate') }}
        </v-btn>
        <v-btn v-else-if="!busy" color="primary" @click="loadStatus">{{ t('bio.webhookKey.retry') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
