import {z} from 'zod';

const ValidationSourceSchema = z.enum(['API', 'WEB']);
const ValidationStatusSchema = z.enum(['WAITING_SUBMISSION', 'PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'EXPIRED']);
const ValidationWebhookUrlSchema = z.url({protocol: /^https$/}).max(2048);
const WebhookStatusSchema = z.enum(['NOT_REQUIRED', 'WAITING_RESULT', 'PENDING', 'DELIVERED', 'FAILED']);

const requiredString = z.string().min(1, 'validation.required');
const TenantRefSchema = z.object({_id: z.coerce.string(), name: z.string()});
const MongoIdSchema = z.string().regex(/^[a-f\d]{24}$/i);

const ValidationInputSchema = z.object({
    documentNumber: requiredString,
    idTramite: requiredString,
    gender: z.enum(['M', 'F']),
    birthDate: z.iso.date(),
    name: requiredString,
    lastName: requiredString,
    photoRef: requiredString.optional(),
});

const ValidationResultSchema = z.object({
    valid: z.boolean(),
    score: z.number().optional(),
    code: z.string().optional(),
    message: z.string().optional(),
    validationId: z.string().optional(),
    entityId: z.string().optional(),
    status: z.string().optional(),
});

const AttemptCompletionSchema = z.object({
    attemptNumber: z.int().min(1),
    status: z.enum(['SUCCESS', 'RETRYABLE_ERROR', 'PERMANENT_ERROR']),
    finishedAt: z.date(),
    durationMs: z.number().nonnegative(),
    stage: z.enum(['AUTHENTICATE', 'VALIDATE_FACIAL']).optional(),
    httpStatus: z.int().min(100).max(599).optional(),
    errorCode: z.string().optional(),
    errorMessage: z.string().optional(),
});

const IdentityValidationBaseSchema = z.object({
    transactionId: z.uuid(),
    tenant: MongoIdSchema,
    source: ValidationSourceSchema,
    status: ValidationStatusSchema,
    input: ValidationInputSchema.optional(),
    protectedInput: z.string().optional(),
    photoRef: z.string().optional(),
    documentKey: z.string().optional(),
    attemptCompletion: AttemptCompletionSchema.optional(),
    result: ValidationResultSchema.optional(),
    attemptCount: z.int().nonnegative(),
    lastAttemptAt: z.date().optional(),
    nextAttemptAt: z.date().optional(),
    expiresAt: z.date(),
    completedAt: z.date().optional(),
    lockedUntil: z.date().optional(),
    lockToken: z.string().optional(),
    webhookUrl: ValidationWebhookUrlSchema.optional(),
    webhookStatus: WebhookStatusSchema,
    webhookAttempts: z.int().nonnegative(),
    webhookNextAttemptAt: z.date().optional(),
    webhookNotifiedAt: z.date().optional(),
    webhookLockedUntil: z.date().optional(),
    webhookLockToken: z.string().optional(),
    webhookExpiresAt: z.date().optional(),
});

const IdentityValidationCreateSchema = IdentityValidationBaseSchema.omit({transactionId: true, protectedInput: true, photoRef: true, documentKey: true, attemptCompletion: true, webhookUrl: true})
    .partial({status: true, attemptCount: true, webhookStatus: true, webhookAttempts: true})
    .extend({input: ValidationInputSchema.extend({photoRef: requiredString})});

const IdentityValidationUpdateSchema = IdentityValidationBaseSchema.omit({transactionId: true, tenant: true, protectedInput: true, photoRef: true, documentKey: true, attemptCompletion: true, webhookUrl: true})
    .partial();

const IdentityValidationSchema = IdentityValidationBaseSchema.extend({
    _id: z.coerce.string(),
    tenant: TenantRefSchema,
    createdAt: z.date(),
    updatedAt: z.date(),
});

const IdentityValidationReadSchema = IdentityValidationSchema.pick({
    _id: true,
    transactionId: true,
    tenant: true,
    source: true,
    status: true,
    attemptCount: true,
    lastAttemptAt: true,
    nextAttemptAt: true,
    expiresAt: true,
    completedAt: true,
    webhookStatus: true,
    webhookAttempts: true,
    webhookNextAttemptAt: true,
    webhookNotifiedAt: true,
    webhookExpiresAt: true,
    createdAt: true,
    updatedAt: true,
});

export default IdentityValidationSchema;
export {
    IdentityValidationSchema, IdentityValidationBaseSchema, IdentityValidationCreateSchema,
    IdentityValidationReadSchema, IdentityValidationUpdateSchema, MongoIdSchema, TenantRefSchema,
    AttemptCompletionSchema, ValidationInputSchema, ValidationResultSchema, ValidationSourceSchema, ValidationStatusSchema, WebhookStatusSchema,
    ValidationWebhookUrlSchema,
};
