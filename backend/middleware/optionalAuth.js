import jwt from 'jsonwebtoken';
import User from '../models/userMode.js';

/** Attach req.user when a valid Bearer token is present; continue anonymously otherwise. */
export default async function optionalAuth(req, res, next) {
    const h = req.headers.authorization;
    if (h?.startsWith('Bearer ')) {
        try {
            const { id } = jwt.verify(h.slice(7), process.env.JWT_SECRET);
            req.user = await User.findById(id).select('name email role').lean() || undefined;
        } catch { /* anonymous */ }
    }
    next();
}
