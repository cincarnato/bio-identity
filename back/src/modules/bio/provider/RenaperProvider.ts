import OperationFailError from '@drax/common-back/dist/errors/OperationFailError.js';
import {z} from 'zod';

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
const serviceErrorSchema = z.object({code: z.union([z.string(), z.number()])});

export type FacialValidationInput = z.infer<typeof facialValidationInputSchema>;
export type FacialValidationResult = z.infer<typeof facialValidationResultSchema>;

type Stage = 'authenticate' | 'validateFacial';

export class RenaperProvider {
    private readonly config: z.infer<typeof configSchema>;

    constructor() {
        const config = configSchema.safeParse(process.env);
        if (!config.success) {
            const fields = config.error.issues.map(issue => issue.path.join('.')).join(', ');
            throw new OperationFailError(`RENAPER configuración inválida (${fields})`);
        }
        this.config = config.data;
    }

    async authenticate(): Promise<string> {
        const response = await this.post('authenticate', this.config.RENAPER_AUTH_URL, {
            headers: {'Content-Type': 'application/x-www-form-urlencoded'},
            body: new URLSearchParams({
                username: this.config.RENAPER_USERNAME,
                password: this.config.RENAPER_PASSWORD,
            }),
        });
        const token = tokenSchema.safeParse(response).data?.token
            ?? tokenSchema.safeParse(envelopeSchema.safeParse(response).data?.data).data?.token;
        if (token === undefined) {
            throw new OperationFailError('RENAPER authenticate no devolvió un token válido');
        }
        return token;
    }

    async validateFacial(input: FacialValidationInput): Promise<FacialValidationResult> {
        const body = facialValidationInputSchema.safeParse(input);
        if (!body.success) {
            throw new OperationFailError('RENAPER validateFacial recibió datos con formato inválido');
        }

        const token = await this.authenticate();
        const response = await this.post('validateFacial', this.config.RENAPER_FACIAL_VALIDATION_URL, {
            headers: {
                Authorization: `Bearer ${token}`,
                Accept: 'application/json',
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(body.data),
        }, [token, ...Object.values(body.data)]);

        const result = facialValidationResultSchema.safeParse(envelopeSchema.safeParse(response).data?.data ?? response);
        if (!result.success) {
            throw new OperationFailError('RENAPER validateFacial devolvió un resultado con formato inválido');
        }
        return result.data;
    }

    private async post(stage: Stage, url: string, request: RequestInit, sensitiveValues: string[] = []): Promise<unknown> {
        const signal = AbortSignal.timeout(this.config.RENAPER_TIMEOUT_MS);
        let response: Response;
        try {
            response = await fetch(url, {...request, method: 'POST', signal, redirect: 'manual'});
        } catch {
            const reason = signal.aborted ? 'superó el tiempo de espera' : 'falló la conexión';
            throw new OperationFailError(`RENAPER ${stage} ${reason}`);
        }

        const payload: unknown = await response.json().catch(() => undefined);
        if (!response.ok) {
            const data = envelopeSchema.safeParse(payload).data?.data;
            const code = serviceErrorSchema.safeParse(payload).data?.code
                ?? serviceErrorSchema.safeParse(data).data?.code;
            const codeText = code === undefined ? '' : String(code);
            const secrets = [this.config.RENAPER_USERNAME, this.config.RENAPER_PASSWORD,
                tokenSchema.safeParse(payload).data?.token, tokenSchema.safeParse(data).data?.token,
                ...sensitiveValues];
            const safeCode = /^[a-z0-9_.-]{1,64}$/i.test(codeText)
                && !secrets.some(value => value?.trim().toLowerCase() === codeText.toLowerCase());
            throw new OperationFailError(`RENAPER ${stage} HTTP ${response.status}${safeCode ? ` (${codeText})` : ''}`);
        }

        if (payload === undefined) {
            const reason = signal.aborted ? 'superó el tiempo de espera' : 'devolvió JSON inválido';
            throw new OperationFailError(`RENAPER ${stage} ${reason}`);
        }
        return payload;
    }
}

export default RenaperProvider;
