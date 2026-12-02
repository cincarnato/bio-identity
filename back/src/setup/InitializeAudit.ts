import {CrudEventEmitter} from "@drax/crud-back";
import {RegisterCrudEvent} from "@drax/audit-back";
import {reportError} from '../utils/ErrorLogging.js';

function InitializeAudit() {
    CrudEventEmitter.getInstance().on('crud:event', (data) => {
        RegisterCrudEvent(data)
            .catch(error => reportError('Could not register CRUD audit event', error))
    })
}

export default InitializeAudit

export {InitializeAudit}

