import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {RenaperProvider, type FacialValidationInput} from '../../../src/modules/bio/provider/RenaperProvider.js';

const authUrl = 'https://renaper.example.test/token';
const validationUrl = 'https://renaper.example.test/validacion';
const username = 'operador+pruebas@example.test';
const password = 'clave&más=un+espacio %';
const input: FacialValidationInput = {
    dni: '00123456',
    sexo: 'F',
    fotoBase64: '/9j/2Q==',
};
const cotejo = {score: 0.97, mensaje: 'SuccessProbing - PAD: POSITIVO'};

describe('RenaperProvider', () => {
    const fetchMock = vi.fn<typeof fetch>();

    beforeEach(() => {
        vi.stubEnv('RENAPER_USERNAME', username);
        vi.stubEnv('RENAPER_PASSWORD', password);
        vi.stubEnv('RENAPER_AUTH_URL', authUrl);
        vi.stubEnv('RENAPER_FACIAL_VALIDATION_URL', validationUrl);
        vi.stubEnv('RENAPER_TIMEOUT_MS', undefined);
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        fetchMock.mockReset();
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('autentica con un formulario y envía la validación con un token Bearer', async () => {
        const timeout = vi.spyOn(AbortSignal, 'timeout');
        const result = {
            ...cotejo,
            pad_codigo_error: 0,
            detalle: 'Cotejo completado',
        };
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({data: {token: 'token-de-prueba'}})));
        fetchMock.mockResolvedValueOnce(Response.json(JSON.stringify({data: {...result, score: '0.97'}})));

        await expect(new RenaperProvider().validateFacial(input)).resolves.toEqual(result);

        expect(fetchMock).toHaveBeenCalledTimes(2);
        const [authRequestUrl, authRequest] = fetchMock.mock.calls[0];
        expect(authRequestUrl).toBe(authUrl);
        expect(authRequest).toMatchObject({
            method: 'POST',
            headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        });
        expect(authRequest?.body).toBeInstanceOf(URLSearchParams);
        expect(authRequest?.body?.toString())
            .toBe('username=operador%2Bpruebas%40example.test&password=clave%26m%C3%A1s%3Dun%2Bespacio+%25');

        const [validationRequestUrl, validationRequest] = fetchMock.mock.calls[1];
        expect(validationRequestUrl).toBe(validationUrl);
        expect(validationRequest).toMatchObject({
            method: 'POST',
            headers: {
                Authorization: 'Bearer token-de-prueba',
                Accept: 'application/json',
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(input),
        });
        expect(authRequest?.signal).toBeInstanceOf(AbortSignal);
        expect(validationRequest?.signal).toBeInstanceOf(AbortSignal);
        expect(validationRequest?.signal).not.toBe(authRequest?.signal);
        expect(timeout.mock.calls).toEqual([[10_000], [10_000]]);
    });

    it('preserva un score de 0 y solicita otro token en cada llamada', async () => {
        const info = vi.spyOn(console, 'info').mockImplementation(() => {});
        const provider = new RenaperProvider();
        const rejected = {score: 0, mensaje: 'SuccessProbing - PAD: NEGATIVO'};
        fetchMock.mockResolvedValueOnce(Response.json({token: 'primer-token'}));
        fetchMock.mockResolvedValueOnce(Response.json(rejected));
        fetchMock.mockResolvedValueOnce(new Response('  segundo-token\n'));
        fetchMock.mockResolvedValueOnce(Response.json({...rejected, data: null}));

        await expect(provider.validateFacial(input)).resolves.toEqual(rejected);
        await expect(provider.validateFacial(input)).resolves.toMatchObject(rejected);
        expect(fetchMock).toHaveBeenCalledTimes(4);
        expect(new Headers(fetchMock.mock.calls[1][1]?.headers).get('Authorization')).toBe('Bearer primer-token');
        expect(new Headers(fetchMock.mock.calls[3][1]?.headers).get('Authorization')).toBe('Bearer segundo-token');
        expect(JSON.parse(info.mock.calls[1][0])).toMatchObject({
            stage: 'VALIDATE_FACIAL', outcome: 'SUCCESS', httpStatus: 200, score: 0, providerMessage: rejected.mensaje,
        });
    });

    it('informa el fallo HTTP de autenticación y frena el flujo', async () => {
        const info = vi.spyOn(console, 'info').mockImplementation(() => {});
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
        fetchMock.mockResolvedValueOnce(Response.json({
            data: {code: 'AUTH_DENIED', message: `${username} ${password}`},
        }, {status: 401}));

        await expect(new RenaperProvider().validateFacial(input))
            .rejects.toThrow(/^RENAPER authenticate HTTP 401 \(AUTH_DENIED\)$/);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(info).not.toHaveBeenCalled();
        expect(errors).toHaveBeenCalledTimes(1);
        expect(JSON.parse(errors.mock.calls[0][0])).toMatchObject({
            stage: 'AUTHENTICATE', outcome: 'ERROR', httpStatus: 401, providerCode: 'AUTH_DENIED',
            providerMessage: '[REDACTED] [REDACTED]', retryable: false,
        });
    });

    it('rechaza una autenticación exitosa sin un token utilizable', async () => {
        fetchMock.mockResolvedValueOnce(Response.json({token: '   ', data: {token: ''}}));

        await expect(new RenaperProvider().getToken())
            .rejects.toMatchObject({message: 'RENAPER authenticate no devolvió un token válido', stage: 'AUTHENTICATE'});
    });

    it('clasifica el HTTP 401 del cotejo como autenticación rechazada', async () => {
        fetchMock.mockResolvedValueOnce(new Response('token-de-prueba'));
        fetchMock.mockResolvedValueOnce(new Response('Token rechazado', {status: 401}));

        await expect(new RenaperProvider().validateFacial(input)).rejects.toMatchObject({
            stage: 'VALIDATE_FACIAL', errorCode: 'AUTH_REJECTED', httpStatus: 401, retryable: false,
        });
    });

    it.each([
        [new Response('DNI inválido', {status: 412}), 'DNI inválido'],
        [Response.json({data: {mensaje: ['DNI inválido', 'Sexo inválido']}}, {status: 412}), ['DNI inválido', 'Sexo inválido']],
    ])('conserva el mensaje HTTP 412 como string o array', async (reply, providerMessage) => {
        fetchMock.mockResolvedValueOnce(Response.json({token: 'token-de-prueba'}));
        fetchMock.mockResolvedValueOnce(reply);

        await expect(new RenaperProvider().validateFacial(input)).rejects.toMatchObject({
            errorCode: 'INVALID_FIELDS', httpStatus: 412, retryable: false, providerDetails: {providerMessage},
        });
    });

    it('aplica el límite de 2 MiB a la foto decodificada antes de autenticar', async () => {
        const max = 2 * 1024 * 1024;
        const provider = new RenaperProvider();
        const foto = (size: number) => Buffer.alloc(size).toString('base64');
        await expect(provider.validateFacial({...input, fotoBase64: foto(max + 1)}))
            .rejects.toMatchObject({errorCode: 'INVALID_INPUT'});
        expect(fetchMock).not.toHaveBeenCalled();
        fetchMock.mockResolvedValueOnce(new Response('token-de-prueba'));
        fetchMock.mockResolvedValueOnce(Response.json(cotejo));
        await expect(provider.validateFacial({...input, fotoBase64: foto(max)})).resolves.toEqual(cotejo);
    });

    it('informa el fallo HTTP de validación con el código del servicio', async () => {
        fetchMock.mockResolvedValueOnce(Response.json({token: 'token-de-prueba'}));
        fetchMock.mockResolvedValueOnce(Response.json({code: 50301}, {status: 503}));

        await expect(new RenaperProvider().validateFacial(input))
            .rejects.toThrow(/^RENAPER validateFacial HTTP 503 \(50301\)$/);
    });

    it('omite un código HTTP que repite un dato de la solicitud', async () => {
        fetchMock.mockResolvedValueOnce(Response.json({token: 'token-de-prueba'}));
        fetchMock.mockResolvedValueOnce(Response.json({code: input.dni, ...input}, {status: 400}));

        await expect(new RenaperProvider().validateFacial(input)).rejects.toThrow(/^RENAPER validateFacial HTTP 400$/);
    });

    it('conserva el estado HTTP cuando el cuerpo del error no es JSON', async () => {
        fetchMock.mockResolvedValueOnce(new Response('<html>Servicio no disponible</html>', {status: 502}));

        await expect(new RenaperProvider().getToken()).rejects.toMatchObject({
            message: 'RENAPER authenticate HTTP 502', httpStatus: 502, retryable: true, cause: expect.any(SyntaxError),
        });
    });

    it('conserva el error de red como causa del fallo de RENAPER', async () => {
        const cause = new Error('Connection refused');
        fetchMock.mockRejectedValueOnce(cause);

        await expect(new RenaperProvider().getToken()).rejects.toMatchObject({errorCode: 'NETWORK_ERROR', cause});
    });

    it('rechaza un JSON inválido sin incluir el cuerpo de la respuesta en el error', async () => {
        fetchMock.mockResolvedValueOnce(Response.json({token: 'token-de-prueba'}));
        fetchMock.mockResolvedValueOnce(new Response(`${input.dni} ${input.fotoBase64}`));

        await expect(new RenaperProvider().validateFacial(input))
            .rejects.toThrow(/^RENAPER validateFacial devolvió JSON inválido$/);
    });

    it.each([{score: 0}, {...cotejo, score: ''}, {...cotejo, score: true}])('rechaza una respuesta sin score o mensaje utilizable (%j)', async (body) => {
        fetchMock.mockResolvedValueOnce(Response.json({token: 'token-de-prueba'}));
        fetchMock.mockResolvedValueOnce(Response.json({data: body}));

        await expect(new RenaperProvider().validateFacial(input))
            .rejects.toThrow('RENAPER validateFacial devolvió un resultado con formato inválido');
    });

    it('aplica el timeout configurado mientras lee el cuerpo de la validación', async () => {
        vi.stubEnv('RENAPER_TIMEOUT_MS', '15');
        const controller = new AbortController();
        const timeout = vi.spyOn(AbortSignal, 'timeout')
            .mockReturnValueOnce(new AbortController().signal)
            .mockReturnValueOnce(controller.signal);
        const response = Response.json(cotejo);
        vi.spyOn(response, 'text').mockImplementationOnce(async () => {
            controller.abort();
            throw controller.signal.reason;
        });
        fetchMock.mockResolvedValueOnce(Response.json({token: 'token-de-prueba'}));
        fetchMock.mockResolvedValueOnce(response);

        await expect(new RenaperProvider().validateFacial(input))
            .rejects.toThrow('RENAPER validateFacial superó el tiempo de espera');
        expect(timeout.mock.calls).toEqual([[15], [15]]);
        expect(fetchMock.mock.calls[1][1]?.signal).toBe(controller.signal);
    });

    it.each([
        ['RENAPER_USERNAME', undefined],
        ['RENAPER_PASSWORD', '   '],
        ['RENAPER_AUTH_URL', undefined],
        ['RENAPER_FACIAL_VALIDATION_URL', 'file:///privado'],
        ['RENAPER_TIMEOUT_MS', '0'],
        ['RENAPER_TIMEOUT_MS', 'invalido'],
    ])('valida %s al inicializar el provider', (name, value) => {
        vi.stubEnv(name, value);

        expect(() => new RenaperProvider()).toThrow(`RENAPER configuración inválida (${name})`);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
