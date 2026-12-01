<script setup lang="ts">
import {TenantCrudPage, useAuth} from '@drax/identity-vue'
import BioTenantSettings from '../components/BioTenantSettings.vue'
const {hasPermission} = useAuth()
</script>

<template>
  <v-container fluid class="py-5">
    <BioTenantSettings v-if="hasPermission('tenant:view')" />
    <TenantCrudPage />
  </v-container>
</template>
