import {IdentityRoutes} from "@drax/identity-vue";
import {SettingRoutes} from "@drax/settings-vue";
import {DashboardCrudRoute} from "@drax/dashboard-vue";
import {AuditRoutes} from "@drax/audit-vue";
import {MediaRoutes} from "@drax/media-vue";
import {AiRoutes} from "@drax/ai-vue";
import {RecoveryRoutes} from "@drax/recovery-vue";
import LoginPage from '@/modules/base/pages/user/LoginPage.vue'
import BioFileCrudPage from '@/modules/bio/pages/BioFileCrudPage.vue'

const identityRoutes = IdentityRoutes.map(route => route.name === 'IdentityLogin'
  ? {...route, component: LoginPage, props: {identityEntry: true}}
  : route.name === 'CrudTenant'
    ? {...route, component: () => import('@/modules/base/pages/tenant/BioTenantCrudPage.vue')}
    : route)

const mediaRoutes = MediaRoutes.map(route => route.name === 'FileCrudPage'
  ? {...route, component: BioFileCrudPage}
  : route)

const draxRoutes = [
  ...identityRoutes,
  ...SettingRoutes,
  ...DashboardCrudRoute,
  ...AuditRoutes,
  ...mediaRoutes,
  ...AiRoutes,
  ...RecoveryRoutes
]

export default draxRoutes
export {draxRoutes}
