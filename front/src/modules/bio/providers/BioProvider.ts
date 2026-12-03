import {HttpRestClientFactory} from '@drax/common-front'

export interface BioTenant { _id: string; name: string }
export type BioStatus = 'WAITING_SUBMISSION' | 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'EXPIRED'
export interface PublicValidation {
  transactionId: string
  status: BioStatus
  valid?: boolean
  consultationToken?: string
}
export interface BioInvitation {
  transactionId: string
  status: BioStatus
  expiresAt: string
  validationUrl?: string
  qrCodeDataUrl?: string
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
interface BioPage<T> { items: T[]; total: number }
interface BioMetrics {byStatus: Partial<Record<BioStatus, number>>}

export interface BioWebhookKeyStatus {configured: boolean; version: string | null}

const webhookKeyPath = (id: string) => '/api/tenants/' + encodeURIComponent(id) + '/identity-validation/webhook-key'

const publicPath = '/api/public/identity-validations'
const integration = '/api/identity-validations'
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
  webhookKeyStatus: async (tenantId: string) => await http().get(webhookKeyPath(tenantId)) as BioWebhookKeyStatus,
  generateWebhookKey: async (tenantId: string, version: string | null) =>
    await http().post(webhookKeyPath(tenantId), {version}) as BioWebhookKeyStatus & {secret: string},
  tenants: (page: number) => publicRequest<BioTenant[]>(publicPath + '/tenants?page=' + page),
  tenant: (id: string) => publicRequest<BioTenant>(publicPath + '/tenants/' + encodeURIComponent(id)),
  submit: (tenantId: string, input: BioInput, foto: string) => publicRequest<PublicValidation>(publicPath, {
    method: 'POST', body: JSON.stringify({tenantId, input: {...input, foto}, privacyAccepted: true}),
  }),
  publicInvitation: (id: string, token: string) =>
    publicRequest<PublicValidation & {tenantName: string}>(publicPath + '/invitations/' + encodeURIComponent(id), {}, token),
  submitInvitation: (id: string, token: string, input: BioInput, foto: string) =>
    publicRequest<PublicValidation>(publicPath + '/invitations/' + encodeURIComponent(id), {
      method: 'POST', body: JSON.stringify({input: {...input, foto}, privacyAccepted: true}),
    }, token),
  poll: (id: string, token: string, signal?: AbortSignal) =>
    publicRequest<PublicValidation>(publicPath + '/' + id, {signal}, token),
  createInvitation: async () => await http().post(integration + '/invitations', {includeQr: true}) as BioInvitation,
  invitation: async (id: string) => await http().get(integration + '/by-transaction/' + id, {
    params: {includeQr: 'true'},
  }) as BioInvitation,
  search: async (filters: object) => await http().post(backoffice + '/search', filters) as BioPage<BioRecord>,
  metrics: async () => await http().get(backoffice + '/metrics') as BioMetrics,
  detail: async (id: string) => await http().get(backoffice + '/' + id) as BioRecord,
  attempts: async (id: string, page: number) => await http().get(backoffice + '/' + id + '/attempts', {
    params: {page: String(page), limit: '25'},
  }) as BioPage<BioAttempt>,
  listAttempts: async (page: number, limit: number) => await http().get('/api/validation-attempts', {
    params: {page: String(page), limit: String(limit)},
  }) as BioPage<BioAttemptRecord>,
}
