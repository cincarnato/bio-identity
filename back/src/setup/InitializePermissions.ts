import {LoadPermissions} from "@drax/identity-back";
import {
    UserPermissions,
    RolePermissions,
    TenantPermissions,
    UserApiKeyPermissions,
    UserLoginFailPermissions,
    UserSessionPermissions
} from "@drax/identity-back";
import {MediaPermissions, FilePermissions} from "@drax/media-back";
import {SettingPermissions} from "@drax/settings-back";
import {DashboardPermissions} from "@drax/dashboard-back";
import {AuditPermissions} from "@drax/audit-back";
import {AILogPermissions, AIPermissions, AgentSessionPermissions, AgentPermissions} from "@drax/ai-back";
import {CrudSavedQueryPermissions} from "@drax/crud-back";
import {RecoveryPermissions} from "@drax/recovery-back";

import {BasePermissions} from "../modules/base/permissions/BasePermissions.js";
import {NotificationPermissions} from "../modules/base/permissions/NotificationPermissions.js";
import {IdentityValidationPermissions} from "../modules/bio/permissions/IdentityValidationPermissions.js";
import {ValidationAttemptPermissions} from "../modules/bio/permissions/ValidationAttemptPermissions.js";


function InitializePermissions() {

    //Merge All Permissions
    const permissions = [
        ...Object.values(UserPermissions),
        ...Object.values(RolePermissions),
        ...Object.values(TenantPermissions),
        ...Object.values(UserApiKeyPermissions),
        ...Object.values(UserLoginFailPermissions),
        ...Object.values(UserSessionPermissions),
        ...Object.values(MediaPermissions),
        ...Object.values(FilePermissions),
        ...Object.values(SettingPermissions),
        ...Object.values(DashboardPermissions),
        ...Object.values(AuditPermissions),
        ...Object.values(AILogPermissions),
        ...Object.values(AIPermissions),
        ...Object.values(AgentPermissions),
        ...Object.values(AgentSessionPermissions),
        ...Object.values(CrudSavedQueryPermissions),
        ...Object.values(RecoveryPermissions),

        //Local modules permissions
        ...Object.values(BasePermissions),
        ...Object.values(NotificationPermissions),
        IdentityValidationPermissions.Submit,
        IdentityValidationPermissions.View,
        IdentityValidationPermissions.ViewSensitive,
        IdentityValidationPermissions.ViewAllTenants,
        ValidationAttemptPermissions.View,

    ]

    //Load All Permissions
    LoadPermissions(permissions)
}

export default InitializePermissions

export {InitializePermissions}

