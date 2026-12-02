<script lang="ts" setup>
import {onMounted, ref} from 'vue'
import menu from '../menu'
import {IdentityProfileAvatar, IdentityProfileDrawer, useAuth} from "@drax/identity-vue";
import DarkMode from "../components/DarkMode/index.vue";
import SidebarMenu from "../components/SidebarMenu/SidebarMenu.vue";
import { useDarkMode } from '../composables/useDarkMode.js'
import NotificationButton from "../modules/base/components/NotificationButton.vue"
import isoLogoTipo from '@/assets/IsoLogoTipo.png'

const {loadDarkMode} = useDarkMode()

onMounted(() => {
  loadDarkMode()
})


let profileDrawer = ref(false)
let drawer = ref(false)

const {isAuthenticated} = useAuth()
</script>

<template>
  <v-app>
    <v-navigation-drawer v-model="drawer" :width="328" border="e" temporary>
      <sidebar-menu :menu="menu"></sidebar-menu>
    </v-navigation-drawer>
    <v-app-bar v-if="isAuthenticated()" class="border-b">
      <v-app-bar-nav-icon :aria-label="$t('shell.navigation')" :aria-expanded="drawer" @click="drawer=!drawer" />
      <slot name="toolbar-left">
        <v-app-bar-title class="ms-1 ms-sm-3">
          <router-link :to="{ name: 'Root' }" :aria-label="$t('shell.home')" class="d-block" style="max-width: 144px">
            <v-img
              :src="isoLogoTipo"
              alt="Bio Identity"
              :aspect-ratio="3"
              class="brand-logo rounded-control"
              eager
            />
          </router-link>
        </v-app-bar-title>
      </slot>
      <v-spacer v-if="$slots['toolbar-left']" />
      <slot name="toolbar-right"></slot>
      <dark-mode></dark-mode>
      <notification-button class="mr-1 mr-sm-2"></notification-button>
      <v-btn icon :aria-label="$t('shell.profile')" :aria-expanded="profileDrawer" @click="profileDrawer = !profileDrawer">
        <identity-profile-avatar :avatar-size="40" />
      </v-btn>
    </v-app-bar>

    <identity-profile-drawer v-if="isAuthenticated()" v-model="profileDrawer" ></identity-profile-drawer>

    <v-main>
      <router-view/>
    </v-main>

  </v-app>
</template>


