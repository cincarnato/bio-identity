import {BadRequestError, ForbiddenError, NotFoundError, UnauthorizedError} from '@drax/common-back';
import type {FastifyInstance} from 'fastify';
import {z} from 'zod';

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
        request.log.error({route: request.routeOptions.url}, 'Bio request failed');
        return reply.code(500).send({error: 'No se pudo completar la solicitud'});
    });
}
