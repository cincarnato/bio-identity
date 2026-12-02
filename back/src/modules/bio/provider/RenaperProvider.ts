import OperationFailError from '@drax/common-back/dist/errors/OperationFailError.js';
import {z} from 'zod';
import {createLogRedactor, errorDetails, withErrorCause} from '../../../utils/ErrorLogging.js';
import {RENAPER_MAX_PHOTO_BYTES} from '../config/BioConfig.js';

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
    dni: z.string().regex(/^\d+$/),
    sexo: z.string().trim().min(1),
    fotoBase64: z.base64().min(1).refine(
        foto => Buffer.byteLength(foto, 'base64') <= RENAPER_MAX_PHOTO_BYTES,
        'La fotografía supera los 2 MiB',
    ),
});

const providerCodeSchema = z.union([z.string(), z.number()]);
const facialValidationResultSchema = z.object({
    score: z.union([z.number(), z.string().trim().min(1).pipe(z.coerce.number<string>())]),
    mensaje: z.string().trim().min(1),
    pad_codigo_error: providerCodeSchema.nullish(),
    detalle: z.unknown().optional(),
});

const envelopeSchema = z.object({data: z.unknown().optional()});
const bearerTokenSchema = z.string().trim().regex(/^[a-z\d._~+/-]+=*$/i);
const tokenSchema = z.object({token: bearerTokenSchema});
const providerMessageSchema = z.union([z.string(), z.array(z.string())]);
const diagnosticMessageSchema = providerMessageSchema.optional().catch(undefined);
const providerDiagnosticSchema = z.object({
    code: providerCodeSchema.optional().catch(undefined),
    mensaje: diagnosticMessageSchema,
    message: diagnosticMessageSchema,
    error: diagnosticMessageSchema,
});

export type FacialValidationInput = z.infer<typeof facialValidationInputSchema>;
export type FacialValidationResult = z.infer<typeof facialValidationResultSchema>;

type Stage = 'authenticate' | 'validateFacial';
const stageNames = {authenticate: 'AUTHENTICATE', validateFacial: 'VALIDATE_FACIAL'} as const;

interface AttemptLogContext {
    transactionId: string;
    attemptNumber: number;
    sensitive?: readonly string[];
}

