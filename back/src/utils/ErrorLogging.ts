import {STATUS_CODES} from 'node:http';
import {getSystemErrorMap} from 'node:util';
import type {FastifyInstance, FastifyRequest} from 'fastify';
import {z} from 'zod';

export function withErrorCause<T extends object>(error: T, cause: unknown) {
    return cause === undefined ? error : Object.defineProperty(error, 'cause', {value: cause, configurable: true});
}

type ErrorFields = Error & {
    cause?: unknown;
    code?: string | number;
    errno?: number;
    syscall?: string;
    statusCode?: number;
    errors?: unknown;
};

export function createLogRedactor(sensitive: readonly unknown[] = []) {
    const secrets = [...sensitive, ...Object.entries(process.env)
        .filter(([key]) => /PASSWORD|SECRET|TOKEN|API_?KEY|PRIVATE_?KEY|^MONGO_URI$|^BIO_DATA_KEY$|^BIO_PRIVATE_PHOTO_DIR$|^DRAX_FILE_DIR$|^RENAPER_USERNAME$/i.test(key))
        .map(([, value]) => value)]
        .filter((value): value is string => typeof value === 'string' && value.length > 0)
        .sort((a, b) => b.length - a.length);

    return function redact(text?: string) {
        if (typeof text !== 'string') return undefined;
        for (const secret of secrets) {
            text = secret.length < 4 && /^\w+$/.test(secret)
                ? text.replace(new RegExp(`\\b${secret}\\b`, 'g'), '[REDACTED]')
                : text.split(secret).join('[REDACTED]');
        }
        return text.replace(/\bBearer\s+[\w.+/=-]+/gi, 'Bearer [REDACTED]');
    };
}

export function errorDetails(error: unknown, sensitive: readonly unknown[] = []) {
    const redact = createLogRedactor(sensitive);

    const seen = new Set<unknown>();
    function describe(value: unknown, depth = 0): Record<string, unknown> {
        if (depth >= 8 || seen.has(value)) return {message: 'Error cause chain truncated'};
        if (!value || typeof value !== 'object') {
            return {type: typeof value, message: redact(String(value))};
        }
        seen.add(value);
        const err = value as Partial<ErrorFields>;
        const issues = value instanceof z.ZodError
            ? value.issues.map(issue => ({code: issue.code, path: issue.path.map(part => redact(String(part)))}))
            : undefined;
        const stack = typeof err.stack === 'string' ? err.stack.split('\n').filter(line => /^\s+at /.test(line)).join('\n') : undefined;
        const systemCode = typeof err.errno === 'number' ? getSystemErrorMap().get(err.errno)?.[0] : undefined;
        const type = value.constructor?.name;
        const message = value instanceof SyntaxError && /is not valid JSON$/.test(err.message ?? '')
            ? 'Invalid JSON syntax' : redact(err.message);
        return {
            type,
            message: issues ? 'Schema validation failed' : message,
            stack: redact(stack),
            code: systemCode ?? (typeof err.code === 'number' ? err.code : redact(err.code)),
            syscall: redact(err.syscall),
            statusCode: typeof err.statusCode === 'number' ? err.statusCode : undefined,
            issues,
            cause: 'cause' in value ? describe(err.cause, depth + 1) : undefined,
            errors: type === 'AggregateError' && Array.isArray(err.errors) ? err.errors.map(inner => describe(inner, depth + 1)) : undefined,
        };
    }

    return describe(error);
}

export function reportError(message: string, error: unknown, context: Record<string, unknown> = {}, sensitive?: readonly unknown[]) {
    console.error(JSON.stringify({level: 'error', ...context, msg: message, error: errorDetails(error, sensitive)}));
}

const reported = new WeakSet<FastifyRequest>();
const privateField = /^(name|lastName|email|documentNumber|idTramite|gender|birthDate|foto|photo|photoRef|protectedInput|password|credential|token|consultationToken|apiKey|webhookUrl)$/i;

function requestSecrets(request: FastifyRequest) {
    const {authorization, cookie, 'x-api-key': apiKey, 'x-validation-token': validationToken} = request.headers;
    const secrets: unknown[] = [authorization, cookie, apiKey, validationToken];
    const collect = (input: unknown, depth = 0) => {
        if (!input || typeof input !== 'object' || depth > 5) return;
        for (const [key, value] of Object.entries(input)) {
            if (privateField.test(key)) secrets.push(value);
            else collect(value, depth + 1);
        }
    };
    collect(request.body);
    collect(request.query);
    return secrets;
}

export function logRequestError(request: FastifyRequest, error: unknown) {
    reported.add(request);
    request.log.error({
        method: request.method,
        route: request.routeOptions.url,
        error: errorDetails(error, requestSecrets(request)),
    }, 'HTTP request failed');
}

export function installHttpErrorLogging(fastify: FastifyInstance) {
    fastify.addHook('onError', async (request, _reply, error) => logRequestError(request, error));
    fastify.addHook('onSend', async (request, reply, payload) => {
        if (reply.statusCode >= 400 && !reported.has(request)) {
            const response = typeof payload === 'string' && payload.startsWith('{') && payload.length < 8192
                ? parseErrorResponse(payload) : undefined;
            request.log.error({
                method: request.method,
                route: request.routeOptions.url,
                statusCode: reply.statusCode,
                reason: STATUS_CODES[reply.statusCode],
                error: response && errorDetails(response, requestSecrets(request)),
            }, 'HTTP error response');
        }
        return payload;
    });
}

function parseErrorResponse(payload: string) {
    try {
        const {code, message, error} = JSON.parse(payload);
        return {code, message: typeof message === 'string' ? message : error};
    } catch (cause) {
        return withErrorCause(new Error('Could not read details from the error response'), cause);
    }
}
