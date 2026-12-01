import {IdentityRoutes} from "@drax/identity-vue";
import {SettingRoutes} from "@drax/settings-vue";
import {DashboardCrudRoute} from "@drax/dashboard-vue";
import {AuditRoutes} from "@drax/audit-vue";
import {MediaRoutes} from "@drax/media-vue";
import {AiRoutes} from "@drax/ai-vue";
import {RecoveryRoutes} from "@drax/recovery-vue";


const draxRoutes = [
  ...IdentityRoutes.map(route => route.name === 'CrudTenant'
    ? {...route, component: () => import('../modules/bio/pages/BioTenantAdminPage.vue')}
    : route),
  ...SettingRoutes,
  ...DashboardCrudRoute,
  ...AuditRoutes,
  ...MediaRoutes,
  ...AiRoutes,
  ...RecoveryRoutes
]

export default draxRoutes
export {draxRoutes}
