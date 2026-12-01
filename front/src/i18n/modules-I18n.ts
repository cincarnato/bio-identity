import merge from 'deepmerge'
import {LocaleMessages} from "vue-i18n";
import baseI18n from '../modules/base/i18n/index'

import bioI18n from '../modules/bio/i18n/bio-i18n'

const modulesI18n = merge.all([
  baseI18n,
  bioI18n,
]) as LocaleMessages<never>

export default modulesI18n

export {
  modulesI18n
}
