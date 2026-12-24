import path from 'path'
import { createRequire } from 'node:module'
import { Connection, Model, Schema } from 'mongoose'
import { InternalStore } from '../types/index.js'

const require = createRequire(import.meta.url)

const _getSchema = (dirPath: string, name: string): Schema => {
    const mod = require(path.join(dirPath, name))

    return mod.default || mod
}

const _getModel = (
    models: Record<string, Model<any>>,
    connection: Connection,
    name: string,
    dirPath: string,
    collectionName: string
): Model<any> => {
    const key = collectionName || name

    if (models[key]) return models[key]

    const schema = _getSchema(dirPath, name)
    models[key] = connection.model(name, schema, collectionName || undefined)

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
