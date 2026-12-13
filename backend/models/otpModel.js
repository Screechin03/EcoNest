import mongoose from 'mongoose';

/** One live sign-in code per email. Only an HMAC of the code is stored. */
const otpSchema = new mongoose.Schema({
    email: { type: String, required: true, unique: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    sendCount: { type: Number, default: 1 },
    lastSentAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
});
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.OtpCode || mongoose.model('OtpCode', otpSchema);
