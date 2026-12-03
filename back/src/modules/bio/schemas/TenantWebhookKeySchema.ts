import {z} from 'zod';
import {MongoIdSchema} from './IdentityValidationSchema.js';

export const TenantWebhookKeySchema = z.object({
    _id: MongoIdSchema,
    version: z.uuid(),
    encryptedKey: z.string().min(1),
});

export const TenantWebhookKeyStatusSchema = z.object({
    configured: z.boolean(),
    version: TenantWebhookKeySchema.shape.version.nullable(),
});

export const GenerateTenantWebhookKeySchema = TenantWebhookKeyStatusSchema.pick({version: true}).strict();

export const GeneratedTenantWebhookKeySchema = TenantWebhookKeyStatusSchema.extend({
    secret: z.string().regex(/^[a-f0-9]{64}$/),
});
