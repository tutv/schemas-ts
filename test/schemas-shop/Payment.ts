import { Schema } from 'mongoose'

const PaymentSchema = new Schema({
    amount: {
        type: Number
    }
}, {
    discriminatorKey: 'method'
})

PaymentSchema.discriminator('CardPayment', new Schema({
    last4: {
        type: String
    }
}))

export default PaymentSchema
