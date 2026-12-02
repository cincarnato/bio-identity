import type {ThemeDefinition} from 'vuetify'

const light = {
  dark: false,
  colors: {
    primary: '#222675',
    secondary: '#00BFA5',
    background: '#F4F6FA',
    surface: '#FFFFFF',
    'surface-variant': '#E8EDF5',
    'on-background': '#172033',
    'on-surface': '#172033',
    'on-surface-variant': '#172033',
    'on-primary': '#FFFFFF',
    'on-secondary': '#042F2E',
    border: '#DDE3EC',
    muted: '#64748B',
    success: '#15803D',
    warning: '#B45309',
    error: '#DC2626',
    info: '#2563EB',
    retry: '#7C3AED',
    pending: '#64748B',
    'on-success': '#FFFFFF',
    'on-warning': '#FFFFFF',
    'on-error': '#FFFFFF',
    'on-info': '#FFFFFF',
    'on-retry': '#FFFFFF',
    'on-pending': '#FFFFFF',
    'accent-foreground': '#00786B',
    'on-accent-foreground': '#FFFFFF',
  },
} satisfies ThemeDefinition

export default light
