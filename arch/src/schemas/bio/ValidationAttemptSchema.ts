import type {IEntitySchema} from '@drax/arch';

const schema: IEntitySchema = {
    name: 'ValidationAttempt',
    module: 'bio',
    apiBasePath: 'validation-attempts',
    apiTag: 'Bio',
    collectionName: 'validationattempts',
    schema: {
        tenant: {type: 'ref', ref: 'Tenant', refDisplay: 'name', required: true},
        identityValidation: {type: 'ref', ref: 'IdentityValidation', refDisplay: 'transactionId', required: true},
        attemptNumber: {type: 'number', required: true},
        status: {type: 'enum', enum: ['PROCESSING', 'SUCCESS', 'RETRYABLE_ERROR', 'PERMANENT_ERROR'], required: true, default: 'PROCESSING'},
        stage: {type: 'enum', enum: ['AUTHENTICATE', 'VALIDATE_FACIAL']},
        httpStatus: {type: 'number'},
        errorCode: {type: 'string'},
        errorMessage: {type: 'string'},
        startedAt: {type: 'date', required: true},
        finishedAt: {type: 'date'},
        durationMs: {type: 'number'},
    },
};

export default schema;
export {schema};
