import {mongoose} from '@drax/common-back';
import type {PaginateModel} from 'mongoose';
import uniqueValidator from 'mongoose-unique-validator';
import mongoosePaginate from 'mongoose-paginate-v2';
import type {IValidationAttempt} from '../interfaces/IValidationAttempt.js';
import {ValidationAttemptStageSchema, ValidationAttemptStatusSchema} from '../schemas/ValidationAttemptSchema.js';

const ValidationAttemptSchema = new mongoose.Schema<IValidationAttempt>({
    tenant: {type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true, immutable: true},
    identityValidation: {type: mongoose.Schema.Types.ObjectId, ref: 'IdentityValidation', required: true, immutable: true},
    attemptNumber: {type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true},
    status: {type: String, enum: ValidationAttemptStatusSchema.options, required: true, default: 'PROCESSING'},
    stage: {type: String, enum: ValidationAttemptStageSchema.options},
    httpStatus: {type: Number, min: 100, max: 599, validate: Number.isSafeInteger},
    errorCode: String,
    errorMessage: String,
    startedAt: {type: Date, required: true},
    finishedAt: Date,
    durationMs: {type: Number, min: 0},
}, {timestamps: true});

ValidationAttemptSchema.index({identityValidation: 1, attemptNumber: 1}, {unique: true});
ValidationAttemptSchema.index({tenant: 1, createdAt: -1});

ValidationAttemptSchema.plugin(uniqueValidator, {message: 'validation.unique'});
ValidationAttemptSchema.plugin(mongoosePaginate);

ValidationAttemptSchema.set('toJSON', {getters: true, virtuals: true});
ValidationAttemptSchema.set('toObject', {getters: true, virtuals: true});

const MODEL_NAME = 'ValidationAttempt';
const COLLECTION_NAME = 'validationattempts';
const ValidationAttemptModel = mongoose.model<IValidationAttempt, PaginateModel<IValidationAttempt>>(
    MODEL_NAME, ValidationAttemptSchema, COLLECTION_NAME,
);

export {ValidationAttemptSchema, ValidationAttemptModel};
export default ValidationAttemptModel;
