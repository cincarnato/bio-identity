import baseRoutes from '../modules/base/routes/index.js'
import googleRoutes from '../modules/google/routes/index.js'

const modulesRoutes = [
  ...baseRoutes,
  ...googleRoutes,
  {
    name: 'UserManual',
    path: '/manual-de-usuario',
    component: () => import('../modules/bio/pages/UserManualPage.vue'),
    meta: {auth: false},
  },
  {
    name: 'PublicIdentityValidation',
    path: '/validar-identidad',
    component: () => import('../modules/bio/pages/PublicIdentityValidationPage.vue'),
    meta: {auth: false},
  },
  {
    name: 'BioBackoffice',
    path: '/crud/identity-validations',
    component: () => import('../modules/bio/pages/BioBackofficePage.vue'),
    meta: {auth: true, permission: 'identityvalidation:view'},
  },
  {
    name: 'BioValidationAttempts',
    path: '/crud/validation-attempts',
    component: () => import('../modules/bio/pages/BioValidationAttemptsPage.vue'),
    meta: {auth: true, permission: 'validationattempt:view'},
  },

]

export default modulesRoutes
export {modulesRoutes}
