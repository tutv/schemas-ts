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

const newStore = (schemas: string, connection = mongoose.createConnection()) => {
    return {connection, ...createStore({connection, schemas})}
}

const fieldsOf = (model: Model<any>) => Object.keys(model.schema.paths)
    .filter(field => !['_id', '__v'].includes(field))
    .sort()

const indexesOf = (model: Model<any>) => model.schema.indexes().map(([fields]) => fields)

// Collection of the model, then of its CardPayment discriminator.
const paymentCollectionsOf = (model: Model<any>) => [
    model.collection.name,
    model.discriminators?.CardPayment.collection.name
]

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

    // --- collection does not depend on call order ---
    console.log('\n[collection names]')

    await test('should use the default collection when a custom one was requested first', () => {
        const {getModel} = newStore(shopSchemas)
        const OtherOrder = getModel('Order', 'other_orders')
        const Order = getModel('Order')

        assert.strictEqual(Order.collection.name, 'orders', 'default model should use default collection')
        assert.strictEqual(OtherOrder.collection.name, 'other_orders', 'custom model should keep its collection')
        assert.strictEqual(getModel('Order'), Order, 'default model should be cached')
        assert.strictEqual(getModel('Order', 'other_orders'), OtherOrder, 'custom model should be cached')
    })

    await test('should use the default collection after several custom ones', () => {
        const {getModel} = newStore(shopSchemas)

        assert.strictEqual(getModel('Order', 'a_orders').collection.name, 'a_orders')
        assert.strictEqual(getModel('Order', 'b_orders').collection.name, 'b_orders')
        assert.strictEqual(getModel('Order').collection.name, 'orders')
    })

    await test('should not mix up a custom collection named like its own model', () => {
        const {getModel} = newStore(shopSchemas)

        assert.strictEqual(getModel('Order', 'Order').collection.name, 'Order')
        assert.strictEqual(getModel('Order').collection.name, 'orders')
    })

    await test('should not mix up a custom collection named like another model', () => {
        const {getModel} = newStore(shopSchemas)

        assert.deepStrictEqual(fieldsOf(getModel('Order', 'Customer')), ['customer', 'status'])
        assert.deepStrictEqual(fieldsOf(getModel('Customer')), ['email'])
    })

    await test('should register the default model on the connection, so refs populate from it', () => {
        const {connection, getModel} = newStore(shopSchemas)

        getModel('Order', 'other_orders')
        const Order = getModel('Order')

        assert.strictEqual(connection.model('Order'), Order, 'connection should resolve Order to the default model')
        assert.strictEqual(connection.model('Order').collection.name, 'orders')
    })

    await test('should use the default collection when the schema has discriminators', () => {
        const {connection, getModel} = newStore(shopSchemas)
        const OtherPayment = getModel('Payment', 'other_payments')
        const Payment = getModel('Payment')

        assert.strictEqual(Payment.collection.name, 'payments')
        assert.strictEqual(connection.model('CardPayment').collection.name, 'payments')
        assert.strictEqual(OtherPayment.discriminators?.CardPayment.collection.name, 'other_payments')
    })

    // --- discriminators are registered on the connection under their own names ---
    console.log('\n[discriminators]')

    await test('should allow a custom collection after the default one', () => {
        const {connection, getModel} = newStore(shopSchemas)
        const Payment = getModel('Payment')
        const OldPayment = getModel('Payment', 'old_payments')

        assert.deepStrictEqual(paymentCollectionsOf(Payment), ['payments', 'payments'])
        assert.deepStrictEqual(paymentCollectionsOf(OldPayment), ['old_payments', 'old_payments'])
        assert.strictEqual(connection.model('CardPayment'), Payment.discriminators?.CardPayment)
        assert.strictEqual(connection.model('CardPayment').collection.name, 'payments')
    })

    await test('should allow several custom collections', () => {
        const {connection, getModel} = newStore(shopSchemas)
        const PaymentA = getModel('Payment', 'a_payments')
        const PaymentB = getModel('Payment', 'b_payments')

        assert.deepStrictEqual(paymentCollectionsOf(PaymentA), ['a_payments', 'a_payments'])
        assert.deepStrictEqual(paymentCollectionsOf(PaymentB), ['b_payments', 'b_payments'])
        assert.strictEqual(connection.model('CardPayment').collection.name, 'a_payments')
    })

    await test('should allow custom collections before and after the default one', () => {
        const {connection, getModel} = newStore(shopSchemas)
        const PaymentA = getModel('Payment', 'a_payments')
        const Payment = getModel('Payment')
        const PaymentB = getModel('Payment', 'b_payments')

        assert.deepStrictEqual(paymentCollectionsOf(PaymentA), ['a_payments', 'a_payments'])
        assert.deepStrictEqual(paymentCollectionsOf(Payment), ['payments', 'payments'])
        assert.deepStrictEqual(paymentCollectionsOf(PaymentB), ['b_payments', 'b_payments'])
        assert.strictEqual(connection.model('CardPayment').collection.name, 'payments')
    })

    await test('should allow one custom collection in two stores sharing a connection', () => {
        const store1 = newStore(shopSchemas)
        const store2 = newStore(shopSchemas, store1.connection)

        assert.deepStrictEqual(paymentCollectionsOf(store1.getModel('Payment', 'old_payments')), ['old_payments', 'old_payments'])
        assert.deepStrictEqual(paymentCollectionsOf(store2.getModel('Payment', 'old_payments')), ['old_payments', 'old_payments'])
        assert.strictEqual(store1.connection.model('CardPayment').collection.name, 'old_payments')
    })

    await test('should allow the default collection in two stores sharing a connection', () => {
        const store1 = newStore(shopSchemas)
        const store2 = newStore(shopSchemas, store1.connection)

        assert.deepStrictEqual(paymentCollectionsOf(store1.getModel('Payment')), ['payments', 'payments'])
        assert.deepStrictEqual(paymentCollectionsOf(store2.getModel('Payment')), ['payments', 'payments'])
        assert.strictEqual(store1.connection.model('CardPayment').collection.name, 'payments')
    })

    console.log(`\nResult: ${passed} passed, ${failed} failed`)
    process.exit(failed > 0 ? 1 : 0)
})
