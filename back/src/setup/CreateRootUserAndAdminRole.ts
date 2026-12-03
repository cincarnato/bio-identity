import {CreateUserIfNotExist, CreateOrUpdateRole} from "@drax/identity-back";
import rootUser from "./data/users/root-user.js";
import superAdminRole from "./data/roles/super-admin-role.js";

async function CreateRootUserAndAdminRole(){
    await CreateOrUpdateRole(superAdminRole)
    await CreateUserIfNotExist(rootUser)
}

export default CreateRootUserAndAdminRole

export {
    CreateRootUserAndAdminRole
}