interface ProviderDetails {
    providerCode?: string;
    providerMessage?: string | string[];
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

function retryableResponse(status: number) {
    return ![400, 401, 403, 404, 405, 412, 413, 415, 422, 501, 505].includes(status) && status >= 400;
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

    async getToken(deadline?: AbortSignal, logContext?: AttemptLogContext): Promise<string> {
        const sensitive = [...(logContext?.sensitive ?? [])];
        return this.logOperation('authenticate', logContext, sensitive, async () => {
            const {payload, httpStatus, details} = await this.post('authenticate', this.config.RENAPER_AUTH_URL, {
                headers: {'Content-Type': 'application/x-www-form-urlencoded'},
                body: new URLSearchParams({
                    username: this.config.RENAPER_USERNAME,
                    password: this.config.RENAPER_PASSWORD,
                }),
            }, sensitive, deadline);
            const token = bearerTokenSchema.safeParse(payload).data
                ?? tokenSchema.safeParse(payload).data?.token
                ?? tokenSchema.safeParse(envelopeSchema.safeParse(payload).data?.data).data?.token;
            if (token === undefined) {
                throw new RenaperError('authenticate', 'INVALID_RESPONSE', 'no devolvió un token válido', true, httpStatus, undefined, details);
            }
            return {value: token, httpStatus, details, msg: 'Autenticación con RENAPER exitosa. Token recibido.'};
        });
    }

    async validateFacial(input: FacialValidationInput, deadline?: AbortSignal, logContext?: AttemptLogContext): Promise<FacialValidationResult> {
        const sensitive = [...(logContext?.sensitive ?? [])];
        return this.logOperation('validateFacial', logContext, sensitive, async () => {
            const body = facialValidationInputSchema.safeParse(input);
            if (!body.success) {
                throw withErrorCause(new RenaperError('validateFacial', 'INVALID_INPUT', 'recibió datos con formato inválido', false), body.error);
            }

            const token = await this.getToken(deadline, logContext);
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
            return {
                value: result.data, httpStatus, details: {...details, score: result.data.score},
                msg: 'Resultado de cotejo facial de RENAPER recibido.',
            };
        });
    }

    private async logOperation<T>(stage: Stage, logContext: AttemptLogContext | undefined, sensitive: string[], run: () => Promise<{
        value: T;
        httpStatus: number;
        details: ProviderDetails & {score?: number};
        msg: string;
    }>): Promise<T> {
        const context = {
            module: 'bio', provider: 'RENAPER', transactionId: logContext?.transactionId,
            attemptNumber: logContext?.attemptNumber, stage: stageNames[stage],
        };
        try {
            const {value, details, ...outcome} = await run();
            console.info(JSON.stringify({level: 'info', time: new Date().toISOString(), ...context, outcome: 'SUCCESS', ...outcome, ...details}));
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

        let raw: string;
        try {
            raw = await response.text();
            signal.throwIfAborted();
        } catch (cause) {
            const reason = signal.aborted ? 'superó el tiempo de espera' : 'no se pudo leer la respuesta';
            throw withErrorCause(new RenaperError(stage, signal.aborted ? 'TIMEOUT' : 'NETWORK_ERROR', reason, true, response.status), cause);
        }

        let payload: unknown = raw.trim();
        let parseError: SyntaxError | undefined;
        try {
            payload = JSON.parse(raw);
            if (typeof payload === 'string' && /^[{\[]/.test(payload.trimStart())) {
                payload = JSON.parse(payload);
            }
        } catch {
            parseError = new SyntaxError('Invalid JSON syntax');
        }
        const data = envelopeSchema.safeParse(payload).data?.data;
        for (const item of [payload, data]) {
            const token = tokenSchema.safeParse(item).data?.token;
            if (token !== undefined) sensitive.push(token);
        }
        const details = this.providerDetails(payload, data, sensitive, response.status === 412);
        if (!response.ok || (stage === 'validateFacial' && response.status !== 200)) {
            const code = details.providerCode;
            const errorCode = response.status === 401 ? 'AUTH_REJECTED'
                : response.status === 412 ? 'INVALID_FIELDS' : code ?? 'HTTP_ERROR';
            const invalidFields = response.status === 412 && details.providerMessage;
            const reason = Array.isArray(invalidFields) ? invalidFields.join(', ') : invalidFields;
            const message = `HTTP ${response.status}${code ? ` (${code})` : ''}${reason ? `: ${reason}` : ''}`;
            const error = new RenaperError(
                stage, errorCode, message, retryableResponse(response.status),
                response.status, retryAfterMs(response.headers.get('retry-after')), details,
            );
            throw withErrorCause(error, response.status === 412 ? undefined : parseError);
        }

        if (stage === 'validateFacial' && parseError) {
            throw withErrorCause(new RenaperError(stage, 'INVALID_RESPONSE', 'devolvió JSON inválido', true, response.status), parseError);
        }
        return {payload, httpStatus: response.status, details};
    }

    private providerDetails(payload: unknown, data: unknown, sensitive: string[], includePlainMessage: boolean): ProviderDetails {
        const root = providerDiagnosticSchema.safeParse(payload).data;
        const nested = providerDiagnosticSchema.safeParse(data).data;
        const code = String(root?.code ?? nested?.code ?? '');
        const secrets = [this.config.RENAPER_USERNAME, this.config.RENAPER_PASSWORD, ...sensitive];
        const redact = createLogRedactor(secrets);
        const safeCode = /^[a-z0-9_.-]{1,64}$/i.test(code) && redact(code) === code
            && !secrets.some(value => value.trim().toLowerCase() === code.toLowerCase());
        const message = nested?.mensaje ?? root?.mensaje ?? nested?.message ?? root?.message ?? nested?.error ?? root?.error
            ?? (includePlainMessage ? providerMessageSchema.safeParse(data ?? payload).data : undefined);
        const safeMessage = (value: string) => redact(value)?.trim().slice(0, 500) || undefined;
        return {
            providerCode: safeCode ? code : undefined,
            providerMessage: Array.isArray(message) ? message.map(safeMessage).filter(value => value !== undefined) : message && safeMessage(message),
        };
    }
}

export default RenaperProvider;
