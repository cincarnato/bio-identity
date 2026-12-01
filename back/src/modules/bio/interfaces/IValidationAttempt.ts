import type {z} from 'zod';
import type {
    ValidationAttemptBaseSchema, ValidationAttemptCreateSchema, ValidationAttemptSchema, ValidationAttemptUpdateSchema,
    ValidationAttemptStageSchema, ValidationAttemptStatusSchema,
} from '../schemas/ValidationAttemptSchema.js';

export type IValidationAttempt = z.infer<typeof ValidationAttemptSchema>;
export type IValidationAttemptBase = z.infer<typeof ValidationAttemptBaseSchema>;
export type IValidationAttemptCreate = z.infer<typeof ValidationAttemptCreateSchema>;
export type IValidationAttemptUpdate = z.infer<typeof ValidationAttemptUpdateSchema>;

export type ValidationAttemptStage = z.infer<typeof ValidationAttemptStageSchema>;
export type ValidationAttemptStatus = z.infer<typeof ValidationAttemptStatusSchema>;
