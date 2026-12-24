import { Schema } from 'mongoose'

const OrderSchema = new Schema({
    sku: {
        type: String,
        required: true
    },

    quantity: {
        type: Number,
        default: 1
    }
})

OrderSchema.index({
    sku: 1
})

export default OrderSchema
