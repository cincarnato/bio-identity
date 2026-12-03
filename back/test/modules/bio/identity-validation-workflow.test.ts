import {mkdtemp, readFile, rm, utimes, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Fastify from 'fastify';
import {Rbac, TenantModel, TenantPermissions} from '@drax/identity-back';
import {CommonConfig, DraxConfig, LoadCommonConfigFromEnv} from '@drax/common-back';
import {FilePermissions, FileRoutes, FileServiceFactory} from '@drax/media-back';
import {afterAll, afterEach, beforeAll, describe, expect, it, vi} from 'vitest';
import {installHttpErrorLogging, withErrorCause} from '../../../src/utils/ErrorLogging.js';
import {IdentityValidationModel} from '../../../src/modules/bio/models/IdentityValidationModel.js';
import {TenantWebhookKeyModel} from '../../../src/modules/bio/models/TenantWebhookKeyModel.js';
import {ValidationAttemptModel} from '../../../src/modules/bio/models/ValidationAttemptModel.js';
import {RenaperProvider, RenaperError, type FacialValidationResult} from '../../../src/modules/bio/provider/RenaperProvider.js';
import IdentityValidationMongoRepository from '../../../src/modules/bio/repository/mongo/IdentityValidationMongoRepository.js';
import {IdentityValidationService} from '../../../src/modules/bio/services/IdentityValidationService.js';
import {IdentityValidationWebhookService, signWebhook} from '../../../src/modules/bio/services/IdentityValidationWebhookService.js';
import ValidationAttemptServiceFactory from '../../../src/modules/bio/factory/services/ValidationAttemptServiceFactory.js';
import {BioIntegrationRoutes} from '../../../src/modules/bio/routes/BioIntegrationRoutes.js';
import {BioMediaRoutes} from '../../../src/modules/bio/routes/BioMediaRoutes.js';
import {BioBackofficeRoutes} from '../../../src/modules/bio/routes/BioBackofficeRoutes.js';
import {BioTenantRoutes} from '../../../src/modules/bio/routes/BioTenantRoutes.js';
import IdentityValidationPermissions from '../../../src/modules/bio/permissions/IdentityValidationPermissions.js';
import ValidationAttemptPermissions from '../../../src/modules/bio/permissions/ValidationAttemptPermissions.js';
import {removePhoto, storePhoto, sweepOrphanPhotos} from '../../../src/modules/bio/storage/IdentityValidationPhoto.js';
import {publicIPv4, webhookUrl} from '../../../src/modules/bio/webhook/WebhookUrl.js';
import MongoInMemory from '../../setup/MongoInMemory.js';

const photo = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCQkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAACAAIDAREAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAVAQEBAAAAAAAAAAAAAAAAAAAHCf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/ADoDFU3/2Q==';
const input = {documentNumber: '00010023', idTramite: '000300403', gender: 'F' as const,
    birthDate: '1980-01-02', name: 'Prueba', lastName: 'Facial', foto: photo};
const matchingPhoto = {score: 98, mensaje: 'SuccessProbing - PAD: POSITIVO'};
const rejectedPad = {...matchingPhoto, mensaje: 'SuccessProbing - PAD: NEGATIVO'};
const path = '/api/identity-validations';
const publicPath = '/api/public/identity-validations';
const pending = <T>() => {
    let resolve: (value: T) => void;
    const promise = new Promise<T>(done => {resolve = done;});
    return {promise, resolve};
};

describe('Bio validation workflow', () => {
    const db = new MongoInMemory();
    const server = Fastify();
    const repository = new IdentityValidationMongoRepository();
    let photoDir: string;
    let tenant: string;
    let other: string;
    let disabled: string;
    let signingRef: string;
    let permissions: string[];

    function scoped(clock = new Date()) {
        let now = clock.getTime();
        const service = () => new IdentityValidationService(repository, () => new RenaperProvider(), () => new Date(now));
        return {service, advance: (seconds: number) => {now += seconds * 1000;}, clock: () => new Date(now)};
    }

    beforeAll(async () => {
        photoDir = await mkdtemp(join(tmpdir(), 'bio-photos-'));
        vi.stubEnv('DRAX_DB_ENGINE', 'mongo');
        vi.stubEnv('BIO_DATA_KEY', 'f1'.repeat(32));
        vi.stubEnv('BIO_PUBLIC_BASE_URL', 'https://validation.company.org/portal/');
        vi.stubEnv('BIO_INVITATION_TTL_SECONDS', '86400');
        vi.stubEnv('DRAX_FILE_DIR', photoDir);
        vi.stubEnv('DRAX_MAX_UPLOAD_SIZE', '5000000');
        vi.stubEnv('BIO_PRIVATE_PHOTO_DIR', undefined);
        vi.stubEnv('RENAPER_SIMULATED', undefined);
        vi.stubEnv('RENAPER_USERNAME', 'mock');
        vi.stubEnv('RENAPER_PASSWORD', 'mock-secret');
        vi.stubEnv('RENAPER_AUTH_URL', 'https://renaper.example.test/token');
        vi.stubEnv('RENAPER_FACIAL_VALIDATION_URL', 'https://renaper.example.test/photo');
        vi.stubEnv('RENAPER_MIN_SCORE', '80');
        vi.stubEnv('RENAPER_PAD_PASS', 'POSITIVO');
        LoadCommonConfigFromEnv();
        await db.connect();
        await Promise.all([IdentityValidationModel.init(), ValidationAttemptModel.init()]);
        const enabled = {enabled: true, publicValidationEnabled: true, retryIntervalSeconds: 2, retryTimeoutSeconds: 120};
        const [a, b, c] = await TenantModel.create([
            {name: 'Activo', custom: {preserve: true, identityValidation: enabled}},
            {name: 'Privado', custom: {identityValidation: {...enabled, publicValidationEnabled: false}}},
            {name: 'Deshabilitado'},
        ]);
        [tenant, other, disabled] = [a, b, c].map(item => item._id.toString());
        signingRef = 'BIO_WEBHOOK_SECRET_' + tenant.toUpperCase();
        vi.stubEnv(signingRef, 'a-mocked-webhook-secret-for-testing');
        await TenantModel.updateOne({_id: tenant}, {$set: {
            'custom.identityValidation.webhookUrl': 'https://receiver.company.org/bio',
            'custom.identityValidation.webhookSecretRef': signingRef,
            'custom.identityValidation.webhookRetryIntervalSeconds': 1,
            'custom.identityValidation.webhookRetryTimeoutSeconds': 30,
        }});
        permissions = [...Object.values(IdentityValidationPermissions), ValidationAttemptPermissions.View,
            ...Object.values(TenantPermissions), ...Object.values(FilePermissions)];
        server.setValidatorCompiler(() => () => true);
        server.addHook('onRequest', async request => {
            const tenantId = request.headers['x-test-tenant']?.toString();
            const role = {_id: 'role', name: 'role', readonly: true, permissions};
            request.rbac = tenantId ? new Rbac({id: 'u', username: 'mock', roleId: role._id, tenantId}, role) : new Rbac(null, null);
        });
        await server.register(BioIntegrationRoutes);
        await server.register(BioMediaRoutes);
        await server.register(FileRoutes);
        await server.register(BioBackofficeRoutes);
        await server.register(BioTenantRoutes);
        await server.ready();
    });

    afterEach(() => vi.restoreAllMocks());
    afterAll(async () => {
        await server.close();
        await db.dropAndClose();
        if (photoDir) await rm(photoDir, {recursive: true, force: true});
        vi.unstubAllEnvs();
    });

    it('returns 200 for a negative PAD result and restricts polling and verification', async () => {
        const provider = vi.spyOn(RenaperProvider.prototype, 'validateFacial').mockResolvedValue(rejectedPad);
        const headers = {'x-test-tenant': tenant};
        const submission = await server.inject({method: 'POST', url: path, payload: input, headers});
        expect(submission.statusCode, submission.body).toBe(200);
        const result = submission.json();
        expect(result).toMatchObject({status: 'COMPLETED', result: {valid: false, score: rejectedPad.score}});
        expect(provider).toHaveBeenCalledOnce();
        const poll = submission.headers.location.toString();
        expect((await server.inject({url: poll, headers})).json()).toEqual(result);
        expect((await server.inject({url: poll, headers: {'x-test-tenant': other}})).statusCode).toBe(404);
        const verify = path + '/' + result.transactionId + '/verify';
        expect((await server.inject({method: 'POST', url: verify, headers, payload: {documentNumber: input.documentNumber}})).statusCode).toBe(200);
        expect((await server.inject({method: 'POST', url: verify, headers, payload: {documentNumber: '999'}})).statusCode).toBe(404);

        const stored = await IdentityValidationModel.findOne({transactionId: result.transactionId}).lean().orFail();
        expect(stored.tenant.toString()).toBe(tenant);
        expect(stored.input).toBeUndefined();
        expect(stored.protectedInput).not.toContain(input.documentNumber);
        expect(await readFile(stored.photoRef)).not.toEqual(Buffer.from(photo, 'base64'));
        const search = await server.inject({
            method: 'POST', url: '/api/bio/backoffice/validations/search', headers, payload: {documentNumber: input.documentNumber},
        });
        expect(search.statusCode, search.body).toBe(200);
        expect(search.json().items[0].documentNumber).toBe(input.documentNumber);
        expect(search.json().items[0]).not.toHaveProperty('photoRef');
        const metrics = await server.inject({url: '/api/bio/backoffice/validations/metrics', headers});
        expect(metrics.json()).toMatchObject({byStatus: {COMPLETED: 1}, technicalSuccessRate: 1});
        const attempts = '/api/bio/backoffice/validations/' + stored._id + '/attempts';
        expect((await server.inject({url: attempts, headers})).json().items[0].status).toBe('SUCCESS');
        expect((await server.inject({url: attempts, headers: {'x-test-tenant': other}})).statusCode).toBe(404);
    });

    it('lists and previews the photos from both entry points through File', async () => {
        vi.spyOn(RenaperProvider.prototype, 'validateFacial').mockResolvedValue(matchingPhoto);
        const headers = {'x-test-tenant': tenant};
        for (const [url, payload] of [
            [path, input],
            [publicPath, {tenantId: tenant, input, privacyAccepted: true}],
        ] as const) {
            const submission = await server.inject({method: 'POST', url, headers, payload});
            expect(submission.statusCode, submission.body).toBe(200);
            const {transactionId} = submission.json();
            const stored = await IdentityValidationModel.findOne({transactionId}).lean().orFail();
            const page = await server.inject({url: '/api/file?search=' + transactionId, headers});
            expect(page.statusCode, page.body).toBe(200);
            const [file] = page.json().items;
            expect(file).toMatchObject({
                relativePath: stored.photoRef, mimetype: 'image/jpeg', extension: 'jpg',
                size: Buffer.from(photo, 'base64').length + 28, isPublic: false, tenant: {_id: tenant},
                url: expect.stringContaining('/api/file/identity-validation-photos/'),
            });
            const otherPage = await server.inject({url: '/api/file?search=' + transactionId, headers: {'x-test-tenant': other}});
            expect(otherPage.json().items).toEqual([]);
            const download = new URL(file.url, 'http://localhost').pathname;
            expect((await server.inject(download)).statusCode).toBe(401);
            expect((await server.inject({url: download, headers: {'x-test-tenant': other}})).statusCode).toBe(404);
            const preview = await server.inject({url: download, headers});
            expect(preview.statusCode, preview.body).toBe(200);
            expect(preview.headers['cache-control']).toBe('private, no-store');
            expect(preview.rawPayload).toEqual(Buffer.from(photo, 'base64'));

            await removePhoto(stored.photoRef);
            expect(await FileServiceFactory.instance.findOneBy('relativePath', stored.photoRef)).toBeNull();
            await expect(readFile(stored.photoRef)).rejects.toMatchObject({code: 'ENOENT'});
        }
    });

    it('removes the File record and bytes when saving the validation fails', async () => {
        const insert = vi.spyOn(repository, 'insertProtected').mockRejectedValueOnce(new Error('database paused'));
        await expect(scoped().service().submit(tenant, 'API', input)).rejects.toThrow('database paused');
        const {photoRef} = insert.mock.calls[0][0];
        expect(await FileServiceFactory.instance.findOneBy('relativePath', photoRef)).toBeNull();
        await expect(readFile(photoRef)).rejects.toMatchObject({code: 'ENOENT'});
    });

    it('cleans up an older Media photo when no validation references it', async () => {
        const transactionId = 'c070d514-fe12-4ccc-b1f2-dba36208b5bd';
        const ref = await storePhoto(Buffer.from(photo, 'base64'), transactionId, tenant);
        const past = new Date(Date.now() - 2 * 86_400_000);
        await utimes(ref, past, past);
        await sweepOrphanPhotos((id, ref) => repository.hasPhotoReference(id, ref));
        expect(await FileServiceFactory.instance.findOneBy('relativePath', ref)).toBeNull();
        await expect(readFile(ref)).rejects.toMatchObject({code: 'ENOENT'});
    });

    it('resolves a direct link only for an organization with public validation enabled', async () => {
        const url = publicPath + '/tenants/';
        const response = await server.inject({url: url + tenant});
        expect(response.statusCode).toBe(200);
        expect(response.headers['cache-control']).toBe('no-store');
        expect(response.json()).toEqual({_id: tenant, name: 'Activo'});
        for (const id of [other, disabled, '000000000000000000000000']) {
            expect((await server.inject({url: url + id})).statusCode).toBe(404);
        }
        expect((await server.inject({url: url + 'invalid'})).statusCode).toBe(400);
    });

    it('returns 202 for a pending retry and requires an additional capability for public polling', async () => {
        vi.spyOn(RenaperProvider.prototype, 'validateFacial')
            .mockRejectedValue(new RenaperError('authenticate', 'TIMEOUT', 'falló la conexión', true));
        const candidates = await server.inject({url: publicPath + '/tenants'});
        expect(candidates.json()).toEqual([{_id: tenant, name: 'Activo'}]);
        const submission = await server.inject({method: 'POST', url: publicPath, payload: {tenantId: tenant, input, privacyAccepted: true}});
        expect(submission.statusCode, submission.body).toBe(202);
        const response = submission.json();
        expect(response.status).toBe('PENDING');
        const url = publicPath + '/' + response.transactionId;
        expect((await server.inject({url})).statusCode).toBe(404);
        expect((await server.inject({url, headers: {'x-validation-token': response.consultationToken}})).json())
            .toEqual({status: 'PENDING', transactionId: response.transactionId});
        expect((await server.inject({method: 'POST', url: publicPath, payload: {tenantId: other, input, privacyAccepted: true}})).statusCode).toBe(403);
        expect((await server.inject({method: 'POST', url: publicPath, payload: {tenantId: tenant, input, privacyAccepted: false}})).statusCode).toBe(400);
        expect((await server.inject({method: 'POST', url: path, headers: {'x-test-tenant': disabled}, payload: input})).statusCode).toBe(403);
        expect((await server.inject({method: 'POST', url: path, headers: {'x-test-tenant': tenant}, payload: {...input, foto: 'AAAA'}})).statusCode).toBe(400);
        expect((await server.inject({method: 'POST', url: path, headers: {'x-test-tenant': tenant}, payload: {...input, tenant: other}})).statusCode).toBe(400);
    });

    it('logs HTTP failures and their causes without exposing the public submission', async () => {
        const logs: Record<string, unknown>[] = [];
        const loggingServer = Fastify({
            logger: {stream: {
                write(message: string) {
                    const log = JSON.parse(message);
                    if (['HTTP request failed', 'HTTP error response'].includes(log.msg)) logs.push(log);
                },
            }},
        });
        installHttpErrorLogging(loggingServer);
        loggingServer.setValidatorCompiler(() => () => true);
        loggingServer.get('/error-response', async (_request, reply) => reply.code(429).send({error: 'Demasiadas solicitudes'}));
        const provider = vi.spyOn(RenaperProvider.prototype, 'validateFacial');
        const key = process.env.BIO_DATA_KEY;
        const occupiedPath = join(photoDir, 'occupied');
        const request = {method: 'POST' as const, url: publicPath, payload: {tenantId: tenant, input, privacyAccepted: true}};

        try {
            await loggingServer.register(BioIntegrationRoutes);
            await writeFile(occupiedPath, '');
            vi.stubEnv('BIO_DATA_KEY', undefined);
            const withoutKey = await loggingServer.inject(request);

            vi.stubEnv('BIO_DATA_KEY', key);
            vi.stubEnv('DRAX_FILE_DIR', occupiedPath);
            DraxConfig.set(CommonConfig.FileDir, occupiedPath);
            const storageFailure = await loggingServer.inject(request);

            vi.spyOn(IdentityValidationService.prototype, 'submit').mockRejectedValueOnce(withErrorCause(
                new Error('Database write failed'), new Error(`Connection closed while saving ${input.documentNumber}`),
            ));
            const unexpectedFailure = await loggingServer.inject(request);
            const invalidRequest = await loggingServer.inject({...request, payload: {...request.payload, privacyAccepted: false}});
            const rateLimited = await loggingServer.inject('/error-response');

            for (const response of [withoutKey, storageFailure, unexpectedFailure]) {
                expect(response.statusCode).toBe(500);
                expect(response.json()).toEqual({error: 'No se pudo completar la solicitud'});
            }
            expect(invalidRequest.statusCode).toBe(400);
            expect(rateLimited.statusCode).toBe(429);
            expect(logs).toMatchObject([
                {
                    reqId: expect.any(String), method: 'POST', route: publicPath,
                    error: {type: 'BioPrivacyError', message: 'BIO_DATA_KEY must be 32 bytes encoded as hex', stack: expect.any(String)},
                },
                {route: publicPath, error: {code: 'ENOTDIR'}},
                {route: publicPath, error: {message: 'Database write failed', cause: {message: 'Connection closed while saving [REDACTED]'}}},
                {route: publicPath, error: {statusCode: 400, cause: {issues: [{path: ['privacyAccepted']}]}}},
                {route: '/error-response', statusCode: 429, error: {message: 'Demasiadas solicitudes'}},
            ]);
            const logged = JSON.stringify(logs);
            for (const value of [key, occupiedPath, input.documentNumber, input.foto]) expect(logged).not.toContain(value);
            expect(provider).not.toHaveBeenCalled();
        } finally {
            vi.stubEnv('BIO_DATA_KEY', key);
            vi.stubEnv('DRAX_FILE_DIR', photoDir);
            DraxConfig.set(CommonConfig.FileDir, photoDir);
            await loggingServer.close();
        }
    });

    it('correlates successful RENAPER authentication with the facial HTTP failure', async () => {
        const logs: string[] = [];
        vi.spyOn(console, 'info').mockImplementation(entry => {logs.push(entry);});
        vi.spyOn(console, 'error').mockImplementation(entry => {logs.push(entry);});
        const token = 'token-de-prueba';
        vi.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(Response.json({data: {token}}))
            .mockResolvedValueOnce(Response.json({data: {
                code: 'RNP-002', message: `No se pudo procesar ${input.documentNumber} ${input.name} ${input.foto} ${token}`,
            }}, {status: 400}));

        const response = await server.inject({method: 'POST', url: publicPath, payload: {tenantId: tenant, input, privacyAccepted: true}});
        const {transactionId, status} = response.json();
        expect(response.statusCode).toBe(200);
        expect(status).toBe('FAILED');
        const operationLogs = logs.map(entry => JSON.parse(entry))
            .filter(log => log.transactionId === transactionId && log.provider === 'RENAPER');
        const time = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
        expect(operationLogs).toMatchObject([
            {transactionId, attemptNumber: 1, time, stage: 'AUTHENTICATE', outcome: 'SUCCESS', httpStatus: 200},
            {transactionId, attemptNumber: 1, time, stage: 'VALIDATE_FACIAL', outcome: 'ERROR', httpStatus: 400,
                providerCode: 'RNP-002', providerMessage: 'No se pudo procesar [REDACTED] [REDACTED] [REDACTED] [REDACTED]', retryable: false},
        ]);
        const logged = JSON.stringify(operationLogs);
        for (const secret of [token, input.documentNumber, input.name, input.foto]) expect(logged).not.toContain(secret);
    });

    it.each([[80, true], [79, false]])('completes a direct RENAPER request with score %i and valid %s', async (score, valid) => {
        const fetchMock = vi.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(new Response('renaper-token'))
            .mockResolvedValueOnce(Response.json({data: {...matchingPhoto, score}}));
        const headers = {'x-test-tenant': tenant};
        const response = await server.inject({method: 'POST', url: path, headers, payload: input});

        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({status: 'COMPLETED', result: {valid, score}});
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(fetchMock.mock.calls[1][1]?.body).toBe(JSON.stringify({dni: input.documentNumber, sexo: input.gender, fotoBase64: photo}));
    });

    it('retains RENAPER field errors in the attempt and completes it without retrying', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(new Response('renaper-token'))
            .mockResolvedValueOnce(Response.json({mensaje: ['DNI inválido', 'Sexo inválido']}, {status: 412}));
        const validation = await scoped().service().submit(tenant, 'API', input);

        expect(validation).toMatchObject({status: 'FAILED', attemptCount: 1});
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(await ValidationAttemptModel.findOne({identityValidation: validation._id}).lean()).toMatchObject({
            stage: 'VALIDATE_FACIAL', status: 'PERMANENT_ERROR', httpStatus: 412, errorCode: 'INVALID_FIELDS',
            errorMessage: expect.stringContaining('DNI inválido, Sexo inválido'),
        });
    });

    it('does not send the photo if the approval threshold is missing', async () => {
        vi.stubEnv('RENAPER_MIN_SCORE', '');
        const fetchMock = vi.spyOn(globalThis, 'fetch');
        try {
            const validation = await scoped().service().submit(tenant, 'API', input);
            expect(validation.status).toBe('FAILED');
            expect(fetchMock).not.toHaveBeenCalled();
            expect(await ValidationAttemptModel.findOne({identityValidation: validation._id}).lean()).toMatchObject({
                stage: 'VALIDATE_FACIAL', status: 'PERMANENT_ERROR', errorCode: 'INVALID_CONFIGURATION',
            });
        } finally {
            vi.stubEnv('RENAPER_MIN_SCORE', '80');
        }
    });

    it('completes a simulated validation without credentials or contacting RENAPER', async () => {
        const keys = ['RENAPER_USERNAME', 'RENAPER_PASSWORD', 'RENAPER_AUTH_URL', 'RENAPER_FACIAL_VALIDATION_URL',
            'RENAPER_MIN_SCORE', 'RENAPER_PAD_PASS'];
        const original = keys.map(key => [key, process.env[key]] as const);
        vi.stubEnv('RENAPER_SIMULATED', 'true');
        for (const key of keys) vi.stubEnv(key, undefined);
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected HTTP request'));
        const log = vi.spyOn(console, 'info');
        try {
            const headers = {'x-test-tenant': tenant};
            const response = await server.inject({method: 'POST', url: path, headers, payload: input});

            expect(response.statusCode).toBe(200);
            const {transactionId, status, result} = response.json();
            expect({status, result}).toEqual({status: 'COMPLETED', result: {valid: true, score: 98}});
            expect(fetchMock).not.toHaveBeenCalled();
            expect(log).toHaveBeenCalledWith(expect.stringContaining('"event":"renaper_simulated"'));
            const validation = await scoped().service().findTransaction({tenant, transactionId});
            expect(await ValidationAttemptModel.findOne({identityValidation: validation._id}).lean()).toMatchObject({
                attemptNumber: 1, status: 'SUCCESS',
            });
        } finally {
            vi.stubEnv('RENAPER_SIMULATED', undefined);
            for (const [key, value] of original) vi.stubEnv(key, value);
        }
    });

    it('survives a service restart, respects Retry-After and lets only one worker acquire a due retry', async () => {
        const provider = vi.spyOn(RenaperProvider.prototype, 'validateFacial')
            .mockRejectedValueOnce(new RenaperError('authenticate', 'TIMEOUT', 'falló la conexión', true))
            .mockRejectedValueOnce(new RenaperError('validateFacial', 'HTTP_ERROR', 'HTTP 429', true, 429, 6000))
            .mockResolvedValueOnce(matchingPhoto);
        const timeline = scoped();
        const initial = await timeline.service().submit(tenant, 'API', input);
        const scope = {tenant, transactionId: initial.transactionId};
        expect(initial.attemptCount).toBe(1);
        timeline.advance(2);
        await Promise.all([timeline.service().process(scope), timeline.service().process(scope)]);
        timeline.advance(5);
        await timeline.service().process(scope);
        expect(provider).toHaveBeenCalledTimes(2);
        timeline.advance(1);
        await Promise.all([timeline.service().process(scope), timeline.service().process(scope)]);
        const final = await timeline.service().findTransaction(scope);
        expect(final).toMatchObject({status: 'COMPLETED', attemptCount: 3, result: {valid: true, score: 98}});
        expect(await ValidationAttemptModel.find({identityValidation: final._id}).sort('attemptNumber').lean())
            .toMatchObject([{stage: 'AUTHENTICATE', status: 'RETRYABLE_ERROR'}, {stage: 'VALIDATE_FACIAL', httpStatus: 429}, {status: 'SUCCESS'}]);
    });

    it('recovers an interrupted audit write without redoing a validation with a committed outcome', async () => {
        const provider = vi.spyOn(RenaperProvider.prototype, 'validateFacial').mockResolvedValue({...matchingPhoto, score: 80});
        const logged = vi.spyOn(console, 'error');
        vi.spyOn(ValidationAttemptServiceFactory.instance, 'finish').mockRejectedValueOnce(new Error('database paused'));
        const timeline = scoped();
        const created = await timeline.service().submit(tenant, 'API', input);
        expect(created).toMatchObject({status: 'COMPLETED', attemptCompletion: {attemptNumber: 1}});
        const scope = {tenant, transactionId: created.transactionId};
        await timeline.service().settlePendingAttempt(scope);
        expect((await timeline.service().findTransaction(scope)).attemptCompletion).toBeUndefined();
        expect(await ValidationAttemptModel.findOne({identityValidation: created._id}).lean()).toMatchObject({status: 'SUCCESS'});
        expect(provider).toHaveBeenCalledOnce();
        expect(logged).toHaveBeenCalledWith(expect.stringContaining('database paused'));
    });

    it('returns 202 while an immediate attempt is running and supports public polling to a result', async () => {
        const result = pending<FacialValidationResult>();
        const entered = pending<void>();
        vi.stubEnv('BIO_HTTP_BUDGET_MS', '80');
        vi.spyOn(RenaperProvider.prototype, 'validateFacial')
            .mockImplementationOnce(() => {entered.resolve(); return result.promise;});
        try {
            const pendingRequest = server.inject({method: 'POST', url: publicPath, payload: {tenantId: tenant, input, privacyAccepted: true}});
            await entered.promise;
            const response = await pendingRequest;
            expect(response.statusCode).toBe(202);
            const body = response.json();
            expect(body.status).toBe('PROCESSING');
            result.resolve({...matchingPhoto, score: 91});
            const url = publicPath + '/' + body.transactionId;
            await vi.waitFor(async () => {
                const poll = await server.inject({url, headers: {'x-validation-token': body.consultationToken}});
                expect(poll.json()).toEqual({transactionId: body.transactionId, status: 'COMPLETED', valid: true});
            });
        } finally {
            result.resolve({...matchingPhoto, score: 91});
            delete process.env.BIO_HTTP_BUDGET_MS;
        }
    });

    it('recovers an expired lease and rejects a result from the previous worker', async () => {
        const provider = vi.spyOn(RenaperProvider.prototype, 'validateFacial')
            .mockRejectedValueOnce(new RenaperError('authenticate', 'HTTP_ERROR', 'HTTP 503', true));
        const timeline = scoped();
        const created = await timeline.service().submit(tenant, 'API', input);
        const scope = {tenant, transactionId: created.transactionId};
        timeline.advance(2);
        const oldProvider = pending<FacialValidationResult>();
        const entered = pending<void>();
        provider.mockImplementationOnce(() => {entered.resolve(); return oldProvider.promise;})
            .mockResolvedValueOnce(rejectedPad);
        const oldWorker = timeline.service().process(scope);
        await entered.promise;
        timeline.advance(60);
        await timeline.service().process(scope);
        oldProvider.resolve(matchingPhoto);
        await oldWorker;
        const final = await timeline.service().findTransaction(scope);
        expect(final).toMatchObject({status: 'COMPLETED', result: {valid: false}, attemptCount: 3});
        expect(await ValidationAttemptModel.find({identityValidation: final._id}).sort('attemptNumber').lean())
            .toMatchObject([{status: 'RETRYABLE_ERROR'}, {status: 'RETRYABLE_ERROR', errorCode: 'INTERRUPTED'}, {status: 'SUCCESS'}]);
    });

    it('expires pending jobs even while their tenant is disabled, and persists permanent errors', async () => {
        const provider = vi.spyOn(RenaperProvider.prototype, 'validateFacial')
            .mockRejectedValueOnce(new RenaperError('validateFacial', 'BAD_INPUT', 'HTTP 422', false, 422))
            .mockRejectedValueOnce(new RenaperError('validateFacial', 'HTTP_ERROR', 'HTTP 503', true));
        const timeline = scoped();
        const service = timeline.service();
        expect((await service.submit(other, 'API', input)).status).toBe('FAILED');
        const created = await service.submit(other, 'API', input);
        const scope = {tenant: other, transactionId: created.transactionId};
        await TenantModel.updateOne({_id: other}, {$set: {'custom.identityValidation.enabled': false}});
        try {
            timeline.advance(30);
            await service.process(scope);
            expect((await service.findTransaction(scope)).status).toBe('PENDING');
            timeline.advance(100);
            await service.process(scope);
            expect((await service.findTransaction(scope)).status).toBe('EXPIRED');
            expect(provider).toHaveBeenCalledTimes(2);
        } finally {
            await TenantModel.updateOne({_id: other}, {$set: {'custom.identityValidation.enabled': true}});
        }
    });

    it('signs and retries webhooks independently and reuses the event ID under concurrency', async () => {
        const provider = vi.spyOn(RenaperProvider.prototype, 'validateFacial').mockResolvedValue(matchingPhoto);
        const timeline = scoped();
        const created = await timeline.service().submit(tenant, 'WEB', input);
        expect(created.webhookStatus).toBe('PENDING');
        const scope = {tenant, transactionId: created.transactionId};
        const receiver = vi.fn<typeof import('../../../src/modules/bio/services/IdentityValidationWebhookService.js').deliverWebhook>()
            .mockResolvedValueOnce({status: 503}).mockResolvedValueOnce({status: 204});
        const worker = new IdentityValidationWebhookService(repository, receiver, timeline.clock);
        await Promise.all([worker.process(scope), worker.process(scope)]);
        expect(receiver).toHaveBeenCalledOnce();
        timeline.advance(1);
        await Promise.all([worker.process(scope), worker.process(scope)]);
        expect(receiver).toHaveBeenCalledTimes(2);
        expect(provider).toHaveBeenCalledOnce();
        const [, body, headers] = receiver.mock.calls[0];
        expect(headers['x-bio-signature']).toBe('sha256=' + signWebhook(process.env[signingRef], headers['x-bio-timestamp'], body));
        expect(receiver.mock.calls[1][2]['x-bio-event-id']).toBe(headers['x-bio-event-id']);
        expect(JSON.parse(body)).toMatchObject({event: 'identity.validation.completed', source: 'WEB', result: {valid: true}});
        expect(body).not.toContain(input.documentNumber);
        expect(await timeline.service().findTransaction(scope)).toMatchObject({status: 'COMPLETED', webhookStatus: 'DELIVERED', webhookAttempts: 2});

        const expires = await timeline.service().submit(tenant, 'WEB', input);
        timeline.advance(31);
        await worker.process({tenant, transactionId: expires.transactionId});
        expect((await timeline.service().findTransaction({tenant, transactionId: expires.transactionId})).webhookStatus).toBe('FAILED');
        expect(receiver).toHaveBeenCalledTimes(2);
    });

    it('rejects insecure webhook destinations and settings preserve other tenant custom values', async () => {
        expect(publicIPv4('127.0.0.1')).toBe(false);
        expect(publicIPv4('169.254.169.254')).toBe(false);
        expect(publicIPv4('8.8.8.8')).toBe(true);
        expect(() => webhookUrl('http://receiver.company.org')).toThrow();
        expect(() => webhookUrl('https://localhost')).toThrow();
        const url = '/api/tenants/' + tenant + '/identity-validation';
        const headers = {'x-test-tenant': tenant};
        const configuration = (await server.inject({url, headers})).json();
        const rejected = await server.inject({method: 'PUT', url, headers, payload: {...configuration, webhookUrl: 'https://localhost'}});
        expect(rejected.statusCode).toBe(400);
        const accepted = await server.inject({method: 'PUT', url, headers, payload: {...configuration, retryIntervalSeconds: 4}});
        expect(accepted.statusCode, accepted.body).toBe(200);
        const stored = await TenantModel.findById(tenant).lean().orFail();
        expect(stored.custom).toMatchObject({preserve: true, identityValidation: {retryIntervalSeconds: 4}});
        expect((await server.inject({url, headers: {'x-test-tenant': other}})).statusCode).toBe(404);
    });

    it('creates and lists the nested configuration through the Drax tenant CRUD', async () => {
        const headers = {'x-test-tenant': tenant};
        const name = 'Nuevo tenant con Bio';
        const response = await server.inject({method: 'POST', url: '/api/tenants', headers, payload: {
            name, custom: {otherModule: true, identityValidation: {enabled: true, retryIntervalSeconds: 600}},
        }});
        expect(response.statusCode, response.body).toBe(200);
        const expected = {name, custom: {otherModule: true, identityValidation: {
            enabled: true, publicValidationEnabled: false, retryIntervalSeconds: 600, retryTimeoutSeconds: 86400,
        }}};
        expect(response.json()).toMatchObject(expected);
        const list = await server.inject({url: '/api/tenants', headers});
        expect(list.statusCode, list.body).toBe(200);
        expect(list.json().items.find(item => item._id === response.json()._id)).toMatchObject(expected);
        const invalid = await server.inject({method: 'POST', url: '/api/tenants', headers, payload: {
            name: 'Tenant con webhook sin ID', custom: {identityValidation: {webhookUrl: 'https://receiver.company.org/bio'}},
        }});
        expect(invalid.statusCode).toBe(400);
    });

    it('saves tenant configuration together with its name and retains other custom settings', async () => {
        const url = '/api/tenants/' + tenant;
        const headers = {'x-test-tenant': tenant};
        const name = 'Activo actualizado';
        const config = {enabled: true, publicValidationEnabled: true, retryIntervalSeconds: 120,
            webhookUrl: 'https://receiver.company.org/bio', webhookSecretRef: signingRef};

        const update = await server.inject({method: 'PUT', url, headers, payload: {
            name, custom: {preserve: false, identityValidation: config},
        }});
        expect(update.statusCode, update.body).toBe(200);
        expect(update.json()).toMatchObject({name, custom: {preserve: true, identityValidation: config}});
        const attempt = (newConfig: object, headers: Record<string, string>) => server.inject({
            method: 'PUT', url, headers, payload: {name, custom: {identityValidation: newConfig}},
        });
        expect((await attempt({...config, webhookUrl: 'https://localhost'}, headers)).statusCode).toBe(400);
        expect((await attempt({...config, webhookSecretRef: 'BIO_WEBHOOK_SECRET_UNRELATED'}, headers)).statusCode).toBe(400);
        expect((await attempt({...config, retryIntervalSeconds: 0}, headers)).statusCode).toBe(400);
        expect((await attempt(config, {'x-test-tenant': other})).statusCode).toBe(404);

        const updateOther = await server.inject({method: 'PUT', url, headers, payload: {name, custom: {newSetting: true}}});
        expect(updateOther.statusCode, updateOther.body).toBe(200);
        expect(updateOther.json()).toMatchObject({custom: {preserve: true, newSetting: true, identityValidation: config}});

        const {webhookSecretRef, ...formConfig} = config;
        const withoutReference = await attempt(formConfig, headers);
        expect(withoutReference.statusCode, withoutReference.body).toBe(200);
        expect(withoutReference.json()).toMatchObject({custom: {identityValidation: {webhookSecretRef}}});

        const clear = await attempt({...config, webhookUrl: '', webhookSecretRef: ' '}, headers);
        expect(clear.statusCode, clear.body).toBe(200);
        expect(clear.json()).toMatchObject({custom: {identityValidation: {webhookUrl: null, webhookSecretRef: null}}});
    });
    it('generates and rotates a scoped webhook key without exposing it in tenant settings', async () => {
        const organization = await TenantModel.create({name: 'Organización con clave administrada'});
        const tenantId = organization._id.toString();
        const headers = {'x-test-tenant': tenantId};
        const tenantUrl = '/api/tenants/' + tenantId;
        const url = tenantUrl + '/identity-validation/webhook-key';
        const webhookUrl = 'https://receiver.company.org/bio';

        const updated = await server.inject({method: 'PUT', url: tenantUrl, headers, payload: {
            name: organization.name, custom: {identityValidation: {enabled: true, webhookUrl}},
        }});
        expect(updated.statusCode, updated.body).toBe(200);
        expect((await server.inject({url, headers})).json()).toEqual({configured: false, version: null});
        const generate = (version: string | null, scope = headers) =>
            server.inject({method: 'POST', url, headers: scope, payload: {version}});
        expect((await generate(null, {'x-test-tenant': other})).statusCode).toBe(404);

        const results = await Promise.all([generate(null), generate(null)]);
        expect(results.map(result => result.statusCode).sort()).toEqual([200, 409]);
        const success = results.find(result => result.statusCode === 200)!;
        const first = success.json();
        expect(success.headers['cache-control']).toBe('no-store');
        expect(first.secret).toMatch(/^[a-f0-9]{64}$/);
        expect((await server.inject({url, headers})).json()).toEqual({configured: true, version: first.version});
        const stored = await TenantWebhookKeyModel.findById(tenantId).lean();
        expect(stored?.encryptedKey).toBeTruthy();
        expect(stored?.encryptedKey).not.toContain(first.secret);
        for (const settingsUrl of [tenantUrl, tenantUrl + '/identity-validation', '/api/tenants']) {
            const response = await server.inject({url: settingsUrl, headers});
            expect(response.statusCode).toBe(200);
            expect(response.body).not.toContain(first.secret);
            expect(response.body).not.toContain(stored!.encryptedKey);
        }

        vi.spyOn(RenaperProvider.prototype, 'validateFacial').mockResolvedValue(matchingPhoto);
        const timeline = scoped();
        const created = await timeline.service().submit(tenantId, 'API', input);
        expect(created.webhookStatus).toBe('PENDING');
        const rotation = await generate(first.version);
        expect(rotation.statusCode).toBe(200);
        const next = rotation.json();
        expect(next.secret).not.toBe(first.secret);
        expect((await generate(first.version)).statusCode).toBe(409);
        const receiver = vi.fn<typeof import('../../../src/modules/bio/services/IdentityValidationWebhookService.js').deliverWebhook>()
            .mockResolvedValue({status: 204});
        const worker = new IdentityValidationWebhookService(repository, receiver, timeline.clock);
        await worker.process({tenant: tenantId, transactionId: created.transactionId});
        expect(receiver).toHaveBeenCalledOnce();
        const [target, body, signatureHeaders] = receiver.mock.calls[0];
        expect(target.href).toBe(webhookUrl);
        const signature = 'sha256=' + signWebhook(next.secret, signatureHeaders['x-bio-timestamp'], body);
        expect(signatureHeaders['x-bio-signature']).toBe(signature);
    });

    it('limits public traffic per client and supplies a retry delay', async () => {
        let code = 0;
        for (let i = 0; i < 31; i++) {
            const response = await server.inject({url: publicPath + '/tenants', remoteAddress: '192.0.2.9'});
            code = response.statusCode;
            if (code === 429) {
                expect(response.headers['retry-after']).toEqual('60');
                break;
            }
        }
        expect(code).toBe(429);
    });

    it('issues private invitations and accepts only one submission for the same transaction', async () => {
        const provider = vi.spyOn(RenaperProvider.prototype, 'validateFacial').mockResolvedValue(rejectedPad);
        const headers = {'x-test-tenant': other};
        const create = {method: 'POST' as const, url: path + '/invitations', payload: {includeQr: true}};
        expect((await server.inject(create)).statusCode).toBeGreaterThanOrEqual(400);
        expect((await server.inject({...create, headers: {'x-test-tenant': disabled}})).statusCode).toBe(403);
        expect((await server.inject({url: publicPath + '/tenants/' + other})).statusCode).toBe(404);
        const created = await server.inject({...create, headers});
        expect(created.statusCode, created.body).toBe(201);
        const {transactionId, validationUrl, qrCodeDataUrl} = created.json();
        const statusUrl = path + '/by-transaction/' + transactionId;
        const publicUrl = publicPath + '/invitations/' + transactionId;
        const url = new URL(validationUrl);
        const capability = {'x-validation-token': url.hash.slice(1)};
        expect(url.pathname).toBe('/portal/validar-identidad/transaccion/' + transactionId);
        expect(qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);
        expect(created.headers.location).toBe(statusUrl);
        expect(created.json()).toMatchObject({status: 'WAITING_SUBMISSION'});
        expect((await server.inject({url: statusUrl, headers})).json()).toMatchObject({validationUrl});
        expect((await server.inject({url: statusUrl, headers: {'x-test-tenant': tenant}})).statusCode).toBe(404);
        expect((await server.inject({url: publicUrl})).statusCode).toBe(404);
        expect((await server.inject({url: publicUrl, headers: capability})).json()).toMatchObject({
            tenantName: 'Privado', status: 'WAITING_SUBMISSION',
        });
        expect((await server.inject({url: publicPath + '/' + transactionId, headers: capability})).statusCode).toBe(404);
        expect(provider).not.toHaveBeenCalled();

        const redeem = {method: 'POST' as const, url: publicUrl, headers: capability, payload: {input, privacyAccepted: true}};
        const submissions = await Promise.all([server.inject(redeem), server.inject(redeem)]);
        for (const submission of submissions) {
            expect([200, 202]).toContain(submission.statusCode);
            expect(submission.json()).toMatchObject({transactionId});
        }
        const status = (await server.inject({url: statusUrl, headers})).json();
        expect(status).toMatchObject({status: 'COMPLETED', result: {valid: false}});
        expect(status.validationUrl).toBeUndefined();
        expect(provider).toHaveBeenCalledOnce();
        expect(await ValidationAttemptModel.countDocuments({identityValidation: (
            await IdentityValidationModel.findOne({transactionId}).orFail()
        )._id})).toBe(1);
        const reopened = (await server.inject({url: publicUrl, headers: capability})).json();
        expect(reopened).toMatchObject({status: 'COMPLETED', valid: false});
        expect((await server.inject({url: publicUrl, headers: {'x-validation-token': reopened.consultationToken}})).statusCode).toBe(404);
        expect((await server.inject({url: publicPath + '/' + transactionId, headers: {
            'x-validation-token': reopened.consultationToken,
        }})).json()).toMatchObject({status: 'COMPLETED', valid: false});
    });

    it('expires unused invitations and sends results to the override or the general webhook', async () => {
        const provider = vi.spyOn(RenaperProvider.prototype, 'validateFacial').mockResolvedValue(matchingPhoto);
        const custom = 'https://receiver.company.org/special';
        const create = {method: 'POST' as const, url: path + '/invitations'};
        expect((await server.inject({...create, headers: {'x-test-tenant': other}, payload: {webhookUrl: custom}})).statusCode).toBe(400);
        expect((await server.inject({...create, headers: {'x-test-tenant': tenant}, payload: {webhookUrl: 'https://localhost'}})).statusCode).toBe(400);
        const organization = await TenantModel.create({name: 'Webhook personalizado'});
        const tenantId = organization._id.toString();
        const ref = 'BIO_WEBHOOK_SECRET_' + tenantId.toUpperCase();
        vi.stubEnv(ref, 'a-mocked-custom-webhook-secret-with-32-bytes');
        const settings = '/api/tenants/' + tenantId + '/identity-validation';
        const headers = {'x-test-tenant': tenantId};
        const config = {enabled: true, retryTimeoutSeconds: 120, webhookSecretRef: ref};
        expect((await server.inject({method: 'PUT', url: settings, headers, payload: config})).statusCode).toBe(200);
        const created = await server.inject({...create, headers, payload: {webhookUrl: custom}});
        expect(created.statusCode, created.body).toBe(201);
        expect(created.json().qrCodeDataUrl).toBeUndefined();
        const scope = {tenant: tenantId, transactionId: created.json().transactionId};
        const timeline = scoped();
        const service = timeline.service();
        await service.process(scope);
        expect(provider).not.toHaveBeenCalled();
        expect((await service.submitInvitation(scope, input)).expiresAt.getTime()).toBe(timeline.clock().getTime() + 120_000);
        const receiver = vi.fn<typeof import('../../../src/modules/bio/services/IdentityValidationWebhookService.js').deliverWebhook>()
            .mockResolvedValue({status: 204});
        const worker = new IdentityValidationWebhookService(repository, receiver, timeline.clock);
        await worker.process(scope);
        expect(receiver.mock.calls[0][0].href).toBe(custom);
        expect(JSON.parse(receiver.mock.calls[0][1])).toMatchObject({transactionId: scope.transactionId, result: {valid: true}});
        const fallback = 'https://receiver.company.org/bio';
        expect((await server.inject({method: 'PUT', url: settings, headers, payload: {...config, webhookUrl: fallback}})).statusCode).toBe(200);
        const general = await service.createInvitation(tenantId);
        const generalScope = {tenant: tenantId, transactionId: general.transaction.transactionId};
        timeline.advance(86_401);
        expect((await repository.jobs('expiry', timeline.clock(), 1000)).some(item => item.transactionId === generalScope.transactionId)).toBe(true);
        await service.process(generalScope);
        await worker.process(generalScope);
        expect(await service.findTransaction(generalScope)).toMatchObject({status: 'EXPIRED', attemptCount: 0, webhookStatus: 'DELIVERED'});
        expect(receiver.mock.calls[1][0].href).toBe(fallback);
        expect(JSON.parse(receiver.mock.calls[1][1])).toMatchObject({transactionId: generalScope.transactionId, status: 'EXPIRED'});
        expect(provider).toHaveBeenCalledOnce();
    });

});
