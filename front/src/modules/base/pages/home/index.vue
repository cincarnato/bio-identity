<script setup lang="ts">
import {computed} from 'vue'
import {useI18n} from 'vue-i18n'
import {useMenu} from '@/composables/useMenu'
import menu from '@/menu'
import BioValidationSummary from '@/modules/bio/components/BioValidationSummary.vue'

const {t} = useI18n()
const {isGranted, itemText} = useMenu()
const primaryRoutes = ['PublicIdentityValidation', 'UserManual', 'BioBackoffice', 'BioValidationAttempts']

const visibleSections = computed(() => menu.filter(section => section.gallery && isGranted(section)).map(section => ({
  section,
  links: (section.children ?? [section]).flatMap(item =>
    item.gallery && item.link && isGranted(item) ? [{item, to: item.link}] : []),
})))

const primaryLinks = computed(() => {
  const visibleLinks = visibleSections.value.flatMap(section => section.links)
  return primaryRoutes.flatMap(name => {
    const link = visibleLinks.find(link => link.to.name === name)
    return link ? [link] : []
  })
})

const moreSections = computed(() => visibleSections.value.flatMap(({section, links}) => {
  const remaining = links.filter(({to}) => !primaryRoutes.includes(to.name))
  return remaining.length ? [{section, links: remaining}] : []
}))
</script>

<template>
  <v-container fluid class="home-page px-4 px-sm-8 pt-6 pt-sm-8 pb-10">
    <v-card tag="header" class="home-hero pa-5 pa-sm-8 mb-7">
      <div class="d-flex align-start ga-4 ga-sm-5">
        <v-avatar rounded="lg" color="primary" size="52" aria-hidden="true">
          <v-icon icon="mdi-shield-account-outline" size="28" />
        </v-avatar>
        <div>
          <h1 class="home-title font-weight-bold mb-2">Bio Identity</h1>
          <p class="text-body-1 text-medium-emphasis">{{ t('homePage.description') }}</p>
        </div>
      </div>
    </v-card>

    <section class="mb-7" aria-labelledby="home-primary-title">
      <h2 id="home-primary-title" class="text-h5 font-weight-bold mb-4">{{ t('homePage.primary') }}</h2>
      <v-row>
        <v-col v-for="{item, to} in primaryLinks" :key="to.name" cols="12" sm="6" lg="3">
          <v-card
            :to="to"
            :aria-label="itemText(item)"
            :class="{'home-shortcut--featured': to.name === primaryRoutes[0]}"
            class="home-shortcut d-flex flex-column align-start h-100 pa-5"
          >
            <div class="d-flex align-center ga-3">
              <v-avatar color="primary" variant="tonal" size="40" aria-hidden="true">
                <v-icon :icon="item.icon" size="21" />
              </v-avatar>
              <h3 class="text-body-1 font-weight-bold">{{ itemText(item) }}</h3>
            </div>
            <p class="text-body-2 text-medium-emphasis my-4">{{ t('homePage.shortcuts.' + to.name) }}</p>
            <span class="home-shortcut-action d-inline-flex align-center ga-2 mt-auto px-3 py-1 rounded-control text-body-2 font-weight-bold" aria-hidden="true">
              {{ t('homePage.open') }}
              <v-icon icon="mdi-arrow-right" size="16" />
            </span>
          </v-card>
        </v-col>
      </v-row>
    </section>

    <bio-validation-summary class="mb-7" />

    <section v-if="moreSections.length" aria-labelledby="home-more-title">
      <v-divider class="mb-6" />
      <h2 id="home-more-title" class="text-h5 font-weight-bold mb-4">{{ t('homePage.more') }}</h2>
      <div v-for="{section, links} in moreSections" :key="section.text" class="mb-4">
        <h3 v-if="section.children" class="text-subtitle-2 text-medium-emphasis mb-3">{{ itemText(section) }}</h3>
        <v-row density="compact">
          <v-col v-for="{item, to} in links" :key="to.name" cols="12" sm="6" lg="3">
            <v-card :to="to" class="d-flex align-center ga-3 h-100 pa-3">
              <v-icon :icon="item.icon" size="19" class="text-medium-emphasis" aria-hidden="true" />
              <span class="text-body-2 font-weight-medium flex-grow-1">{{ itemText(item) }}</span>
              <v-icon icon="mdi-chevron-right" size="18" class="text-medium-emphasis" aria-hidden="true" />
            </v-card>
          </v-col>
        </v-row>
      </div>
    </section>
  </v-container>
</template>

<style scoped>
.home-page {
  max-width: 1504px;
}

.home-hero {
  background: linear-gradient(110deg, rgba(var(--v-theme-primary), 0.12), rgba(var(--v-theme-secondary), 0.06)),
    rgb(var(--v-theme-surface));
}

.home-title {
  font-size: clamp(1.75rem, 4vw, 2.75rem);
  line-height: 1.1;
  letter-spacing: -0.035em;
}

.home-shortcut {
  border-block-start: 3px solid rgb(var(--v-theme-primary));
}

.home-shortcut--featured {
  border-block-start-color: rgb(var(--v-theme-accent-foreground));
}

.home-shortcut-action {
  color: rgb(var(--v-theme-primary));
  background-color: rgba(var(--v-theme-primary), 0.1);
}

.home-shortcut--featured .home-shortcut-action {
  color: rgb(var(--v-theme-on-accent-foreground));
  background-color: rgb(var(--v-theme-accent-foreground));
}
</style>
