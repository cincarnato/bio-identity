import {useIdentityCrudStore} from '@drax/identity-vue'
import CustomTenantCrud from '../modules/base/cruds/CustomTenantCrud'

export default function setupCustomIdentity() {
  useIdentityCrudStore().setTenantCrud(new CustomTenantCrud())
}
