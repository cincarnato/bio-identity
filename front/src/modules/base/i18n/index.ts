
import merge from "deepmerge";
import NotificationMessages from "./Notification-i18n"

const baseI18n = merge.all([
    NotificationMessages,
    {
        en: {shell: {darkMode: 'Dark mode', navigation: 'Navigation menu', home: 'Home', profile: 'Profile'}},
        es: {shell: {darkMode: 'Modo oscuro', navigation: 'Menú de navegación', home: 'Inicio', profile: 'Perfil'}},
    },
])

export default baseI18n
export {
  baseI18n
}
