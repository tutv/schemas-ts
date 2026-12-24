import { Schema } from 'mongoose'

const OrderSchema = new Schema({
    customer: {
        type: String,
        required: true
    },

    status: {
        type: String,
        default: 'pending'
    }
})

OrderSchema.index({
    customer: 1
})

export default OrderSchema
