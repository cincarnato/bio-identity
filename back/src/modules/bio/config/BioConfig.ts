import {z} from 'zod';

export const RENAPER_MAX_PHOTO_BYTES = 2 * 1024 * 1024;

const milliseconds = z.coerce.number().int().min(1).max(2_147_483_647);
const configSchema = z.object({
    RENAPER_SIMULATED: z.stringbool({truthy: ['true'], falsy: ['false'], case: 'sensitive'}).default(false),
    BIO_HTTP_BUDGET_MS: milliseconds.default(2500),
    BIO_WORKER_INTERVAL_MS: milliseconds.default(2000),
    BIO_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(4),
    BIO_ATTEMPT_TIMEOUT_MS: milliseconds.max(120_000).default(25_000),
    BIO_WEBHOOK_TIMEOUT_MS: milliseconds.max(60_000).default(10_000),
    BIO_PHOTO_MAX_BYTES: z.coerce.number().int().min(1024).max(5_000_000).default(RENAPER_MAX_PHOTO_BYTES)
        .transform(value => Math.min(value, RENAPER_MAX_PHOTO_BYTES)),
    BIO_PHOTO_RETENTION_SECONDS: z.coerce.number().int().min(0).max(315_360_000).default(86_400),
    BIO_INPUT_RETENTION_SECONDS: z.preprocess(value => value === '' ? undefined : value,
        z.coerce.number().int().min(0).max(315_360_000).optional()),
    BIO_PUBLIC_RATE_PER_MINUTE: z.coerce.number().int().min(1).max(1200).default(30),
    BIO_INVITATION_TTL_SECONDS: z.coerce.number().int().min(1).max(315_360_000).default(86_400),
});

export function bioConfig() {
    return configSchema.parse(process.env);
}
