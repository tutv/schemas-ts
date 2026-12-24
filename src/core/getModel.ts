import path from 'path'
import { createRequire } from 'node:module'
import { Connection, Model, Schema } from 'mongoose'
import { InternalStore } from '../types/index.js'

const require = createRequire(import.meta.url)

const _getSchema = (dirPath: string, name: string): Schema => {
    const mod = require(path.join(dirPath, name))

    return mod.default || mod
}

// Same rule Mongoose applies to a model without an explicit collection.
const _getDefaultCollection = (connection: Connection, name: string, schema: Schema): string => {
    const pluralize = connection.base.pluralize()

    return schema.get('collection') || (pluralize ? pluralize(name) : name)
}

// Mongoose also registers every discriminator under its own name, and throws if that name is taken.
// Returns the removed entries, so they can be put back.
const _unregisterDiscriminators = (
    registry: Record<string, Model<any>>,
    model?: Model<any>
): Record<string, Model<any>> => {
    const entries = Object.entries(model?.discriminators ?? {})
        .filter(([key, discriminator]) => registry[key] === discriminator)

    entries.forEach(([key]) => delete registry[key])

    return Object.fromEntries(entries)
}

const _createModel = (
    connection: Connection,
    name: string,
    schema: Schema,
    collectionName: string
): Model<any> => {
    const registry = connection.models as Record<string, Model<any>>
    const registered = registry[name]

    if (collectionName) {
        const discriminators = _unregisterDiscriminators(registry, registered)

        try {
            return connection.model(name, schema, collectionName)
        } finally {
            // The registered model keeps its name, so its discriminators keep theirs.
            Object.assign(registry, discriminators)
        }
    }

    // Mongoose registers the first model it compiles for a name, even one on a custom collection, and returns it
    // whenever no collection is given. Unregister that model so the default one takes its place.
    // Not deleteModel(): it also drops the collection, so operations buffered before connecting would hang.
    if (registered && registered.collection.name !== _getDefaultCollection(connection, name, schema)) {
        _unregisterDiscriminators(registry, registered)
        delete registry[name]
    }

    return connection.model(name, schema)
}

const _getModel = (
    models: Record<string, Model<any>>,
    connection: Connection,
    name: string,
    dirPath: string,
    collectionName: string
): Model<any> => {
    const key = JSON.stringify([name, collectionName])

    if (models[key]) return models[key]

    models[key] = _createModel(connection, name, _getSchema(dirPath, name), collectionName)

    return models[key]
}

export const getModel = (store: InternalStore) => <T = any>(modelName = '', collectionName = ''): Model<T> => {
    const name = (modelName || '').trim()

    if (!name) {
        throw new Error('Model name is required.')
    }

    try {
        const { connection, schemas, models } = store

        return _getModel(models, connection, name, schemas, collectionName)
    } catch (error) {
        console.log('GET_MODEL_ERROR', error)

        return process.exit(1)
    }
}
