<script setup lang="ts">
import {useI18n} from 'vue-i18n'

const props = defineProps<{status: string}>()
const {t} = useI18n()

const statusColors: Record<string, string> = {
  WAITING_SUBMISSION: 'pending',
  PENDING: 'pending',
  WAITING_RESULT: 'pending',
  PROCESSING: 'info',
  COMPLETED: 'success',
  DELIVERED: 'success',
  SUCCESS: 'success',
  RETRYABLE_ERROR: 'retry',
  FAILED: 'error',
  PERMANENT_ERROR: 'error',
  EXPIRED: 'warning',
}
</script>

<template>
  <v-chip size="small" variant="flat" :color="statusColors[props.status] ?? 'surface-variant'">
    {{ t('bio.status.' + props.status) }}
  </v-chip>
</template>
