import {z} from 'zod';

const positiveSeconds = z.int().positive();

const IdentityValidationTenantConfigSchema = z.strictObject({
    enabled: z.boolean().default(false),
    publicValidationEnabled: z.boolean().default(false),
    retryIntervalSeconds: positiveSeconds.default(300),
    retryTimeoutSeconds: positiveSeconds.default(86400),
    webhookUrl: z.url({protocol: /^https?$/}).nullish(),
    webhookSecretRef: z.string().min(1).nullish(),
    webhookRetryIntervalSeconds: positiveSeconds.default(300),
    webhookRetryTimeoutSeconds: positiveSeconds.default(86400),
});

// Tenant.custom may contain settings owned by other modules.
const IdentityValidationTenantCustomSchema = z.looseObject({
    identityValidation: IdentityValidationTenantConfigSchema.prefault({}),
}).prefault({});

export {IdentityValidationTenantConfigSchema, IdentityValidationTenantCustomSchema};
