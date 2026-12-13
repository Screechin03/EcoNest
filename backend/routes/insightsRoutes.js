import express from 'express';
import mongoose from 'mongoose';
import Review from '../models/reviewModel.js';
import { getIndex } from '../services/search/searchIndex.js';
import { computeEcoScore, computeFairPrice, computeFootprint, computeReviewPulse } from '../services/insights.js';
import { apiCache } from '../lib/cache.js';

const router = express.Router();

/**
 * GET /api/insights/listings/:id
 * Eco Score, Fair Price Index, Stay Footprint and Review Pulse for one stay.
 * Cached per listing and invalidated whenever a review is posted.
 */
router.get('/listings/:id', async (req, res, next) => {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: 'Listing not found' });
    try {
        const { value, hit } = await apiCache.wrap(`insights:${id}`, async () => {
            const index = await getIndex();
            const listing = index.byId.get(id);
            if (!listing) return null;

            const [agg] = await Review.aggregate([
                { $match: { listingId: new mongoose.Types.ObjectId(id) } },
                {
                    $group: {
                        _id: null,
                        avg_energyEfficiency: { $avg: { $cond: [{ $gt: ['$sustainability.energyEfficiency', 0] }, '$sustainability.energyEfficiency', null] } },
                        avg_waterConservation: { $avg: { $cond: [{ $gt: ['$sustainability.waterConservation', 0] }, '$sustainability.waterConservation', null] } },
                        avg_wasteManagement: { $avg: { $cond: [{ $gt: ['$sustainability.wasteManagement', 0] }, '$sustainability.wasteManagement', null] } },
                        avg_carbonFootprint: { $avg: { $cond: [{ $gt: ['$sustainability.carbonFootprint', 0] }, '$sustainability.carbonFootprint', null] } },
                        sustainabilityCount: { $sum: { $cond: [{ $gt: ['$sustainability.energyEfficiency', 0] }, 1, 0] } },
                    },
                },
            ]);
            const reviews = await Review.find({ listingId: id }, 'comment rating').limit(300).lean();

            const eco = computeEcoScore(agg ?? {}, listing);
            return {
                listingId: id,
                eco,
                fairPrice: computeFairPrice(listing, index.listings),
                footprint: computeFootprint(listing, eco),
                reviewPulse: computeReviewPulse(reviews),
                reviewCount: reviews.length,
                generatedAt: new Date().toISOString(),
            };
        }, 10 * 60_000);

        if (!value) {
            apiCache.invalidate(`insights:${id}`);
            return res.status(404).json({ error: 'Listing not found' });
        }
        res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
        res.json(value);
    } catch (err) {
        next(err);
    }
});

export default router;
