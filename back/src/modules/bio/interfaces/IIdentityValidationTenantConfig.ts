import type {z} from 'zod';
import type {IdentityValidationTenantConfigSchema} from '../schemas/IdentityValidationTenantConfigSchema.js';

export interface IIdentityValidationTenantConfig extends z.infer<typeof IdentityValidationTenantConfigSchema> {}
