import mongoose from 'mongoose';

/** A guest's standing request: "tell me (or hold it for me) when this frees up". */
const offerSchema = new mongoose.Schema({
    kind: { type: String, enum: ['hold', 'notice'], required: true },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing' },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking' },
    start: Date,
    end: Date,
    price: Number,
    at: { type: Date, default: Date.now },
    expiresAt: Date,
    outcome: { type: String, enum: ['pending', 'booked', 'lapsed', 'declined', 'notified'], default: 'pending' },
}, { _id: false });

const watchSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    mode: { type: String, enum: ['listing', 'city'], required: true },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing' },
    city: { type: String, required: true },        // normalized (lowercase) for matching
    cityLabel: String,
    checkIn: { type: Date, required: true },
    checkOut: { type: Date, required: true },
    nights: Number,
    flexDays: { type: Number, default: 0, min: 0, max: 3 },
    type: { type: String, enum: ['entire', 'room'], default: 'entire' },
    rooms: { type: Number, default: 1, min: 1 },
    maxPrice: Number,                              // per night, for what is being booked
    autoHold: { type: Boolean, default: true },

    status: { type: String, enum: ['active', 'offered', 'booked', 'expired', 'cancelled', 'paused'], default: 'active' },
    queuedAt: { type: Date, default: Date.now },   // FIFO key; reset (back of the line) after a no-show
    strikes: { type: Number, default: 0 },
    cooldownUntil: Date,                           // notify-only watches: don't email on every event
    offers: [offerSchema],
    lastCheckedAt: Date,
    closedReason: String,
}, { timestamps: true });

watchSchema.index({ status: 1, listing: 1, queuedAt: 1 });
watchSchema.index({ status: 1, city: 1, queuedAt: 1 });
watchSchema.index({ user: 1, status: 1 });
watchSchema.index({ 'offers.booking': 1 });

export default mongoose.models.Watch || mongoose.model('Watch', watchSchema);
