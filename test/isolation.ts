import assert from 'node:assert'
import path from 'path'
import mongoose, {Model} from 'mongoose'
import {createStore} from '../src/index.js'

// No MongoDB needed: connections are never opened and nothing is written.
const shopSchemas = path.join(import.meta.dirname, 'schemas-shop')
const warehouseSchemas = path.join(import.meta.dirname, 'schemas-warehouse')

let passed = 0
let failed = 0
let running = ''

// getModel calls process.exit(1) on error, which would skip the FAIL line and the summary.
process.on('exit', () => {
    if (running) {
        console.log(`  FAIL: ${running} - process exited before the test finished`)
    }
})

const test = async (name: string, fn: () => void | Promise<void>) => {
    running = name

    try {
        await fn()
        passed++
        console.log(`  PASS: ${name}`)
    } catch (error) {
        failed++
        console.log(`  FAIL: ${name} - ${(error as Error).message}`)
    }

    running = ''
}

const newStore = (schemas: string) => {
    const connection = mongoose.createConnection()

    return {connection, ...createStore({connection, schemas})}
}

const fieldsOf = (model: Model<any>) => Object.keys(model.schema.paths)
    .filter(field => !['_id', '__v'].includes(field))
    .sort()

const indexesOf = (model: Model<any>) => model.schema.indexes().map(([fields]) => fields)

const requiredErrorsOf = (model: Model<any>) => Object.keys(new model().validateSync()?.errors ?? {})

setImmediate(async () => {
    console.log('\n[store isolation]')

    await test('should use its own schema when stores have different schema directories', () => {
        const ShopOrder = newStore(shopSchemas).getModel('Order')
        const WarehouseOrder = newStore(warehouseSchemas).getModel('Order')

        assert.deepStrictEqual(fieldsOf(ShopOrder), ['customer', 'status'], 'shop Order should have shop fields')
        assert.deepStrictEqual(fieldsOf(WarehouseOrder), ['quantity', 'sku'], 'warehouse Order should have warehouse fields')

        assert.strictEqual(new ShopOrder().status, 'pending', 'shop Order should have shop defaults')
        assert.strictEqual(new WarehouseOrder().quantity, 1, 'warehouse Order should have warehouse defaults')

        assert.deepStrictEqual(requiredErrorsOf(ShopOrder), ['customer'], 'shop Order should have shop validation')
        assert.deepStrictEqual(requiredErrorsOf(WarehouseOrder), ['sku'], 'warehouse Order should have warehouse validation')

        assert.deepStrictEqual(indexesOf(ShopOrder), [{customer: 1}], 'shop Order should have shop indexes')
        assert.deepStrictEqual(indexesOf(WarehouseOrder), [{sku: 1}], 'warehouse Order should have warehouse indexes')
    })

    await test('should create one model per store when stores share a schema directory', () => {
        const store1 = newStore(shopSchemas)
        const store2 = newStore(shopSchemas)
        const Order1 = store1.getModel('Order')
        const Order2 = store2.getModel('Order')

        assert.notStrictEqual(Order1, Order2, 'stores should not share a model')
        assert.strictEqual(Order1.db, store1.connection, 'first model should use first connection')
        assert.strictEqual(Order2.db, store2.connection, 'second model should use second connection')
        assert.deepStrictEqual(fieldsOf(Order1), ['customer', 'status'])
        assert.deepStrictEqual(fieldsOf(Order2), ['customer', 'status'])
    })

    await test('should return the same model on second call in one store', () => {
        const {getModel} = newStore(shopSchemas)

        assert.strictEqual(getModel('Order'), getModel('Order'), 'should return same model instance')
    })

    await test('should keep the default model when a custom collection is requested', () => {
        const {getModel} = newStore(shopSchemas)
        const Order = getModel('Order')
        const OtherOrder = getModel('Order', 'other_orders')

        assert.strictEqual(OtherOrder.collection.name, 'other_orders', 'second model should use custom collection')
        assert.notStrictEqual(Order, OtherOrder, 'models should be different')
        assert.strictEqual(Order.collection.name, 'orders', 'first model should keep its collection')
        assert.strictEqual(getModel('Order'), Order, 'first model should still be cached')
    })

    console.log(`\nResult: ${passed} passed, ${failed} failed`)
    process.exit(failed > 0 ? 1 : 0)
})
