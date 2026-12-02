<script setup lang="ts">
import {onMounted} from 'vue'
import {useI18n} from 'vue-i18n'
import DOMPurify from 'dompurify'
import {marked} from 'marked'
import manual from '../../../../../docs/manual-de-usuario.md?raw'
import technicalGuideUrl from '../../../../../docs/identity-validation.md?url&no-inline'

const {t} = useI18n()
const content = document.createElement('div')
content.append(DOMPurify.sanitize(marked.parse(manual, {async: false}), {
  USE_PROFILES: {html: true},
  RETURN_DOM_FRAGMENT: true,
}))

const heading = content.querySelector('h1')
const title = heading?.textContent ?? t('bio.manual.title')
heading?.remove()

const sectionIds = new Set<string>()
const sections = Array.from(content.querySelectorAll('h2'), section => {
  const label = section.textContent ?? ''
  const slug = label.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'seccion'
  let id = slug
  for (let suffix = 2; sectionIds.has(id); suffix++) id = `${slug}-${suffix}`
  sectionIds.add(id)
  section.id = id
  return {id, label}
})

content.querySelectorAll('a[href="identity-validation.md#webhooks"]').forEach(link => {
  link.setAttribute('href', technicalGuideUrl)
  link.setAttribute('download', 'identity-validation.md')
})

const html = content.innerHTML
onMounted(() => document.getElementById(window.location.hash.slice(1))?.scrollIntoView())
</script>

<template>
  <v-container class="manual py-6 py-md-12">
    <header class="mb-6 mb-md-8">
      <h1 class="text-h4 font-weight-bold mb-4">{{ title }}</h1>
      <v-btn :to="{name: 'PublicIdentityValidation'}" color="primary" variant="flat">
        {{ t('bio.manual.openWeb') }}
      </v-btn>
    </header>

    <v-row align="start">
      <v-col cols="12" md="3">
        <v-card tag="nav" :aria-label="t('bio.manual.contents')" variant="outlined" class="pa-4">
          <h2 class="text-subtitle-1 font-weight-bold mb-2">{{ t('bio.manual.contents') }}</h2>
          <ul class="manual-index">
            <li v-for="section in sections" :key="section.id" class="mb-2">
              <a :href="'#' + section.id">{{ section.label }}</a>
            </li>
          </ul>
        </v-card>
      </v-col>
      <v-col cols="12" md="9">
        <article class="manual-prose bg-surface border rounded-lg pa-4 pa-sm-7 pa-lg-9" v-html="html"></article>
      </v-col>
    </v-row>
  </v-container>
</template>

<style scoped>
.manual {
  max-width: 76rem;
  overflow-wrap: anywhere;
}

.manual-index {
  list-style: none;
}

.manual-index a,
.manual-prose :deep(a) {
  color: rgb(var(--v-theme-primary));
  text-underline-offset: 0.16em;
}

.manual-index a:focus-visible,
.manual-prose :deep(a:focus-visible) {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: 3px;
}

.manual-prose {
  line-height: 1.65;
  min-width: 0;
}

.manual-prose :deep(h2),
.manual-prose :deep(h3) {
  margin-block: 1.6em 0.5em;
  line-height: 1.25;
  scroll-margin-block-start: 5.5rem;
}

.manual-prose :deep(p),
.manual-prose :deep(ol),
.manual-prose :deep(ul),
.manual-prose :deep(pre),
.manual-prose :deep(table) {
  margin-block-end: 1em;
}

.manual-prose :deep(ol),
.manual-prose :deep(ul) {
  padding-inline-start: 1.5rem;
}

.manual-prose :deep(li + li) {
  margin-block-start: 0.4em;
}

.manual-prose :deep(pre) {
  overflow-x: auto;
  padding: 0.9rem;
  background: rgb(var(--v-theme-surface-variant));
  border-radius: 0.5rem;
}

.manual-prose :deep(table) {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.9rem;
}

.manual-prose :deep(th),
.manual-prose :deep(td) {
  padding: 0.65rem;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  text-align: start;
  vertical-align: top;
}

.manual-prose :deep(th) {
  background: rgb(var(--v-theme-surface-variant));
  color: rgb(var(--v-theme-on-surface-variant));
}
</style>
