import mongoose from 'mongoose';

// What a listed kitchen actually has, so "kitchen" isn't vague. Labels live in the frontend.
export const KITCHEN_ITEMS = ['stove', 'fridge', 'microwave', 'cookware', 'crockery', 'ro_water', 'kettle', 'mixer', 'toaster', 'dishwasher'];

const listingSchema = new mongoose.Schema({
    title: { type: String, required: true },
    description: String,
    price: { type: Number, required: true },
    location: { type: String, required: true }, // Full address for backward compatibility
    city: { type: String, required: true }, // City name
    state: { type: String }, // State/Province
    area: { type: String }, // Area/Neighborhood  
    landmark: { type: String }, // Nearby landmark
    pincode: { type: String }, // ZIP/Postal code
    images: [String],
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    tags: [String], // Tags like "near airport", "near landmark"
    beds: { type: Number, default: 1 },
    baths: { type: Number, default: 1 },
    area_size: { type: String }, // Format like "5×7 m²" (renamed from area to avoid conflict)
    isPopular: { type: Boolean, default: false }, // Flag for popular listings
    kitchen: [{ type: String, enum: KITCHEN_ITEMS }], // what the kitchen has, when the home lists one
    // Self check-in: arrival instructions (door code, key box, wifi), encrypted, shown to a guest only once the host approves their IDs
    selfCheckIn: {
        enabled: { type: Boolean, default: false },
        instructions: { type: String, select: false },
        updatedAt: { type: Date },
    },
    // Co-living: the host lets guests book single rooms; the rest stay open to others
    coLiving: {
        enabled: { type: Boolean, default: false },
        roomPrice: { type: Number, min: 0 },          // per room per night; defaults to price / beds
        houseRules: [String],                         // e.g. "quiet after 10pm", "shared kitchen"
    },
    // Optimistic-concurrency counter: bumped by every booking hold on this listing
    bookingVersion: { type: Number, default: 0 }
}, {
    timestamps: true
});

// Indexes for the hot query paths
listingSchema.index({ city: 1, price: 1 });           // city pages, price filters, fair-price comps
listingSchema.index({ isPopular: 1, createdAt: -1 }); // homepage popular carousel
listingSchema.index({ owner: 1, createdAt: -1 });     // host dashboard, "more from this host"

export default mongoose.model('Listing', listingSchema);