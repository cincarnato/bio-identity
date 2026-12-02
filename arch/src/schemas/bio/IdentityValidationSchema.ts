import type {IEntitySchema} from '@drax/arch';

const schema: IEntitySchema = {
    name: 'IdentityValidation',
    module: 'bio',
    apiBasePath: 'identity-validations',
    apiTag: 'Bio',
    collectionName: 'identityvalidations',
    schema: {
        transactionId: {type: 'string', required: true, unique: true},
        tenant: {type: 'ref', ref: 'Tenant', refDisplay: 'name', required: true},
        source: {type: 'enum', enum: ['API', 'WEB'], required: true},
        status: {type: 'enum', enum: ['WAITING_SUBMISSION', 'PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'EXPIRED'], required: true, default: 'PENDING'},
        input: {
            type: 'object', required: false,
            schema: {
                documentNumber: {type: 'string', required: true},
                idTramite: {type: 'string', required: true},
                gender: {type: 'enum', enum: ['M', 'F'], required: true},
                birthDate: {type: 'string', required: true},
                name: {type: 'string', required: true},
                lastName: {type: 'string', required: true},
                photoRef: {type: 'string', required: false},
            },
        },
        protectedInput: {type: 'string'},
        photoRef: {type: 'string'},
        attemptCompletion: {
            type: 'object',
            schema: {
                attemptNumber: {type: 'number', required: true},
                status: {type: 'enum', enum: ['SUCCESS', 'RETRYABLE_ERROR', 'PERMANENT_ERROR'], required: true},
                finishedAt: {type: 'date', required: true},
                durationMs: {type: 'number', required: true},
                stage: {type: 'enum', enum: ['AUTHENTICATE', 'VALIDATE_FACIAL']},
                httpStatus: {type: 'number'},
                errorCode: {type: 'string'},
                errorMessage: {type: 'string'},
            },
        },
        documentKey: {type: 'string'},
        result: {
            type: 'object',
            schema: {
                valid: {type: 'boolean', required: true},
                score: {type: 'number'},
                code: {type: 'string'},
                message: {type: 'string'},
                validationId: {type: 'string'},
                entityId: {type: 'string'},
                status: {type: 'string'},
            },
        },
        attemptCount: {type: 'number', required: true, default: 0},
        lastAttemptAt: {type: 'date'},
        nextAttemptAt: {type: 'date'},
        expiresAt: {type: 'date', required: true},
        completedAt: {type: 'date'},
        lockedUntil: {type: 'date'},
        lockToken: {type: 'string'},
        webhookUrl: {type: 'string'},
        webhookStatus: {type: 'enum', enum: ['NOT_REQUIRED', 'WAITING_RESULT', 'PENDING', 'DELIVERED', 'FAILED'], required: true, default: 'NOT_REQUIRED'},
        webhookAttempts: {type: 'number', required: true, default: 0},
        webhookNextAttemptAt: {type: 'date'},
        webhookNotifiedAt: {type: 'date'},
        webhookLockedUntil: {type: 'date'},
        webhookLockToken: {type: 'string'},
        webhookExpiresAt: {type: 'date'},
    },
};

export default schema;
export {schema};
