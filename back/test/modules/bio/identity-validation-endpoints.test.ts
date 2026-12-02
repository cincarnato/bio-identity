import Fastify from 'fastify';
import {Rbac, TenantModel} from '@drax/identity-back';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import IdentityValidationServiceFactory from '../../../src/modules/bio/factory/services/IdentityValidationServiceFactory.js';
import ValidationAttemptServiceFactory from '../../../src/modules/bio/factory/services/ValidationAttemptServiceFactory.js';
import {IdentityValidationModel} from '../../../src/modules/bio/models/IdentityValidationModel.js';
import {ValidationAttemptModel} from '../../../src/modules/bio/models/ValidationAttemptModel.js';
import {IdentityValidationPermissions} from '../../../src/modules/bio/permissions/IdentityValidationPermissions.js';
import {ValidationAttemptPermissions} from '../../../src/modules/bio/permissions/ValidationAttemptPermissions.js';
import IdentityValidationRoutes from '../../../src/modules/bio/routes/IdentityValidationRoutes.js';
import ValidationAttemptRoutes from '../../../src/modules/bio/routes/ValidationAttemptRoutes.js';
import {IdentityValidationTenantCustomSchema} from '../../../src/modules/bio/schemas/IdentityValidationTenantConfigSchema.js';
import MongoInMemory from '../../setup/MongoInMemory.js';

const input = {
    documentNumber: '00123456',
    idTramite: '00012345678',
    gender: 'F' as const,
    birthDate: '1992-02-29',
    name: 'Nombre de prueba',
    lastName: 'Apellido de prueba',
    photoRef: 'private/photo',
};
const expiresAt = new Date('2027-01-01T00:00:00Z');
const validations = IdentityValidationServiceFactory.instance;
const attempts = ValidationAttemptServiceFactory.instance;

