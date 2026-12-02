import YogaFastifyServer from "../servers/YogaFastifyServer.js";
import {
    jwtMiddleware,
    rbacMiddleware,
    apiKeyMiddleware,
    UserRoutes,
    RoleRoutes,
    UserApiKeyRoutes,
    UserSessionRoutes,
    UserLoginFailRoutes
} from "@drax/identity-back"
import ModuleMerger from "../merge/ModuleMerger.js";
const {typeDefs, resolvers} = await ModuleMerger()
import {GoogleFastifyRoutes} from "../modules/google/routes/GoogleRoutes.js"
import {SettingRoutes} from "@drax/settings-back";
import {DashboardRoutes} from "@drax/dashboard-back";
import {AuditRoutes} from "@drax/audit-back";
import {RecoveryFastifyRoutes} from "@drax/recovery-back";
import {HealthRoutes} from "../modules/base/routes/HealthRoutes.js"
import {BioTenantRoutes} from "../modules/bio/routes/BioTenantRoutes.js";
import {BioMediaRoutes} from "../modules/bio/routes/BioMediaRoutes.js";


function YogaFastifyServerFactory(rootDir:string) {
    const server = new YogaFastifyServer(typeDefs, resolvers, rootDir);
    server.fastifyDecorateRequest('authUser',null)
    server.fastifyHook('onRequest',jwtMiddleware)
    server.fastifyHook('onRequest',apiKeyMiddleware)
    server.fastifyHook('onRequest',rbacMiddleware)

    server.fastifyRegister(HealthRoutes)

    server.fastifyRegister(BioMediaRoutes)
    server.fastifyRegister(SettingRoutes)
    server.fastifyRegister(UserRoutes)
    server.fastifyRegister(RoleRoutes)
    server.fastifyRegister(BioTenantRoutes)
    server.fastifyRegister(UserApiKeyRoutes)
    server.fastifyRegister(UserSessionRoutes)
    server.fastifyRegister(UserLoginFailRoutes)

    server.fastifyRegister(RecoveryFastifyRoutes)

    server.fastifyRegister(GoogleFastifyRoutes)


    server.fastifyRegister(DashboardRoutes)
    server.fastifyRegister(AuditRoutes)
    return server
}

export default YogaFastifyServerFactory
