import {BadRequestError, ForbiddenError, NotFoundError, UnauthorizedError} from '@drax/common-back';
import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {withErrorCause} from '../../../utils/ErrorLogging.js';

export const json = (schema: z.ZodType) => z.toJSONSchema(schema, {target: 'draft-07'});

export function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
    const result = schema.safeParse(input);
    if (!result.success) throw withErrorCause(new BadRequestError('Datos de la solicitud inválidos'), result.error);
    return result.data;
}

export function installBioErrorHandler(fastify: FastifyInstance) {
    fastify.setErrorHandler((error, _request, reply) => {
        if (error instanceof BadRequestError || error instanceof ForbiddenError
            || error instanceof NotFoundError || error instanceof UnauthorizedError) {
            return reply.code(error.statusCode).send(error.body);
        }
        const status = error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : undefined;
        if (typeof status === 'number' && [400, 413, 415].includes(status)) {
            return reply.code(status).send({error: 'Solicitud inválida'});
        }
        return reply.code(500).send({error: 'No se pudo completar la solicitud'});
    });
}