describe('Bio domain and read-only routes', () => {
    const db = new MongoInMemory();
    const server = Fastify();
    let tenantA: string;
    let tenantB: string;
    let validationA: Awaited<ReturnType<typeof validations.create>>;
    let validationB: Awaited<ReturnType<typeof validations.create>>;
    let attemptA: Awaited<ReturnType<typeof attempts.create>>;
    let attemptB: Awaited<ReturnType<typeof attempts.create>>;

    beforeAll(async () => {
        await db.connect();
        await Promise.all([IdentityValidationModel.init(), ValidationAttemptModel.init()]);
        const [a, b] = await TenantModel.create([
            {name: 'Tenant A', custom: {identityValidation: {webhookSecretRef: 'test-secret-reference'}}},
            {name: 'Tenant B'},
        ]);
        tenantA = a._id.toString();
        tenantB = b._id.toString();

        validationA = await validations.create({
            tenant: tenantA, source: 'API', input, expiresAt, status: 'COMPLETED',
            result: {valid: false, score: -1}, lockToken: 'lock-secret', webhookLockToken: 'webhook-lock-secret',
        });
        validationB = await validations.create({tenant: tenantB, source: 'WEB', input, expiresAt});

        const attemptData = {
            identityValidation: validationA._id,
            attemptNumber: 1,
            startedAt: new Date(),
            errorMessage: 'Diagnostic details',
            errorCode: 'TEST_ERROR',
            tenant: tenantB,
        };
        attemptA = await attempts.create(attemptData);
        attemptB = await attempts.create({...attemptData, identityValidation: validationB._id});

        server.setValidatorCompiler(() => () => true);
        server.addHook('onRequest', async request => {
            const roleId = 'test-role';
            const tenantId = request.headers['x-test-tenant']?.toString();
            const permissions = request.headers['x-test-restricted'] ? [] : [
                IdentityValidationPermissions.View, ValidationAttemptPermissions.View,
            ];
            if (request.headers['x-test-all-tenants']) permissions.push(IdentityValidationPermissions.ViewAllTenants);
            request.rbac = new Rbac({id: 'test-user', username: 'test', roleId, tenantId}, {
                _id: roleId, name: 'Test', permissions, readonly: true,
            });
        });
        await server.register(IdentityValidationRoutes);
        await server.register(ValidationAttemptRoutes);
    });

    afterAll(async () => {
        await server.close();
        await db.dropAndClose();
    });

    it('creates UUIDs and applies defaults while retaining negative RENAPER results', async () => {
        expect(validationA.transactionId).toMatch(/^[a-f0-9-]{36}$/);
        expect(validationB.transactionId).not.toBe(validationA.transactionId);
        expect(validationA.result).toEqual({valid: false, score: -1});
        expect(validationA.input.documentNumber).toBe(input.documentNumber);
        expect(validationA.input.idTramite).toBe(input.idTramite);
        expect(validationB).toMatchObject({status: 'PENDING', attemptCount: 0, webhookStatus: 'NOT_REQUIRED', webhookAttempts: 0});
        expect(validationB.result).toBeUndefined();

        const stored = await IdentityValidationModel.findById(validationA._id).lean().orFail();
        expect(stored.input).not.toHaveProperty('_id');
        expect(stored.result).not.toHaveProperty('_id');
    });

    it('requires a photo reference on creation and allows its removal from an existing record', async () => {
        const {photoRef, ...historicalInput} = input;
        await expect(validations.create({tenant: tenantA, source: 'API', input: historicalInput as typeof input, expiresAt}))
            .rejects.toThrow();

        const updated = await validations.updatePartial(validationB._id, {input: historicalInput});
        expect(updated.input.photoRef).toBeUndefined();
        expect(updated.status).toBe('PENDING');
    });

    it('derives attempt ownership and enforces the unique number within each transaction', async () => {
        expect(attemptA.tenant._id).toBe(tenantA);
        expect(attemptB.tenant._id).toBe(tenantB);
        expect(attemptA.status).toBe('PROCESSING');
        await expect(attempts.create({
            identityValidation: validationA._id, attemptNumber: 1, startedAt: new Date(),
        })).rejects.toThrow();
    });

    it('defaults unconfigured tenants to disabled and validates configured retry intervals', () => {
        expect(IdentityValidationTenantCustomSchema.parse(undefined).identityValidation).toMatchObject({
            enabled: false, publicValidationEnabled: false, retryIntervalSeconds: 300, retryTimeoutSeconds: 86400,
            webhookRetryIntervalSeconds: 300, webhookRetryTimeoutSeconds: 86400,
        });
        expect(IdentityValidationTenantCustomSchema.parse({
            identityValidation: {enabled: true, retryIntervalSeconds: 21, webhookUrl: null, webhookSecretRef: null},
        }).identityValidation).toMatchObject({enabled: true, retryIntervalSeconds: 21});
        expect(IdentityValidationTenantCustomSchema.safeParse({identityValidation: {retryIntervalSeconds: 0}}).success).toBe(false);
    });

    it('isolates list and detail queries and serializes only operational metadata', async () => {
        const headers = {'x-test-tenant': tenantA};

        for (const [path, own, foreign] of [
            ['/api/identity-validations', validationA, validationB],
            ['/api/validation-attempts', attemptA, attemptB],
        ] as const) {
            const list = await server.inject({url: path + '?page=1&limit=5', headers});
            expect(list.statusCode, list.body).toBe(200);
            expect(list.json()).toMatchObject({page: 1, limit: 5, total: 1, items: [{_id: own._id}]});
            const detail = await server.inject({url: path + '/' + own._id, headers});
            expect(detail.statusCode, detail.body).toBe(200);
            expect(detail.json()).toEqual(list.json().items[0]);
            for (const field of ['input', 'result', 'lockedUntil', 'lockToken', 'webhookLockToken', 'errorCode', 'errorMessage', 'tenant.custom']) {
                expect(detail.json()).not.toHaveProperty(field);
            }
            expect((await server.inject({url: path + '/' + foreign._id, headers})).statusCode).toBe(404);
            expect((await server.inject({url: path})).statusCode).toBe(403);
            expect((await server.inject({url: path, headers: {...headers, 'x-test-restricted': '1'}})).statusCode).toBe(403);
            expect((await server.inject({url: path + '?orderBy=input.photoRef', headers})).statusCode).toBe(400);
        }
    });

    it('lists attempts across tenants only when authorized and no tenant is active', async () => {
        const url = '/api/validation-attempts';
        const headers = {'x-test-all-tenants': '1'};
        const global = await server.inject({url, headers});
        expect(global.statusCode, global.body).toBe(200);
        expect(global.json()).toMatchObject({total: 2});
        expect(global.json().items).toEqual(expect.arrayContaining([
            expect.objectContaining({_id: attemptA._id}), expect.objectContaining({_id: attemptB._id}),
        ]));

        const scoped = await server.inject({url, headers: {...headers, 'x-test-tenant': tenantA}});
        expect(scoped.statusCode, scoped.body).toBe(200);
        expect(scoped.json()).toMatchObject({total: 1, items: [{_id: attemptA._id}]});
        expect((await server.inject({url, headers: {...headers, 'x-test-restricted': '1'}})).statusCode).toBe(403);
    });

    it('registers no generic writes', async () => {
        const headers = {'x-test-tenant': tenantA};
        for (const [path, id] of [
            ['/api/identity-validations', validationA._id],
            ['/api/validation-attempts', attemptA._id],
        ]) {
            expect((await server.inject({method: 'POST', url: path, headers})).statusCode).toBe(404);
            for (const method of ['PUT', 'PATCH', 'DELETE'] as const) {
                expect((await server.inject({method, url: path + '/' + id, headers})).statusCode).toBe(404);
            }
        }
    });
});
