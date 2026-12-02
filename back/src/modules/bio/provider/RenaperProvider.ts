import OperationFailError from '@drax/common-back/dist/errors/OperationFailError.js';
import {z} from 'zod';
import {createLogRedactor, errorDetails, withErrorCause} from '../../../utils/ErrorLogging.js';

const requiredCredential = z.string().refine(value => value.trim().length > 0);
const serviceUrl = z.url({protocol: /^https?$/});
const configSchema = z.object({
    RENAPER_USERNAME: requiredCredential,
    RENAPER_PASSWORD: requiredCredential,
    RENAPER_AUTH_URL: serviceUrl,
    RENAPER_FACIAL_VALIDATION_URL: serviceUrl,
    RENAPER_TIMEOUT_MS: z.coerce.number().int().min(1).max(2_147_483_647).default(10_000),
});

const facialValidationInputSchema = z.object({
    documentNumber: z.string(),
    idTramite: z.string(),
    gender: z.enum(['M', 'F']),
    birthDate: z.iso.date(),
    name: z.string(),
    lastName: z.string(),
    foto: z.base64().min(1),
});

const facialValidationResultSchema = z.looseObject({
    valid: z.boolean(),
    score: z.number().optional(),
    code: z.string().optional(),
    message: z.string().optional(),
    validationId: z.string().optional(),
    entityId: z.string().optional(),
    status: z.string().optional(),
});

const envelopeSchema = z.object({data: z.unknown().optional()});
const tokenSchema = z.object({token: requiredCredential});
const providerDiagnosticSchema = z.object({
    code: z.union([z.string(), z.number()]).optional().catch(undefined),
    message: z.string().optional().catch(undefined),
    error: z.string().optional().catch(undefined),
});

export {facialValidationInputSchema};
export type FacialValidationInput = z.infer<typeof facialValidationInputSchema>;
export type FacialValidationResult = z.infer<typeof facialValidationResultSchema>;

type Stage = 'authenticate' | 'validateFacial';
const stageNames = {authenticate: 'AUTHENTICATE', validateFacial: 'VALIDATE_FACIAL'} as const;

interface AttemptLogContext {
    transactionId: string;
    attemptNumber: number;
}

interface ProviderDetails {
    providerCode?: string;
    providerMessage?: string;
}

export class RenaperError extends OperationFailError {
    constructor(
        stage: Stage,
        public readonly errorCode: string,
        message: string,
        public readonly retryable: boolean,
        public readonly httpStatus?: number,
        public readonly retryAfterMs?: number,
        public readonly providerDetails?: ProviderDetails,
    ) {
        const safeMessage = errorCode === 'INVALID_CONFIGURATION' ? `RENAPER ${message}` : `RENAPER ${stage} ${message}`;
        super(safeMessage);
        this.errorMessage = safeMessage;
        this.stage = stageNames[stage];
    }

    readonly stage: 'AUTHENTICATE' | 'VALIDATE_FACIAL';

    readonly errorMessage: string;
}

export function retryAfterMs(value: string | null, now = Date.now()) {
    if (!value) return undefined;
    const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
    return Number.isFinite(delay) ? Math.min(Math.max(0, delay), 315_360_000_000) : undefined;
}

function retryableResponse(stage: Stage, status: number) {
    if ([408, 425, 429, 500, 502, 503, 504].includes(status)) return true;
    if (stage === 'authenticate' && [401, 403].includes(status)) return false;
    return ![400, 401, 403, 404, 405, 413, 415, 422, 501, 505].includes(status) && status >= 400;
}

export class RenaperProvider {
    private readonly config: z.infer<typeof configSchema>;

    constructor() {
        const config = configSchema.safeParse(process.env);
        if (!config.success) {
            const fields = config.error.issues.map(issue => issue.path.join('.')).join(', ');
            throw new RenaperError('authenticate', 'INVALID_CONFIGURATION', `configuración inválida (${fields})`, false);
        }
        this.config = config.data;
    }

    async authenticate(deadline?: AbortSignal, logContext?: AttemptLogContext): Promise<string> {
        const sensitive: string[] = [];
        return this.logOperation('authenticate', logContext, sensitive, async () => {
            const {payload, httpStatus, details} = await this.post('authenticate', this.config.RENAPER_AUTH_URL, {
                headers: {'Content-Type': 'application/x-www-form-urlencoded'},
                body: new URLSearchParams({
                    username: this.config.RENAPER_USERNAME,
                    password: this.config.RENAPER_PASSWORD,
                }),
            }, sensitive, deadline);
            const token = tokenSchema.safeParse(payload).data?.token
                ?? tokenSchema.safeParse(envelopeSchema.safeParse(payload).data?.data).data?.token;
            if (token === undefined) {
                throw new RenaperError('authenticate', 'INVALID_RESPONSE', 'no devolvió un token válido', true, httpStatus, undefined, details);
            }
            return {value: token, httpStatus, details, outcome: 'SUCCESS', msg: 'Autenticación con RENAPER exitosa. Token recibido.'};
        });
    }

