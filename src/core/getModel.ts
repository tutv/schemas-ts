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

const _createModel = (
    connection: Connection,
    name: string,
    schema: Schema,
    collectionName: string
): Model<any> => {
    if (collectionName) return connection.model(name, schema, collectionName)

    // Mongoose registers the first model it compiles for a name, even one on a custom collection, and returns it
    // whenever no collection is given. Unregister that model so the default one takes its place.
    // Not deleteModel(): it also drops the collection, so operations buffered before connecting would hang.
    const registered = connection.models[name]

    if (registered && registered.collection.name !== _getDefaultCollection(connection, name, schema)) {
        const registry = connection.models as Record<string, Model<any>>

        // Its discriminators are registered under their own names and would clash with the default model's.
        for (const [key, model] of Object.entries(registered.discriminators ?? {})) {
            if (registry[key] === model) delete registry[key]
        }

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
