import {z} from 'zod';
import {IdentityValidationBaseSchema, MongoIdSchema, TenantRefSchema} from './IdentityValidationSchema.js';

const ValidationAttemptStatusSchema = z.enum(['PROCESSING', 'SUCCESS', 'RETRYABLE_ERROR', 'PERMANENT_ERROR']);
const ValidationAttemptStageSchema = z.enum(['AUTHENTICATE', 'VALIDATE_FACIAL']);

const ValidationAttemptBaseSchema = z.object({
    tenant: MongoIdSchema,
    identityValidation: MongoIdSchema,
    attemptNumber: z.int().min(1),
    status: ValidationAttemptStatusSchema,
    stage: ValidationAttemptStageSchema.optional(),
    httpStatus: z.int().min(100).max(599).optional(),
    errorCode: z.string().optional(),
    errorMessage: z.string().optional(),
    startedAt: z.date(),
    finishedAt: z.date().optional(),
    durationMs: z.number().nonnegative().optional(),
});

const ValidationAttemptCreateSchema = ValidationAttemptBaseSchema.omit({tenant: true}).partial({status: true});
const ValidationAttemptUpdateSchema = ValidationAttemptBaseSchema
    .omit({tenant: true, identityValidation: true, attemptNumber: true})
    .partial();

const ValidationAttemptSchema = ValidationAttemptBaseSchema.extend({
    _id: z.coerce.string(),
    tenant: TenantRefSchema,
    identityValidation: IdentityValidationBaseSchema.pick({transactionId: true}).extend({_id: z.coerce.string()}),
    createdAt: z.date(),
    updatedAt: z.date(),
});

const ValidationAttemptReadSchema = ValidationAttemptSchema.omit({errorCode: true, errorMessage: true});

export default ValidationAttemptSchema;
export {
    ValidationAttemptSchema, ValidationAttemptBaseSchema, ValidationAttemptCreateSchema, ValidationAttemptUpdateSchema,
    ValidationAttemptReadSchema, ValidationAttemptStatusSchema, ValidationAttemptStageSchema,
};
