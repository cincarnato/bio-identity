import {HttpRestClientFactory} from '@drax/common-front'

export interface BioTenant { _id: string; name: string }
export type BioStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'EXPIRED'
export interface PublicValidation {
  transactionId: string
  status: BioStatus
  valid?: boolean
  consultationToken?: string
}
export interface BioInput {
  documentNumber: string
  idTramite: string
  gender: string
  birthDate: string
  name: string
  lastName: string
}
export interface BioRecord {
  _id: string
  transactionId: string
  tenant: BioTenant
  documentNumber?: string
  name?: string
  lastName?: string
  input?: BioInput
  source: 'API' | 'WEB'
  status: BioStatus
  result?: {valid: boolean; score?: number; code?: string}
  attemptCount: number
  createdAt: string
  nextAttemptAt?: string
  lastAttemptAt?: string
  completedAt?: string
  expiresAt: string
  webhookStatus: string
  webhookAttempts: number
  webhookNextAttemptAt?: string
  webhookExpiresAt?: string
  webhookNotifiedAt?: string
}
export interface BioAttempt {
  _id: string
  attemptNumber: number
  status: string
  startedAt: string
  durationMs?: number
  stage?: string
  httpStatus?: number
  errorCode?: string
  errorMessage?: string
}
interface BioAttemptRecord extends BioAttempt {
  tenant: BioTenant
  identityValidation: {_id: string; transactionId: string}
}
export interface BioSettings {
  enabled: boolean
  publicValidationEnabled: boolean
  retryIntervalSeconds: number
  retryTimeoutSeconds: number
  webhookUrl?: string | null
  webhookSecretRef?: string | null
  webhookRetryIntervalSeconds: number
  webhookRetryTimeoutSeconds: number
}
interface BioPage<T> { items: T[]; total: number }

const publicPath = '/api/public/identity-validations'
const backoffice = '/api/bio/backoffice/validations'
const http = () => HttpRestClientFactory.getInstance()

async function publicRequest<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body) headers.set('content-type', 'application/json')
  if (token) headers.set('x-validation-token', token)
  const response = await fetch(path, {...options, headers, credentials: 'omit', cache: 'no-store'})
  if (!response.ok) throw new Error(String(response.status))
  return response.json()
}

export const bioProvider = {
  tenants: (page: number) => publicRequest<BioTenant[]>(publicPath + '/tenants?page=' + page),
  submit: (tenantId: string, input: BioInput, foto: string) => publicRequest<PublicValidation>(publicPath, {
    method: 'POST', body: JSON.stringify({tenantId, input: {...input, foto}, privacyAccepted: true}),
  }),
  poll: (id: string, token: string, signal?: AbortSignal) =>
    publicRequest<PublicValidation>(publicPath + '/' + id, {signal}, token),
  search: async (filters: object) => await http().post(backoffice + '/search', filters) as BioPage<BioRecord>,
  detail: async (id: string) => await http().get(backoffice + '/' + id) as BioRecord,
  attempts: async (id: string, page: number) => await http().get(backoffice + '/' + id + '/attempts', {
    params: {page: String(page), limit: '25'},
  }) as BioPage<BioAttempt>,
  listAttempts: async (page: number, limit: number) => await http().get('/api/validation-attempts', {
    params: {page: String(page), limit: String(limit)},
  }) as BioPage<BioAttemptRecord>,
  settings: async (id: string) => await http().get('/api/tenants/' + id + '/identity-validation') as BioSettings,
  saveSettings: async (id: string, input: BioSettings) =>
    await http().put('/api/tenants/' + id + '/identity-validation', input) as BioSettings,
}
