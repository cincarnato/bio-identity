<script setup lang="ts">
import {computed} from 'vue'
import {Crud, useCrudStore} from '@drax/crud-vue'
import {formatDateTime} from '@drax/common-front'
import {FileEntityCrud} from '@drax/media-vue'
import MediaFieldView from '@drax/media-vue/src/components/MediaFieldView.vue'
import BioFilePreview from '../components/BioFilePreview.vue'

const entity = FileEntityCrud.instance
const store = useCrudStore(entity.name)
const dateFields = ['lastAccess', 'createdAt', 'updatedAt', 'expiresAt']
const photoPath = computed(() => {
  const url = store.form?.url
  if (typeof url !== 'string') return ''
  return url.match(/\/api\/file\/identity-validation-photos\/\d{4}\/\d{2}\/[a-f\d-]+\.jpg$/)?.[0] ?? ''
})

function formatFileSize(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let unit = 0
  while (bytes >= 1024 && unit < units.length - 1) {
    bytes /= 1024
    unit++
  }
  return `${bytes.toFixed(2)} ${units[unit]}`
}
</script>

<template>
  <crud :entity="entity">
    <template #item.tags="{value}">
      <v-chip v-for="tag in value" :key="tag">{{ tag }}</v-chip>
    </template>
    <template #item.size="{value}">{{ formatFileSize(value) }}</template>
    <template v-for="field in dateFields" #[`item.${field}`]="{value}">
      {{ formatDateTime(value) }}
    </template>
    <template v-if="store.operation === 'view'" #form>
      <bio-file-preview v-if="photoPath" :file="store.form" :path="photoPath" />
      <media-field-view v-else :model-value="store.form" />
    </template>
  </crud>
</template>
