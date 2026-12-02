/**
 * plugins/vuetify.ts
 *
 * Framework documentation: https://vuetifyjs.com`
 */

// Styles
import '@mdi/font/css/materialdesignicons.css'
import 'vuetify/styles'
import '@/styles/brand.css'

// Translations provided by Vuetify
import { es,en } from 'vuetify/locale'
import { aliases, mdi } from 'vuetify/iconsets/mdi'

//Enable md icons
// import { md } from 'vuetify/iconsets/md'

// Composables
import { createVuetify } from 'vuetify'
import dark from './themes/DarkTheme'
import light from './themes/LightTheme'

const themeVariables = {
  'border-color': 'var(--v-theme-border)',
  'border-opacity': 1,
  'high-emphasis-opacity': 1,
  'medium-emphasis-opacity': 0.78,
  'logo-surface': light.colors.surface,
}

const fieldDefaults = {variant: 'outlined', color: 'primary'}

// https://vuetifyjs.com/en/introduction/why-vuetify/#feature-guides
export default createVuetify({
  icons: {
    defaultSet: 'mdi',
    aliases,
    sets: {
      mdi,
      //Enable md icons
      // md,
    },
  },
  theme: {
    defaultTheme: 'dark',
    themes: {
      light: {...light, variables: themeVariables},
      dark: {...dark, variables: themeVariables},
    },
  },
  defaults: {
    VAppBar: {color: 'surface', elevation: 0},
    VNavigationDrawer: {color: 'surface', elevation: 0},
    VBtn: {variant: 'flat', rounded: 'control'},
    VCard: {rounded: 'lg', elevation: 0, border: true},
    VDivider: {color: 'border'},
    VDataTable: {rounded: 'lg', border: true},
    VDataTableServer: {rounded: 'lg', border: true},
    VTextField: fieldDefaults,
    VTextarea: fieldDefaults,
    VSelect: fieldDefaults,
    VAutocomplete: fieldDefaults,
    VCombobox: fieldDefaults,
    VFileInput: fieldDefaults,
    VCheckbox: {color: 'primary'},
    VRadioGroup: {color: 'primary'},
    VSwitch: {color: 'primary'},
    VTabs: {color: 'primary'},
  },
  locale: {
    locale: 'es',
    fallback: 'en',
    messages: { es, en },
  },
})