    async validateFacial(input: FacialValidationInput, deadline?: AbortSignal, logContext?: AttemptLogContext): Promise<FacialValidationResult> {
        const sensitive: string[] = [];
        return this.logOperation('validateFacial', logContext, sensitive, async () => {
            const body = facialValidationInputSchema.safeParse(input);
            if (!body.success) {
                throw withErrorCause(new RenaperError('validateFacial', 'INVALID_INPUT', 'recibió datos con formato inválido', false), body.error);
            }

            const token = await this.authenticate(deadline, logContext);
            sensitive.push(token, ...Object.values(body.data));
            const {payload, httpStatus, details} = await this.post('validateFacial', this.config.RENAPER_FACIAL_VALIDATION_URL, {
                headers: {
                    Authorization: `Bearer ${token}`,
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(body.data),
            }, sensitive, deadline);

            const result = facialValidationResultSchema.safeParse(envelopeSchema.safeParse(payload).data?.data ?? payload);
            if (!result.success) {
                const error = new RenaperError('validateFacial', 'INVALID_RESPONSE', 'devolvió un resultado con formato inválido', true, httpStatus, undefined, details);
                throw withErrorCause(error, result.error);
            }
            const {valid, score} = result.data;
            return {
                value: result.data, httpStatus, details: {...details, valid, score},
                outcome: valid ? 'VALIDATED' : 'NOT_VALIDATED',
                msg: valid ? 'Validación facial de RENAPER positiva.' : 'Validación facial de RENAPER negativa.',
            };
        });
    }

    private async logOperation<T>(stage: Stage, logContext: AttemptLogContext | undefined, sensitive: string[], run: () => Promise<{
        value: T;
        httpStatus: number;
        details: ProviderDetails & {valid?: boolean; score?: number};
        outcome: 'SUCCESS' | 'VALIDATED' | 'NOT_VALIDATED';
        msg: string;
    }>): Promise<T> {
        const context = {module: 'bio', provider: 'RENAPER', ...logContext, stage: stageNames[stage]};
        try {
            const {value, details, ...outcome} = await run();
            console.info(JSON.stringify({level: 'info', time: new Date().toISOString(), ...context, ...outcome, ...details}));
            return value;
        } catch (error) {
            if (error instanceof RenaperError && error.stage === context.stage) {
                const {statusCode: _internalStatus, ...diagnostics} = errorDetails(error, sensitive);
                const msg = stage === 'authenticate' ? 'Autenticación con RENAPER fallida.' : 'Validación facial de RENAPER fallida.';
                console.error(JSON.stringify({
                    level: 'error', time: new Date().toISOString(), ...context, outcome: 'ERROR', msg,
                    httpStatus: error.httpStatus, errorCode: error.errorCode, ...error.providerDetails,
                    retryable: error.retryable, retryAfterMs: error.retryAfterMs, error: diagnostics,
                }));
            }
            throw error;
        }
    }

    private async post(stage: Stage, url: string, request: RequestInit, sensitive: string[], deadline?: AbortSignal) {
        const timeout = AbortSignal.timeout(this.config.RENAPER_TIMEOUT_MS);
        const signal = deadline ? AbortSignal.any([deadline, timeout]) : timeout;
        let response: Response;
        try {
            response = await fetch(url, {...request, method: 'POST', signal, redirect: 'manual'});
        } catch (cause) {
            const reason = signal.aborted ? 'superó el tiempo de espera' : 'falló la conexión';
            throw withErrorCause(new RenaperError(stage, signal.aborted ? 'TIMEOUT' : 'NETWORK_ERROR', reason, true), cause);
        }

        let parseError: unknown;
        const payload: unknown = await response.json().catch(cause => {
            parseError = cause;
            return undefined;
        });
        if (signal.aborted) {
            throw withErrorCause(new RenaperError(stage, 'TIMEOUT', 'superó el tiempo de espera', true, response.status), parseError ?? signal.reason);
        }
        const data = envelopeSchema.safeParse(payload).data?.data;
        for (const item of [payload, data]) {
            const token = tokenSchema.safeParse(item).data?.token;
            if (token !== undefined) sensitive.push(token);
        }
        const details = this.providerDetails(payload, data, sensitive);
        if (!response.ok) {
            const code = details.providerCode;
            const error = new RenaperError(
                stage, code ?? 'HTTP_ERROR', `HTTP ${response.status}${code ? ` (${code})` : ''}`,
                retryableResponse(stage, response.status), response.status, retryAfterMs(response.headers.get('retry-after')), details,
            );
            throw parseError ? withErrorCause(error, parseError) : error;
        }

        if (payload === undefined) {
            const reason = signal.aborted ? 'superó el tiempo de espera' : 'devolvió JSON inválido';
            throw withErrorCause(new RenaperError(stage, 'INVALID_RESPONSE', reason, true, response.status), parseError);
        }
        return {payload, httpStatus: response.status, details};
    }

    private providerDetails(payload: unknown, data: unknown, sensitive: string[]): ProviderDetails {
        const root = providerDiagnosticSchema.safeParse(payload).data;
        const nested = providerDiagnosticSchema.safeParse(data).data;
        const code = String(root?.code ?? nested?.code ?? '');
        const secrets = [this.config.RENAPER_USERNAME, this.config.RENAPER_PASSWORD, ...sensitive];
        const redact = createLogRedactor(secrets);
        const safeCode = /^[a-z0-9_.-]{1,64}$/i.test(code) && redact(code) === code
            && !secrets.some(value => value.trim().toLowerCase() === code.toLowerCase());
        const message = root?.message ?? nested?.message ?? root?.error ?? nested?.error;
        return {
            providerCode: safeCode ? code : undefined,
            providerMessage: redact(message)?.trim().slice(0, 500) || undefined,
        };
    }
}

export default RenaperProvider;
