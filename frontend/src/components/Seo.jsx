import { useLocation } from 'react-router-dom';
import { SITE_URL, SITE_NAME } from '../config';

const DEFAULT_DESCRIPTION =
    'Boulevard helps you find eco-conscious stays across India: ask our AI concierge in plain words, see guest-verified Eco Scores, fair-price checks and the carbon footprint of every stay.';
const DEFAULT_IMAGE = `${SITE_URL}/og-image.jpg`;

/**
 * Per-page SEO. React 19 hoists <title>, <meta> and <link> rendered anywhere in
 * the tree into <head>, so no helmet library is needed.
 */
export default function Seo({ title, description = DEFAULT_DESCRIPTION, image = DEFAULT_IMAGE, type = 'website', noindex = false, jsonLd }) {
    const { pathname } = useLocation();
    const fullTitle = title ? `${title} · ${SITE_NAME}` : `${SITE_NAME} — Eco-conscious stays, found by AI`;
    const url = `${SITE_URL}${pathname}`;

    return (
        <>
            <title>{fullTitle}</title>
            <meta name="description" content={description} />
            <link rel="canonical" href={url} />
            {noindex && <meta name="robots" content="noindex, nofollow" />}
            <meta property="og:type" content={type} />
            <meta property="og:site_name" content={SITE_NAME} />
            <meta property="og:title" content={fullTitle} />
            <meta property="og:description" content={description} />
            <meta property="og:url" content={url} />
            <meta property="og:image" content={image} />
            <meta name="twitter:card" content="summary_large_image" />
            <meta name="twitter:title" content={fullTitle} />
            <meta name="twitter:description" content={description} />
            <meta name="twitter:image" content={image} />
            {jsonLd && (
                <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
            )}
        </>
    );
}
