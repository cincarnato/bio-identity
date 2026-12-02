import FastifyServer from "../servers/FastifyServer.js";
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
import {FileRoutes} from "@drax/media-back"
import {SettingRoutes} from "@drax/settings-back"
import {DashboardRoutes} from "@drax/dashboard-back";
import {AuditRoutes} from "@drax/audit-back";
import {AIRoutes, AILogRoutes, AgentSessionRoutes, DraxAgentRoutes} from "@drax/ai-back";
import {CrudSavedQueryFastifyRoutes} from "@drax/crud-back";
import {RecoveryFastifyRoutes} from "@drax/recovery-back";
//Local modules routes
import {GoogleFastifyRoutes} from "../modules/google/routes/GoogleRoutes.js"
import {HealthRoutes} from "../modules/base/routes/HealthRoutes.js"
import {NotificationFastifyRoutes} from "../modules/base/routes/NotificationRoutes.js"
import {IdentityValidationFastifyRoutes} from "../modules/bio/routes/IdentityValidationRoutes.js"
import {ValidationAttemptFastifyRoutes} from "../modules/bio/routes/ValidationAttemptRoutes.js"

import {BioIntegrationRoutes} from "../modules/bio/routes/BioIntegrationRoutes.js";
import {BioBackofficeRoutes} from "../modules/bio/routes/BioBackofficeRoutes.js";
import {BioTenantRoutes} from "../modules/bio/routes/BioTenantRoutes.js";
import {BioMediaRoutes} from "../modules/bio/routes/BioMediaRoutes.js";
import {IdentityValidationWorkers} from "../modules/bio/workers/IdentityValidationWorkers.js";

function FastifyServerFactory(rootDir:string) {
    const server = new FastifyServer(rootDir);
    server.fastifyDecorateRequest('authUser',null)

    //MIDDLEWARES
    server.fastifyHook('onRequest',jwtMiddleware)
    server.fastifyHook('onRequest',apiKeyMiddleware)
    server.fastifyHook('onRequest',rbacMiddleware)

    //IDENTITY ROUTES
    server.fastifyRegister(UserRoutes)
    server.fastifyRegister(RoleRoutes)
    server.fastifyRegister(BioTenantRoutes)
    server.fastifyRegister(UserApiKeyRoutes)
    server.fastifyRegister(UserSessionRoutes)
    server.fastifyRegister(UserLoginFailRoutes)

    //DRAX MODULES ROUTES
    server.fastifyRegister(AuditRoutes)
    server.fastifyRegister(BioMediaRoutes)
    server.fastifyRegister(FileRoutes)
    server.fastifyRegister(SettingRoutes)
    server.fastifyRegister(DashboardRoutes)
    server.fastifyRegister(AIRoutes)
    server.fastifyRegister(AILogRoutes)
    server.fastifyRegister(DraxAgentRoutes)
    server.fastifyRegister(AgentSessionRoutes)
    server.fastifyRegister(CrudSavedQueryFastifyRoutes)

    server.fastifyRegister(RecoveryFastifyRoutes)

    //LOCAL MODULES ROUTES
    server.fastifyRegister(GoogleFastifyRoutes)
    server.fastifyRegister(HealthRoutes)
    server.fastifyRegister(NotificationFastifyRoutes)
    server.fastifyRegister(IdentityValidationFastifyRoutes)
    server.fastifyRegister(ValidationAttemptFastifyRoutes)
    server.fastifyRegister(BioIntegrationRoutes)
    server.fastifyRegister(BioBackofficeRoutes)
    server.fastifyRegister(IdentityValidationWorkers)




    return server
}

export default FastifyServerFactory
