/** Approximate map placement for listings, which do not store coordinates yet. */

export const CITY_COORDS = {
    mumbai: [19.076, 72.8777], delhi: [28.6139, 77.209], 'new delhi': [28.6139, 77.209], gurgaon: [28.4595, 77.0266], bangalore: [12.9716, 77.5946], bengaluru: [12.9716, 77.5946],
    chennai: [13.0827, 80.2707], hyderabad: [17.385, 78.4867], pune: [18.5204, 73.8567], kolkata: [22.5726, 88.3639], ahmedabad: [23.0225, 72.5714],
    jaipur: [26.9124, 75.7873], goa: [15.2993, 74.124], surat: [21.1702, 72.8311],
};
/** FNV-1a with a murmur finaliser: ids that differ by one character land far apart. */
const hash = (s) => {
    let h = 0x811c9dc5;
    for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    return h >>> 0;
};
// Neighbourhood centres for the areas listings name; more specific than the city centre.
export const AREA_COORDS = {
    indiranagar: [12.9784, 77.6408], whitefield: [12.9698, 77.75], koramangala: [12.9352, 77.6245], 'hsr layout': [12.9116, 77.6389],
    bandra: [19.0596, 72.8295], powai: [19.1176, 72.906], 'marine drive': [18.944, 72.823], andheri: [19.1136, 72.8697], juhu: [19.0988, 72.8267],
    'vasant kunj': [28.52, 77.159], 'connaught place': [28.6315, 77.2167], 'hauz khas': [28.5494, 77.2001], 'cyber city': [28.495, 77.089],
    't. nagar': [13.0418, 80.2341], 't nagar': [13.0418, 80.2341], omr: [12.901, 80.2279], marina: [13.05, 80.2824], adyar: [13.0012, 80.2565],
    'hitec city': [17.4435, 78.3772], 'banjara hills': [17.4156, 78.4347], 'jubilee hills': [17.432, 78.407], gachibowli: [17.44, 78.3489],
    'koregaon park': [18.5362, 73.893], hinjewadi: [18.5913, 73.7389], baner: [18.559, 73.7868], 'park street': [22.553, 88.3525], 'salt lake': [22.58, 88.415],
    calangute: [15.5439, 73.7553], anjuna: [15.5733, 73.7407], panjim: [15.4909, 73.8278],
};
/**
 * Listings carry no coordinates yet: the named neighbourhood (or the city
 * centre) plus a small stable offset per home. The map says "approximate".
 */
export function coordsOf(l) {
    const text = `${l.area || ''} ${l.landmark || ''} ${l.title || ''} ${l.location || ''}`.toLowerCase();
    const area = Object.keys(AREA_COORDS).find((a) => text.includes(a));
    const city = Object.keys(CITY_COORDS).find((c) => `${l.city || ''} ${l.location || ''}`.toLowerCase().includes(c));
    const base = area ? AREA_COORDS[area] : city ? CITY_COORDS[city] : null;
    if (!base) return null;
    const spread = area ? 0.014 : 0.06;
    const h = hash(l._id);
    return [base[0] + ((h % 1000) / 1000 - 0.5) * spread, base[1] + (((h >>> 10) % 1000) / 1000 - 0.5) * spread];
}

