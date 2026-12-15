import express from 'express';
import { listingChanged } from '../services/events/inventory.js';
import listingSchema, { KITCHEN_ITEMS } from '../models/listingModel.js';
import authMiddleware from '../middleware/authMiddleware.js';
import ownerMiddleware from '../middleware/ownerMiddleware.js';
import { body, validationResult } from 'express-validator';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';
import { CloudinaryStorage } from 'multer-storage-cloudinary';
import bookingSchema from '../models/bookingModel.js';
import { markIndexDirty, getIndex } from '../services/search/searchIndex.js';
import { apiCache } from '../lib/cache.js';
import { fidelityFor, rankByFidelity } from '../services/scores/scores.js';

/** Known kitchen items only, once each; a form sends one value as a string, several as an array. */
const kitchenList = (v) => [...new Set([].concat(v ?? []).map(String))].filter((k) => KITCHEN_ITEMS.includes(k));

// Any write to listings changes stats, search results, insights and the sitemap.
function onListingsChanged(listingId) {
    markIndexDirty();
    apiCache.invalidate('http:/api/stats');
    apiCache.invalidate('seo:');
    if (listingId) apiCache.invalidate(`insights:${listingId}`);
}

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Multer storage for Cloudinary
const storage = new CloudinaryStorage({
    cloudinary,
    params: {
        folder: 'EcoNest/listings',
        allowed_formats: ['jpg', 'jpeg', 'png'],
    },
});
const upload = multer({ storage });

const router = express.Router();

router.post(
    '/',
    authMiddleware,
    upload.array('images'),
    [
        body('title').notEmpty(),
        body('price').isNumeric(),
        body('location').notEmpty(),
        body('tags').optional().isArray(),
        body('tags.*').optional().isString(),
    ],
    async (req, res, next) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

        try {
            // Cloudinary returns an array of file objects with a path property (the URL)
            const images = req.files ? req.files.map(file => file.path) : [];
            console.log(req.files);

            // Server-managed fields can't be set by the client
            const { isPopular, bookingVersion, owner, _id, createdAt, updatedAt, selfCheckIn, ...fields } = req.body;
            if ('kitchen' in fields) fields.kitchen = kitchenList(fields.kitchen);
            const listing = new listingSchema({
                ...fields,
                images,
                owner: req.user.id,
            });
            await listing.save();
            onListingsChanged(listing._id);
            await listingChanged(listing, 'created');
            res.status(201).json(listing);
        } catch (err) {
            next(err);
        }
    }
);


/**
 * Attach rating, Eco Score and the Fidelity Score from the search index, then
 * order by Fidelity (sort=recommended, the default) or leave Mongo order.
 */
async function withFidelity(listings, sort = 'recommended') {
    const index = await getIndex().catch(() => null);
    const rows = listings.map((l) => {
        const doc = index?.byId.get(String(l._id));
        const rating = doc?.rating ?? null, reviewCount = doc?.reviewCount ?? 0;
        return { ...l, rating, reviewCount, ecoScore: doc?.ecoScore ?? null, fidelity: doc?.fidelity ?? fidelityFor({ _id: l._id, rating, reviewCount }, null) };
    });
    if (sort !== 'recommended') return rows;
    return rankByFidelity(rows, (l) => l.fidelity).map(({ item, explored }) => (explored ? { ...item, newToBoulevard: true } : item));
}

router.get('/', async (req, res, next) => {
    try {
        const { title, tags, location, minPrice, maxPrice } = req.query;
        const filter = {};
        if (title) {
            filter.title = { $regex: title, $options: 'i' };
        }
        if (tags) {
            // tags=airport,landmark (comma-separated)
            filter.tags = { $in: tags.split(',') };
        }
        if (location) {
            filter.location = { $regex: location, $options: 'i' };
        }
        if (minPrice || maxPrice) {
            filter.price = {};
            if (minPrice) filter.price.$gte = Number(minPrice);
            if (maxPrice) filter.price.$lte = Number(maxPrice);
        }

        const listings = await listingSchema.find(filter).populate('owner', 'name').lean();
        res.json(await withFidelity(listings, req.query.sort));
    } catch (err) {
        next(err);
    }
});

// Get popular listings with pagination
router.get('/popular', async (req, res, next) => {
    try {
        const { page = 0, limit = 6 } = req.query;
        const skip = parseInt(page) * parseInt(limit);

        const listings = await listingSchema
            .find({ isPopular: true })
            .populate('owner', 'name')
            .skip(skip)
            .limit(parseInt(limit))
            .sort({ createdAt: -1 });

        const total = await listingSchema.countDocuments({ isPopular: true });
        const totalPages = Math.ceil(total / parseInt(limit));

        // Enrich with rating + Eco Score from the in-memory search index (no extra DB queries)
        const index = await getIndex().catch(() => null);
        const enriched = listings.map((l) => {
            const doc = index?.byId.get(String(l._id));
            return { ...l.toObject(), rating: doc?.rating ?? null, reviewCount: doc?.reviewCount ?? 0, ecoScore: doc?.ecoScore ?? null, fidelity: doc?.fidelity ?? null };
        });

        res.json({
            listings: enriched,
            pagination: {
                currentPage: parseInt(page),
                totalPages,
                totalListings: total,
                hasNextPage: parseInt(page) < totalPages - 1,
                hasPrevPage: parseInt(page) > 0
            }
        });
    } catch (err) {
        next(err);
    }
});

