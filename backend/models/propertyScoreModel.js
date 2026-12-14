import mongoose from 'mongoose';

/**
 * Read model for the Fidelity Score. Written only by the Python scorer
 * (scorer/); the API reads it and never computes the full model itself.
 * Kept schemaless so the scorer can add fields without an API deploy.
 */
const propertyScoreSchema = new mongoose.Schema(
    { listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', index: true, unique: true } },
    { strict: false, collection: 'propertyscores' },
);

export default mongoose.model('PropertyScore', propertyScoreSchema);
