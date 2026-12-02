<script setup lang="ts">
import {ref, watch} from 'vue'
import {useI18n} from 'vue-i18n'
import {useAuthStore} from '@drax/identity-vue'
import MediaFieldView from '@drax/media-vue/src/components/MediaFieldView.vue'

const props = defineProps<{file: Record<string, unknown>; path: string}>()
const auth = useAuthStore()
const {t} = useI18n()
const previewUrl = ref('')
const loading = ref(false)
const failed = ref(false)

watch([() => props.path, () => auth.accessToken], async ([path, token], _, onCleanup) => {
  const controller = new AbortController()
  let url = ''
  onCleanup(() => {
    controller.abort()
    if (url) URL.revokeObjectURL(url)
  })
  previewUrl.value = ''
  failed.value = !token
  loading.value = !!token
  if (!token) return

  try {
    const response = await fetch(path, {
      headers: {Authorization: 'Bearer ' + token},
      signal: controller.signal,
      cache: 'no-store',
      redirect: 'error',
    })
    if (!response.ok || response.headers.get('content-type') !== 'image/jpeg') throw new Error()
    const photo = await response.blob()
    if (!controller.signal.aborted) previewUrl.value = url = URL.createObjectURL(photo)
  } catch {
    if (!controller.signal.aborted) failed.value = true
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}, {immediate: true})
</script>

<template>
  <v-progress-linear v-if="loading" indeterminate />
  <v-alert v-if="failed" class="mb-3" type="info" :text="t('bio.filePreviewUnavailable')" />
  <media-field-view :model-value="{...file, url: previewUrl}" />
</template>