// Check availability for listings with date range
router.get('/availability', async (req, res, next) => {
    try {
        const { startDate, endDate, title, tags, location, minPrice, maxPrice } = req.query;

        // Build listing filter
        const filter = {};
        if (title) {
            filter.title = { $regex: title, $options: 'i' };
        }
        if (tags) {
            filter.tags = { $in: tags.split(',') };
        }
        if (location) {
            filter.location = { $regex: location, $options: 'i' };
        }
        if (minPrice || maxPrice) {
            filter.price = {};
            if (minPrice) filter.price.$gte = Number(minPrice);
            if (maxPrice) filter.price.$lte = Number(maxPrice);
        }

        const listings = await listingSchema.find(filter).populate('owner', 'name').lean();

        // If no date range provided, return all listings without booking status
        if (!startDate || !endDate) {
            return res.json((await withFidelity(listings, req.query.sort)).map((l) => ({ ...l, isBooked: false })));
        }

        // One query for every overlapping booking across all candidate listings
        // (previously one query per listing: an N+1 pattern).
        const overlapping = await bookingSchema.distinct('listing', {
            listing: { $in: listings.map((l) => l._id) },
            status: { $in: ['pending', 'confirmed'] }, // Only active bookings
            startDate: { $lt: new Date(endDate) },
            endDate: { $gt: new Date(startDate) },
        });
        const booked = new Set(overlapping.map(String));

        const listingsWithAvailability = (await withFidelity(listings, req.query.sort)).map((listing) => ({
            ...listing,
            isBooked: booked.has(String(listing._id)),
        }));

        res.json(listingsWithAvailability);
    } catch (err) {
        next(err);
    }
});

router.get('/:id', async (req, res, next) => {
    try {
        const listing = await listingSchema.findById(req.params.id).populate('owner', 'name');
        if (!listing) return res.status(404).json({ error: 'Listing not found' });
        res.json(listing);
    } catch (err) {
        next(err);
    }
});

// Get all properties by a specific host/owner
router.get('/host/:hostId', async (req, res, next) => {
    try {
        const { hostId } = req.params;
        const { excludePropertyId } = req.query; // Optional: exclude current property from results

        const filter = { owner: hostId };

        // Exclude current property if specified
        if (excludePropertyId) {
            filter._id = { $ne: excludePropertyId };
        }

        const listings = await listingSchema.find(filter)
            .populate('owner', 'name')
            .sort({ createdAt: -1 });

        res.json(listings);
    } catch (err) {
        next(err);
    }
});

// Update a listing
router.put(
    '/:id',
    authMiddleware,
    ownerMiddleware, // only the owner may edit a listing
    [
        body('title').optional().notEmpty(),
        body('price').optional().isNumeric(),
        body('location').optional().notEmpty(),
        body('tags').optional().isArray(),
        body('tags.*').optional().isString(),
    ],
    async (req, res, next) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

        try {
            const { owner, _id, createdAt, updatedAt, isPopular, bookingVersion, selfCheckIn, ...updates } = req.body; // server-managed fields stay server-managed; self check-in has its own encrypted endpoint
            if ('kitchen' in updates) updates.kitchen = kitchenList(updates.kitchen);
            const before = await listingSchema.findById(req.params.id).select('price beds coLiving').lean();
            const listing = await listingSchema.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true });
            if (!listing) return res.status(404).json({ error: 'Listing not found' });
            onListingsChanged(listing._id);
            // Cheaper, more rooms, or newly co-living: guests on Stay Radar may now match
            if (before && (listing.price < before.price || listing.beds > before.beds || (listing.coLiving?.enabled && !before.coLiving?.enabled))) {
                await listingChanged(listing, 'updated');
            }
            res.json(listing);
        } catch (err) {
            next(err);
        }
    }
);

// Delete a listing
router.delete('/:id', authMiddleware, ownerMiddleware, async (req, res, next) => {
    try {
        const listing = await listingSchema.findByIdAndDelete(req.params.id);
        if (!listing) return res.status(404).json({ error: 'Listing not found' });
        onListingsChanged(listing._id);
        res.json({ message: 'Listing deleted' });
    } catch (err) {
        next(err);
    }
});

export default router;