import {PermissionService, TenantPermissions, UserPermissions, UserApiKeyPermissions} from "@drax/identity-back"

const TENANT_PERMISSIONS = new Set<string>([
  ...Object.values(TenantPermissions),
  UserPermissions.SwitchTenant,
  UserApiKeyPermissions.ViewAll
])

const role = {
  name: "Admin",
  get permissions(): string[] {
    return PermissionService.getPermissions().filter(permission => !TENANT_PERMISSIONS.has(permission))
  },
  childRoles: [],
  readonly: true
}

export default role
