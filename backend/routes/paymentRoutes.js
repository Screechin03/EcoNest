import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import { razorpay, simulated } from '../services/booking/payments.js';

const router = express.Router();

/**
 * Legacy: create a bare Razorpay order. New checkouts use
 * POST /api/bookings/:id/checkout, which prices the order on the server.
 */
router.post('/create-order', authMiddleware, async (req, res) => {
    const { amount, currency = 'INR', receipt = 'receipt#1' } = req.body;
    try {
        if (simulated()) return res.json({ id: `sim_legacy_${Date.now()}`, amount: amount * 100, currency });
        const order = await razorpay().orders.create({ amount: Math.round(amount * 100), currency, receipt });
        res.json(order);
    } catch (err) {
        res.status(err.status || 500).json({ error: err.message || err.error?.description || 'Payment order failed' });
    }
});

export default router;
