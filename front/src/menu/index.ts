import type {MenuItem} from '../types/menu'

const menu: MenuItem[] = [
  {
    icon: 'mdi-home',
    text:'home',
    link: { name: "Home" },
    gallery: false,
    auth: false
  },
  {
    icon: 'mdi-face-recognition',
    text: 'bio.menu',
    gallery: true,
    auth: true,
    children: [
      {
        icon: 'mdi-card-account-details-outline',
        text: 'bio.backofficeTitle',
        link: {name: 'BioBackoffice'},
        gallery: true,
        permission: 'identityvalidation:view',
      },
      {
        icon: 'mdi-history',
        text: 'bio.attemptsTitle',
        link: {name: 'BioValidationAttempts'},
        gallery: true,
        permission: 'validationattempt:view',
      },
    ],
  },
  {
    icon: 'mdi-card-account-details-outline',
    text: 'bio.publicTitle',
    link: {name: 'PublicIdentityValidation'},
    gallery: true,
    auth: false,
  },
  {
    icon: 'mdi-account-circle',
    text:'admin',
    gallery: true,
    permission: 'user:manage',
    children: [
      {
        icon: 'mdi-domain',
        text:'tenant.menu',
        link: { name: "CrudTenant" },
        gallery: true,
        permission: 'tenant:manage'
      },
      {
        icon: 'mdi-chair-rolling',
        text:'role.menu',
        link: { name: "CrudRole" },
        gallery: true,
        permission: 'role:manage'
      },

      {
        icon: 'mdi-table-account',
        text:'user.menu',
        link: { name: "CrudUser" },
        gallery: true,
        permission: 'user:manage'
      },
      {
        icon: 'mdi mdi-table-key',
        text:'userapikey.menu',
        link: { name: "CrudUserApiKey" },
        gallery: true,
        permission: 'userApiKey:manage'
      },
      {
        icon: 'mdi-account-arrow-right',
        text:'usersession.menu',
        link: { name: "UserSessionCrudPage" },
        gallery: true,
        permission: 'usersession:menu'
      },
      {
        icon: 'mdi-lock-alert-outline',
        text:'userloginfail.menu',
        link: { name: "UserLoginFailCrudPage" },
        gallery: true,
        permission: 'userloginfail:manage'
      },
      {
        icon: 'mdi mdi-cog',
        text:'setting.menu',
        link: { name: "SettingPage" },
        gallery: true,
        permission: 'setting:manage'
      },

      {
        icon: 'mdi-view-dashboard-edit',
        text:'dashboard.menu',
        link: { name: "DashboardCrudPage" },
        gallery: true,
        permission: 'dashboard:manage'
      },
      {
        icon: 'mdi-police-badge',
        text:'audit.menu',
        link: { name: "AuditCrudPage" },
        gallery: true,
        permission: 'audit:manage'
      },
      {
        icon: 'mdi-file',
        text:'file.menu',
        link: { name: "FileCrudPage" },
        gallery: true,
        permission: 'file:manage'
      },
      {
        icon: 'mdi-robot',
        text:'ailog.menu',
        link: { name: "AILogCrudPage" },
        gallery: true,
        permission: 'ailog:manage'
      },
      {
        icon: 'mdi-lock-check',
        text:'Password Policy',
        link: { name: "PasswordPolicy" },
        gallery: true,
      },
    ]
  },
  {
    icon: 'mdi-information-box',
    text:'info',
    gallery: true,
    auth: false,
    children: [
      {
        icon: 'mdi-book-open-page-variant-outline',
        text: 'bio.manual.title',
        link: {name: 'UserManual'},
        gallery: true,
        auth: false,
      },
      {
        icon: 'mdi-information-outline',
        text:'POLITICA PRIVACIDAD',
        link: { name: "PoliticaPrivacidad" },
        gallery: true,
        auth: true
      },
      {
        icon: 'mdi-frequently-asked-questions',
        text:'CONDICIONES SERVICIO',
        link: { name: "CondicionesServicio" },
        gallery: true,
        auth: true
      },
    ]
  }
]

export default menu

export {
  menu
}


