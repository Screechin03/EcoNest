// Generated from scorer/boulevard_scorer/claims.py; do not edit.
// Regenerate: cd scorer && .venv/bin/python -m boulevard_scorer claims-js > ../frontend/src/utils/claims.js
export const CLAIMS = {
  "fast_wifi": {
    "aspect": "utilities",
    "label": "Reliable wifi",
    "phrases": [
      "work from home",
      "broadband",
      "workspace",
      "internet",
      "wi-fi",
      "fibre",
      "fiber",
      "wifi",
      "wfh"
    ]
  },
  "power_backup": {
    "aspect": "utilities",
    "label": "Power backup",
    "phrases": [
      "uninterrupted power",
      "power backup",
      "24/7 power",
      "24x7 power",
      "generator",
      "inverter"
    ]
  },
  "hot_water": {
    "aspect": "utilities",
    "label": "Hot water",
    "phrases": [
      "water heater",
      "hot water",
      "geyser"
    ]
  },
  "air_conditioning": {
    "aspect": "utilities",
    "label": "Air conditioning",
    "phrases": [
      "air conditioning",
      "air-conditioned",
      "air conditioned",
      "aircon",
      "a/c",
      "ac"
    ]
  },
  "kitchen": {
    "aspect": "utilities",
    "label": "Equipped kitchen",
    "phrases": [
      "kitchenette",
      "kitchen",
      "cook"
    ]
  },
  "parking": {
    "aspect": "utilities",
    "label": "Parking",
    "phrases": [
      "car park",
      "parking",
      "garage"
    ]
  },
  "washer": {
    "aspect": "utilities",
    "label": "Washing machine",
    "phrases": [
      "washing machine",
      "laundry",
      "washer"
    ]
  },
  "pool": {
    "aspect": "utilities",
    "label": "Pool",
    "phrases": [
      "swimming",
      "pool"
    ]
  },
  "quiet": {
    "aspect": "location",
    "label": "Quiet area",
    "phrases": [
      "peaceful",
      "tranquil",
      "serene",
      "quiet",
      "calm"
    ]
  },
  "central": {
    "aspect": "location",
    "label": "Central location",
    "phrases": [
      "walking distance",
      "minutes from",
      "steps from",
      "heart of",
      "walkable",
      "min from",
      "close to",
      "central"
    ]
  },
  "transit": {
    "aspect": "location",
    "label": "Near transit",
    "phrases": [
      "railway station",
      "train station",
      "bus stop",
      "airport",
      "metro"
    ]
  },
  "views": {
    "aspect": "location",
    "label": "Views",
    "phrases": [
      "mountain view",
      "sea-facing",
      "sea facing",
      "beachfront",
      "lake view",
      "hill view",
      "views",
      "view"
    ]
  },
  "nightlife": {
    "aspect": "location",
    "label": "Near nightlife",
    "phrases": [
      "pub district",
      "nightlife",
      "cafes",
      "pubs",
      "bars"
    ]
  },
  "beach": {
    "aspect": "location",
    "label": "Near the beach",
    "phrases": [
      "beach"
    ]
  },
  "clean": {
    "aspect": "cleanliness",
    "label": "Spotless",
    "phrases": [
      "sanitized",
      "sanitised",
      "spotless",
      "hygienic",
      "clean"
    ]
  },
  "spacious": {
    "aspect": "comfort",
    "label": "Spacious",
    "phrases": [
      "spacious",
      "large",
      "roomy",
      "huge"
    ]
  },
  "outdoor_space": {
    "aspect": "comfort",
    "label": "Outdoor space",
    "phrases": [
      "roof terrace",
      "balconies",
      "courtyard",
      "verandah",
      "balcony",
      "terrace",
      "rooftop",
      "veranda",
      "sit-out",
      "sit out",
      "garden",
      "patio",
      "lawn"
    ]
  },
  "comfy_beds": {
    "aspect": "comfort",
    "label": "Comfortable beds",
    "phrases": [
      "comfortable bed",
      "memory foam",
      "queen bed",
      "king bed",
      "plush"
    ]
  },
  "family": {
    "aspect": "comfort",
    "label": "Family friendly",
    "phrases": [
      "family-friendly",
      "children",
      "family",
      "kids"
    ]
  },
  "responsive_host": {
    "aspect": "host",
    "label": "Responsive host",
    "phrases": [
      "always available",
      "self check-in",
      "self check in",
      "24/7 support",
      "responsive",
      "caretaker"
    ]
  }
};

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const patterns = Object.fromEntries(Object.entries(CLAIMS).map(([id, c]) => [id, new RegExp(`(?<![a-z])(${c.phrases.map(esc).join('|')})(?![a-z])`, 'i')]));

/** Claim ids this listing text makes, matched exactly as the scorer matches them. */
export const listingClaims = ({ title = '', tags = [], description = '' }) => {
    const text = [title, tags.join(' '), description].join(' ');
    return Object.keys(CLAIMS).filter((id) => patterns[id].test(text));
};
