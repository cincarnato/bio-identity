import {getSystemErrorMap} from 'node:util';
import {BadRequestError, ForbiddenError, NotFoundError, UnauthorizedError} from '@drax/common-back';
import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {BioPrivacyError} from '../storage/IdentityValidationPrivacy.js';

export const json = (schema: z.ZodType) => z.toJSONSchema(schema, {target: 'draft-07'});

export function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
    const result = schema.safeParse(input);
    if (!result.success) throw new BadRequestError('Datos de la solicitud inválidos');
    return result.data;
}

export function installBioErrorHandler(fastify: FastifyInstance) {
    fastify.setErrorHandler((error, request, reply) => {
        if (error instanceof BadRequestError || error instanceof ForbiddenError
            || error instanceof NotFoundError || error instanceof UnauthorizedError) {
            return reply.code(error.statusCode).send(error.body);
        }
        const status = error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : undefined;
        if (typeof status === 'number' && [400, 413, 415].includes(status)) {
            return reply.code(status).send({error: 'Solicitud inválida'});
        }
        // Exception messages and stacks from dependencies can include submitted or stored data.
        const errno = error && typeof error === 'object' && 'errno' in error ? error.errno : undefined;
        const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
        request.log.error({
            method: request.method,
            route: request.routeOptions.url,
            errorType: error instanceof Error ? error.constructor.name : typeof error,
            errorCode: typeof errno === 'number' ? getSystemErrorMap().get(errno)?.[0]
                : typeof code === 'number' ? code : undefined,
            reason: error instanceof BioPrivacyError ? error.message : undefined,
        }, 'Bio request failed');
        return reply.code(500).send({error: 'No se pudo completar la solicitud'});
    });
}
