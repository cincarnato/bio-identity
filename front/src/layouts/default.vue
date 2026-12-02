<script lang="ts" setup>
import {onMounted, ref} from 'vue'
import menu from '../menu'
import {IdentityProfileAvatar, IdentityProfileDrawer, useAuth} from "@drax/identity-vue";
import DarkMode from "../components/DarkMode/index.vue";
import SidebarMenu from "../components/SidebarMenu/SidebarMenu.vue";
import AnimatedBackground from "../components/AnimatedBackground/AnimatedBackground.vue";
import {useRouter} from "vue-router";
import { useDarkMode } from '../composables/useDarkMode.js'
import NotificationButton from "../modules/base/components/NotificationButton.vue"
import { DraxAgentButton} from "@drax/ai-vue";
import isoLogoTipo from '@/assets/IsoLogoTipo.png'

const {loadDarkMode} = useDarkMode()

onMounted(() => {
  loadDarkMode()
})


let profileDrawer = ref(false)
let drawer = ref(false)

const {push} = useRouter()

const {isAuthenticated} = useAuth()
</script>

<template>
  <v-app>
    <v-navigation-drawer v-model="drawer" :width="328" temporary>
      <sidebar-menu :menu="menu"></sidebar-menu>
    </v-navigation-drawer>
    <v-app-bar v-if="isAuthenticated()" >
      <v-app-bar-nav-icon v-model="menu" @click="drawer=!drawer"/>
      <slot name="toolbar-left">
        <v-btn icon @click="push({name:'Root'})">
          <v-icon>mdi-home</v-icon>
        </v-btn>
        <v-app-bar-title class="ms-1 ms-sm-3">
          <v-img
            :src="isoLogoTipo"
            alt="Bio Identity"
            width="144"
            max-width="100%"
            :aspect-ratio="3"
            class="bg-white rounded"
            eager
          />
        </v-app-bar-title>
      </slot>
      <v-spacer></v-spacer>
      <slot name="toolbar-right"></slot>
      <dark-mode></dark-mode>
      <drax-agent-button></drax-agent-button>
      <notification-button class="mr-2"></notification-button>
      <identity-profile-avatar class="cursor-pointer" @click="profileDrawer = !profileDrawer"></identity-profile-avatar>
    </v-app-bar>

    <identity-profile-drawer v-if="isAuthenticated()" v-model="profileDrawer" ></identity-profile-drawer>

    <animated-background></animated-background>

    <v-main>
      <router-view/>
    </v-main>

  </v-app>
</template>


