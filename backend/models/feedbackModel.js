import mongoose from 'mongoose';

/**
 * Private post-stay feedback. Unlike public reviews it is never shown to the
 * host or other guests, so it is free of the reciprocity pressure that
 * inflates public star ratings. The scorer weights it above public reviews.
 */
export const FEEDBACK_ASPECTS = ['overall', 'cleanliness', 'accuracy', 'checkIn', 'communication', 'location', 'utilities', 'value'];
export const FEEDBACK_ISSUES = ['noise', 'cleanliness', 'wifi', 'water', 'power', 'ac', 'safety', 'access', 'pests', 'not_as_described', 'host', 'other'];

const rating = { type: Number, min: 1, max: 5 };

const feedbackSchema = new mongoose.Schema({
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    ratings: Object.fromEntries(FEEDBACK_ASPECTS.map((a) => [a, rating])),
    wouldReturn: { type: Boolean },
    issues: [{ type: String, enum: FEEDBACK_ISSUES }],
    note: { type: String, trim: true, maxLength: 1000 },
}, { timestamps: true });

feedbackSchema.index({ booking: 1, user: 1 }, { unique: true });
feedbackSchema.index({ listing: 1, createdAt: -1 });
feedbackSchema.index({ updatedAt: 1 }); // scorer watermark scan

export default mongoose.model('Feedback', feedbackSchema);
