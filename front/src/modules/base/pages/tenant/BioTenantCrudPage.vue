<script setup lang="ts">
import {Crud} from '@drax/crud-vue'
import {useAuth, useIdentityCrudStore} from '@drax/identity-vue'
import BioWebhookKeyDialog from '@/modules/bio/components/BioWebhookKeyDialog.vue'

const identityCrudStore = useIdentityCrudStore()
const {hasPermission} = useAuth()
</script>

<template>
  <crud :entity="identityCrudStore.tenantCrud">
    <template #dialog-toolbar-actions="{form, operation}">
      <bio-webhook-key-dialog
        v-if="operation === 'edit' && form?._id && hasPermission('tenant:update')"
        :key="form._id"
        :tenant-id="form._id"
      />
    </template>
  </crud>
</template>
