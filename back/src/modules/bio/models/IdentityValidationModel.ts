import {randomUUID} from 'node:crypto';
import {mongoose} from '@drax/common-back';
import type {PaginateModel} from 'mongoose';
import uniqueValidator from 'mongoose-unique-validator';
import mongoosePaginate from 'mongoose-paginate-v2';
import type {IIdentityValidation, ValidationInput, ValidationResult} from '../interfaces/IIdentityValidation.js';
import {
    AttemptCompletionSchema, IdentityValidationBaseSchema, ValidationInputSchema, ValidationSourceSchema, ValidationStatusSchema, WebhookStatusSchema,
} from '../schemas/IdentityValidationSchema.js';

const InputMongoSchema = new mongoose.Schema<ValidationInput>({
    documentNumber: {type: String, required: true},
    idTramite: {type: String, required: true},
    gender: {type: String, enum: ValidationInputSchema.shape.gender.options, required: true},
    birthDate: {
        type: String,
        required: true,
        validate: (value: string) => ValidationInputSchema.shape.birthDate.safeParse(value).success,
    },
    name: {type: String, required: true},
    lastName: {type: String, required: true},
    photoRef: {
        type: String,
        required() {
            return (this as unknown as mongoose.Types.Subdocument).ownerDocument().isNew;
        },
    },
}, {_id: false});

const ResultMongoSchema = new mongoose.Schema<ValidationResult>({
    valid: {type: Boolean, required: true},
    score: Number,
    code: String,
    message: String,
    validationId: String,
    entityId: String,
    status: String,
}, {_id: false});

const AttemptCompletionMongoSchema = new mongoose.Schema({
    attemptNumber: Number, status: String, finishedAt: Date, durationMs: Number,
    stage: String, httpStatus: Number, errorCode: String, errorMessage: String,
}, {_id: false});

const IdentityValidationSchema = new mongoose.Schema<IIdentityValidation>({
    transactionId: {
        type: String,
        required: true,
        immutable: true,
        unique: true,
        default: randomUUID,
        validate: (value: string) => IdentityValidationBaseSchema.shape.transactionId.safeParse(value).success,
    },
    tenant: {type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true, immutable: true},
    source: {type: String, enum: ValidationSourceSchema.options, required: true},
    status: {type: String, enum: ValidationStatusSchema.options, required: true, default: 'PENDING'},
    input: {type: InputMongoSchema, required() { return !this.protectedInput && this.status !== 'WAITING_SUBMISSION'; }},
    protectedInput: String,
    photoRef: String,
    documentKey: String,
    attemptCompletion: {
        type: AttemptCompletionMongoSchema,
        validate: value => AttemptCompletionSchema.safeParse(value).success,
    },
    result: {type: ResultMongoSchema},
    attemptCount: {type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger},
    lastAttemptAt: Date,
    nextAttemptAt: Date,
    expiresAt: {type: Date, required: true},
    completedAt: Date,
    lockedUntil: Date,
    lockToken: String,
    webhookUrl: String,
    webhookStatus: {type: String, enum: WebhookStatusSchema.options, required: true, default: 'NOT_REQUIRED'},
    webhookAttempts: {type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger},
    webhookNextAttemptAt: Date,
    webhookNotifiedAt: Date,
    webhookLockedUntil: Date,
    webhookLockToken: String,
    webhookExpiresAt: Date,
}, {timestamps: true});

IdentityValidationSchema.index({status: 1, nextAttemptAt: 1});
IdentityValidationSchema.index({status: 1, lockedUntil: 1});
IdentityValidationSchema.index({status: 1, expiresAt: 1});
IdentityValidationSchema.index({tenant: 1, createdAt: -1});
IdentityValidationSchema.index({tenant: 1, documentKey: 1, createdAt: -1});
IdentityValidationSchema.index({webhookStatus: 1, webhookExpiresAt: 1});
IdentityValidationSchema.index({createdAt: 1}, {partialFilterExpression: {attemptCompletion: {$exists: true}}});
IdentityValidationSchema.index({webhookStatus: 1, webhookNextAttemptAt: 1});
IdentityValidationSchema.index({webhookStatus: 1, webhookLockedUntil: 1});

IdentityValidationSchema.plugin(uniqueValidator, {message: 'validation.unique'});
IdentityValidationSchema.plugin(mongoosePaginate);

IdentityValidationSchema.set('toJSON', {getters: true, virtuals: true});
IdentityValidationSchema.set('toObject', {getters: true, virtuals: true});

const MODEL_NAME = 'IdentityValidation';
const COLLECTION_NAME = 'identityvalidations';
const IdentityValidationModel = mongoose.model<IIdentityValidation, PaginateModel<IIdentityValidation>>(
    MODEL_NAME, IdentityValidationSchema, COLLECTION_NAME,
);

export {IdentityValidationSchema, IdentityValidationModel};
export default IdentityValidationModel;
