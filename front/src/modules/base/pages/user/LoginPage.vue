<script setup lang="ts">

import {IdentityLogin} from "@drax/identity-vue";
import {useRouter} from "vue-router";
import isoLogoTipo from '@/assets/IsoLogoTipo.png'
import GoogleLogin from "@/modules/google/components/GoogleLogin.vue";

defineProps<{identityEntry?: boolean}>()

const router = useRouter()


function onLoginSuccess(){
  router.push('/')
}

</script>

<template>
  <v-container fluid class="fill-height">

    <v-row justify="center" align="center">
      <v-col cols="12" sm="8" md="6" lg="5" class="brand-login">
        <v-img
          :src="isoLogoTipo"
          alt="Bio Identity"
          width="360"
          max-width="100%"
          :aspect-ratio="3"
          class="brand-logo mx-auto mb-8 rounded-lg"
          eager
        />


        <IdentityLogin @loginSuccess="onLoginSuccess" recovery register />

        <div v-if="!identityEntry" class="d-flex justify-center mt-4 mb-2">
          <google-login @loginSuccess="onLoginSuccess"></google-login>
        </div>

        <div class="d-flex justify-center">
          <dark-mode></dark-mode>
        </div>
      </v-col>

    </v-row>

  </v-container>
</template>

