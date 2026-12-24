import { Schema } from 'mongoose'

const CustomerSchema = new Schema({
    email: {
        type: String,
        required: true
    }
})

export default CustomerSchema
