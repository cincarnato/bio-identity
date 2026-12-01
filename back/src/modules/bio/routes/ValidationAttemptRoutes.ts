import {CrudSchemaBuilder} from '@drax/crud-back';
import type {CustomRequest} from '@drax/crud-back';
import type {FastifyPluginAsync} from 'fastify';
import {z} from 'zod';
import {BioPageQuerySchema} from '../controllers/BioReadController.js';
import ValidationAttemptController from '../controllers/ValidationAttemptController.js';
import {ValidationAttemptReadSchema} from '../schemas/ValidationAttemptSchema.js';

const ValidationAttemptFastifyRoutes: FastifyPluginAsync = async (fastify) => {
    const controller = new ValidationAttemptController();
    const schemas = new CrudSchemaBuilder(
        ValidationAttemptReadSchema, z.object({}), z.object({}), 'ValidationAttempt', 'openapi-3.0', ['Bio'],
    );

    fastify.get('/api/validation-attempts', {
        schema: {...schemas.paginateSchema, query: z.toJSONSchema(BioPageQuerySchema)},
    }, (request, reply) => controller.paginate(request as CustomRequest, reply));

    fastify.get('/api/validation-attempts/:id', {
        schema: schemas.findByIdSchema,
    }, (request, reply) => controller.findById(request as CustomRequest, reply));
};

export default ValidationAttemptFastifyRoutes;
export {ValidationAttemptFastifyRoutes};
