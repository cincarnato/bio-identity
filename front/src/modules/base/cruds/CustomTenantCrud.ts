import {TenantCrud} from '@drax/identity-vue'
import type {IEntityCrudField, IEntityCrudHeader} from '@drax/crud-share'
import i18n from '../../../i18n/index-I18n'

const settingsPath = 'custom.identityValidation'
const settings = [
  {name: 'enabled', type: 'boolean', default: false, label: 'bio.enabled'},
  {name: 'publicValidationEnabled', type: 'boolean', default: false, label: 'bio.publicEnabled'},
  {name: 'retryIntervalSeconds', type: 'number', default: 300, label: 'bio.fields.retryIntervalSeconds'},
  {name: 'retryTimeoutSeconds', type: 'number', default: 86400, label: 'bio.fields.retryTimeoutSeconds'},
  {name: 'webhookUrl', type: 'string', default: null, label: 'bio.webhookUrl'},
  {name: 'webhookSecretRef', type: 'string', default: null, label: 'bio.secretRef'},
  {name: 'webhookRetryIntervalSeconds', type: 'number', default: 300, label: 'bio.fields.webhookRetryIntervalSeconds'},
  {name: 'webhookRetryTimeoutSeconds', type: 'number', default: 86400, label: 'bio.fields.webhookRetryTimeoutSeconds'},
] satisfies IEntityCrudField[]

function settingsField(isCreate = false): IEntityCrudField {
  const {t} = i18n.global
  const fields = isCreate ? settings.filter(({name}) => !['webhookUrl', 'webhookSecretRef'].includes(name)) : settings
  return {
    name: 'custom',
    label: t('bio.tenantCustom'),
    type: 'object',
    default: {},
    objectFields: [{
      name: 'identityValidation',
      label: t('bio.settingsTitle'),
      type: 'object',
      default: {},
      objectFields: fields.map(field => ({
        ...field,
        label: t(field.label),
        ...(field.name === 'webhookSecretRef' ? {hint: t('bio.secretHelp'), persistentHint: true} : {}),
      })),
    }],
  }
}

class CustomTenantCrud extends TenantCrud {
  get fields(): IEntityCrudField[] {
    return [...super.fields, settingsField()]
  }

  get createFields(): IEntityCrudField[] {
    return [...super.createFields.filter(field => field.name !== 'custom'), settingsField(true)]
  }

  get deleteFields(): IEntityCrudField[] {
    return super.deleteFields.filter(field => field.name !== 'custom')
  }

  get headers(): IEntityCrudHeader[] {
    return [
      ...super.headers,
      ...settings.map(({label, name}) => ({
        title: label, key: settingsPath + '.' + name, sortable: false,
      })),
    ]
  }

  get selectedHeaders(): string[] {
    return ['name', settingsPath + '.enabled', settingsPath + '.publicValidationEnabled']
  }
}

export default CustomTenantCrud
