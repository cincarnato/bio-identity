import type {z} from 'zod';
import type {TenantWebhookKeySchema} from '../schemas/TenantWebhookKeySchema.js';

export type ITenantWebhookKey = z.infer<typeof TenantWebhookKeySchema>;
