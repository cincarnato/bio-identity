<script setup lang="ts">
import {ref, watch} from 'vue'
import {useI18n} from 'vue-i18n'

const props = defineProps<{url: string; qrCodeDataUrl?: string}>()
const {t} = useI18n()
const feedback = ref<'copied' | 'failed'>()
watch(() => props.url, () => { feedback.value = undefined })

async function copy() {
  try {
    await navigator.clipboard.writeText(props.url)
    feedback.value = 'copied'
  } catch {
    feedback.value = 'failed'
  }
}
</script>

<template>
  <v-text-field :model-value="url" :label="t('bio.invitation.link')" readonly
                :messages="feedback === 'copied' ? t('bio.tenantLinkCopied') : undefined"
                :error-messages="feedback === 'failed' ? t('bio.tenantLinkCopyError') : undefined">
    <template #append-inner>
      <v-btn icon="mdi-content-copy" size="small" variant="text" :aria-label="t('bio.invitation.copyLink')"
             :title="t('bio.invitation.copyLink')" @click="copy" />
    </template>
  </v-text-field>
  <div v-if="qrCodeDataUrl" class="d-flex flex-column align-center">
    <v-img :src="qrCodeDataUrl" width="180" height="180" :alt="t('bio.invitation.qr')" />
    <v-btn :href="qrCodeDataUrl" download="validacion-identidad.png" variant="text" prepend-icon="mdi-download">
      {{ t('bio.invitation.downloadQr') }}
    </v-btn>
  </div>
</template>
