import mongoose from 'mongoose';

/**
 * Server-side conversation state for the booking agent. `messages` is the exact
 * Messages API history (content blocks echoed back unchanged); `state` is what
 * the rule-based planner remembers. Sessions expire after a day of inactivity.
 */
const agentSessionSchema = new mongoose.Schema({
    sessionId: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    messages: { type: Array, default: [] },
    state: { type: mongoose.Schema.Types.Mixed, default: {} },
    turns: { type: Number, default: 0 },
}, { timestamps: true, minimize: false });
agentSessionSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 });

export default mongoose.models.AgentSession || mongoose.model('AgentSession', agentSessionSchema);
