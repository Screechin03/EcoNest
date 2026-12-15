import authMiddleware from './authMiddleware.js';

/** Visitors' names, emails and messages: only the ADMIN_EMAIL account may read them. With it unset, nobody can. */
const adminOnly = [authMiddleware, (req, res, next) => {
    const admin = (process.env.ADMIN_EMAIL || '').toLowerCase();
    if (!admin || req.user.email?.toLowerCase() !== admin) return res.status(403).json({ error: 'Not authorized' });
    next();
}];

export default adminOnly;
