import {defineComponent, h} from 'vue'

const bioRoutes = [
  {
    name: 'UserManual',
    path: '/manual-de-usuario',
    component: () => import('../pages/UserManualPage.vue'),
    meta: {auth: false},
  },
  {
    name: 'PublicIdentityValidation',
    path: '/validar-identidad',
    component: () => import('../pages/PublicIdentityValidationPage.vue'),
    meta: {auth: false},
  },
  {
    name: 'PublicTenantIdentityValidation',
    path: '/validar-identidad/:tenantId',
    props: true,
    component: async () => {
      const {default: Page} = await import('../pages/PublicIdentityValidationPage.vue')
      return defineComponent({
        props: {tenantId: String},
        // Each organization gets a fresh form, including its camera and polling state.
        setup: props => () => h(Page, {tenantId: props.tenantId, key: props.tenantId}),
      })
    },
    meta: {auth: false},
  },
  {
    name: 'BioBackoffice',
    path: '/crud/identity-validations',
    component: () => import('../pages/BioBackofficePage.vue'),
    meta: {auth: true, permission: 'identityvalidation:view'},
  },
  {
    name: 'BioValidationAttempts',
    path: '/crud/validation-attempts',
    component: () => import('../pages/BioValidationAttemptsPage.vue'),
    meta: {auth: true, permission: 'validationattempt:view'},
  },
]

export default bioRoutes
