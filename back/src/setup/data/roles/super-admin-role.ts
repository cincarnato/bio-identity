import {PermissionService} from "@drax/identity-back"

const role = {
  name: "SuperAdmin",
  permissions: PermissionService.getPermissions(),
  childRoles: [],
  readonly: true
}

export default role
