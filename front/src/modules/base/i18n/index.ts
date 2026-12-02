
import merge from "deepmerge";
import NotificationMessages from "./Notification-i18n"
import homeI18n from './home-i18n'

const baseI18n = merge.all([
    NotificationMessages,
    homeI18n,
    {
        en: {shell: {darkMode: 'Dark mode', navigation: 'Navigation menu', home: 'Home', profile: 'Profile'}},
        es: {shell: {darkMode: 'Modo oscuro', navigation: 'Menú de navegación', home: 'Inicio', profile: 'Perfil'}},
    },
])

export default baseI18n
export {
  baseI18n
}
