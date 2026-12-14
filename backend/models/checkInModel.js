import mongoose from 'mongoose';

/**
 * Pre check-in for one booking: who is staying and their government IDs,
 * reviewed by the host before arrival. ID images are deleted 30 days after
 * checkout (or at once if the stay is cancelled); the name, ID type and last
 * four characters stay as the guest register.
 */
export const ID_TYPES = ['aadhaar_masked', 'passport', 'driving_licence', 'voter_id'];
export const CHECKIN_STATUSES = ['not_started', 'submitted', 'approved', 'changes_requested'];

const fileSchema = new mongoose.Schema({
    key: { type: String, required: true },          // storage key, never sent to browsers
    side: { type: String, enum: ['front', 'back'], required: true },
    mime: String,
    bytes: Number,
}, { timestamps: { createdAt: true, updatedAt: false } });

const guestSchema = new mongoose.Schema({
    name: { type: String, trim: true, maxLength: 80 },
    idType: { type: String, enum: ID_TYPES },
    idLast4: { type: String, maxLength: 4 },
    foreign: { type: Boolean, default: false },
    nationality: { type: String, trim: true, maxLength: 40 },
    files: [fileSchema],
}, { _id: false });

const checkInSchema = new mongoose.Schema({
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, unique: true },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', required: true },
    guest: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    host: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: CHECKIN_STATUSES, default: 'not_started' },
    adults: { type: Number, min: 1, max: 16 },
    guests: [guestSchema],
    arrival: { type: String, maxLength: 20 },
    consentAt: Date,
    submittedAt: Date,
    submissions: { type: Number, default: 0 },
    reviewedAt: Date,
    reviewNote: { type: String, maxLength: 500 },
    purgeAt: Date,
    purgedAt: Date,
    guestRemindedAt: Date,
    hostRemindedAt: Date,
    // Who opened an ID image, and when (newest 200 kept)
    views: [{ _id: false, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, role: String, file: String, at: Date }],
}, { timestamps: true });

checkInSchema.index({ host: 1, status: 1 });
checkInSchema.index({ guest: 1 });
checkInSchema.index({ purgeAt: 1 }, { partialFilterExpression: { purgedAt: null } });

export default mongoose.model('CheckIn', checkInSchema);
