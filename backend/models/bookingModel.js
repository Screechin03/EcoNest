import mongoose from 'mongoose';

const bookingSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', required: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    status: { type: String, enum: ['pending', 'confirmed', 'cancelled'], default: 'pending' },
    price: { type: Number },
    paymentOrderId: { type: String },      // legacy group key (client-created order id)
    paymentId: { type: String },
    // Entire home, or N rooms of a co-living home
    type: { type: String, enum: ['entire', 'room'], default: 'entire' },
    rooms: { type: Number, default: 1, min: 1 },
    guests: { type: Number, default: 1, min: 1 },
    // A pending booking holds inventory until this time, then frees it
    holdExpiresAt: { type: Date },
    checkoutGroup: { type: String },       // bookings paid together in one order
    razorpayOrderId: { type: String },     // order created server-side for the group
    source: { type: String, enum: ['web', 'agent', 'radar'], default: 'web' },
    // Who ended it; host cancellations feed the property's reliability score
    cancelledBy: { type: String, enum: ['guest', 'host', 'system'] },
    hostCancelledAfterConfirm: { type: Boolean },
    // Server-side payment checks for holds whose browser never confirmed, and refunds owed when a paid hold lost its dates
    paymentCheckedAt: { type: Date },
    refund: { status: { type: String, enum: ['due', 'done'] }, id: String, amount: Number, error: String },
    // Co-living: what this guest is like as a housemate (shown anonymously to others)
    vibe: [{ type: String }],
    // When the "how was your stay?" email was queued (once per booking)
    reviewRequestedAt: { type: Date },
}, {
    timestamps: true // This adds createdAt and updatedAt fields
});

// Availability checks look up overlapping active bookings per listing
bookingSchema.index({ listing: 1, status: 1, startDate: 1, endDate: 1 });
bookingSchema.index({ user: 1, createdAt: -1 });
bookingSchema.index({ status: 1, createdAt: 1 }); // expired-pending cleanup cron
bookingSchema.index({ checkoutGroup: 1, user: 1 });
bookingSchema.index({ razorpayOrderId: 1, status: 1 });
bookingSchema.index({ status: 1, endDate: 1 }); // post-stay review requests
bookingSchema.index({ 'refund.status': 1 }, { partialFilterExpression: { 'refund.status': 'due' } });

export default mongoose.model('Booking', bookingSchema);