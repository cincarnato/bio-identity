import baseRoutes from '../modules/base/routes/index.js'
import googleRoutes from '../modules/google/routes/index.js'

const modulesRoutes = [
  ...baseRoutes,
  ...googleRoutes,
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

]

export default modulesRoutes
export {modulesRoutes}
