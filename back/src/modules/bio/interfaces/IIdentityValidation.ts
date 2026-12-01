import type {z} from 'zod';
import type {
    IdentityValidationSchema, IdentityValidationBaseSchema, IdentityValidationCreateSchema, IdentityValidationUpdateSchema,
    ValidationInputSchema, ValidationResultSchema, ValidationSourceSchema, ValidationStatusSchema, WebhookStatusSchema,
} from '../schemas/IdentityValidationSchema.js';

export type IIdentityValidation = z.infer<typeof IdentityValidationSchema>;
export type IIdentityValidationBase = z.infer<typeof IdentityValidationBaseSchema>;
export type IIdentityValidationCreate = z.infer<typeof IdentityValidationCreateSchema>;
export type IIdentityValidationUpdate = z.infer<typeof IdentityValidationUpdateSchema>;

export type ValidationInput = z.infer<typeof ValidationInputSchema>;
export type ValidationResult = z.infer<typeof ValidationResultSchema>;
export type ValidationSource = z.infer<typeof ValidationSourceSchema>;
export type ValidationStatus = z.infer<typeof ValidationStatusSchema>;
export type WebhookStatus = z.infer<typeof WebhookStatusSchema>;
