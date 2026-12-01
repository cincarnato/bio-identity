<script setup lang="ts">
import {nextTick, onUnmounted, ref} from 'vue'
import {useI18n} from 'vue-i18n'

const photo = defineModel<string>({required: true})
const {t} = useI18n()
const video = ref<HTMLVideoElement>()
const error = ref('')
const opening = ref(false)
let stream: MediaStream | undefined
let disposed = false

function stop() {
  stream?.getTracks().forEach(track => track.stop())
  stream = undefined
}

async function open() {
  if (opening.value) return
  photo.value = ''
  error.value = ''
  opening.value = true
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera unavailable')
    const captured = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'user'}, audio: false})
    if (disposed) {
      captured.getTracks().forEach(track => track.stop())
      return
    }
    stop()
    stream = captured
    await nextTick()
    if (video.value) video.value.srcObject = captured
  } catch {
    error.value = t('bio.cameraError')
  } finally {
    opening.value = false
  }
}

function capture() {
  const frame = video.value
  if (!frame?.videoWidth) return
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 1280 / Math.max(frame.videoWidth, frame.videoHeight))
  canvas.width = Math.round(frame.videoWidth * scale)
  canvas.height = Math.round(frame.videoHeight * scale)
  const context = canvas.getContext('2d')
  if (!context) return
  context.drawImage(frame, 0, 0, canvas.width, canvas.height)
  photo.value = canvas.toDataURL('image/jpeg', 0.85).split(',')[1] ?? ''
  stop()
}
onUnmounted(() => {disposed = true; stop()})
</script>

<template>
  <p class="mb-3">{{ t('bio.captureHelp') }}</p>
  <v-alert v-if="error" type="warning" variant="tonal" class="mb-3">{{ error }}</v-alert>
  <v-img v-if="photo" :src="'data:image/jpeg;base64,' + photo" :alt="t('bio.preview')" max-height="320" class="mb-3" />
  <video v-show="!photo" ref="video" autoplay muted playsinline class="w-100 rounded mb-3" style="max-height: 320px" />
  <div class="d-flex flex-wrap ga-2">
    <v-btn variant="outlined" prepend-icon="mdi-camera" :loading="opening" @click="open">
      {{ t(photo ? 'bio.retake' : 'bio.openCamera') }}
    </v-btn>
    <v-btn v-if="!photo" variant="tonal" :disabled="opening" @click="capture">{{ t('bio.takePhoto') }}</v-btn>
  </div>
</template>
