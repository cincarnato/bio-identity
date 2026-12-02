<script setup lang="ts">
import { useDarkMode } from '../../composables/useDarkMode.js'

const { darkMode } = useDarkMode()

</script>

<template>
  <div class="px-1 px-sm-3">
    <v-switch
      :ripple="false"
      v-model="darkMode"
      :aria-label="$t('shell.darkMode')"
      true-icon="mdi-weather-night"
      false-icon="mdi-weather-sunny"
      inset
      hide-details
    ></v-switch>
  </div>
</template>

<style scoped>
.v-switch :deep(.v-icon) {
  font-size: 18px;
}

.v-switch :deep(.v-switch__track) {
  background: rgb(var(--v-theme-muted));
  opacity: 1;
}

.v-switch :deep(.v-selection-control--dirty .v-switch__track) {
  background: rgb(var(--v-theme-primary));
}

.v-switch :deep(.v-switch__thumb) {
  background: rgb(var(--v-theme-surface));
  color: rgb(var(--v-theme-on-surface));
}
</style>
