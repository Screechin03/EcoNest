import { TbAirConditioning, TbBarbell, TbBlender, TbBolt, TbBowl, TbBread, TbCheck, TbCup, TbDesk, TbDroplet, TbElevator, TbFlame, TbFridge, TbFriends, TbKey, TbMicrowave, TbParking, TbPaw, TbPlant2, TbPool, TbShieldLock, TbSun, TbToolsKitchen2, TbTrain, TbWashMachine, TbWifi, TbWindow } from 'react-icons/tb';
import { CLAIMS, listingClaims } from '../utils/claims';

/** Groups, in the order guests scan a listing. Each amenity is matched loosely so hosts' own wording still finds its icon. */
export const AMENITY_GROUPS = [
    ['Essentials', [
        ['WiFi', TbWifi, /wi-?fi|internet|broadband/i],
        ['AC', TbAirConditioning, /\ba\/?c\b|air.?con/i],
        ['24/7 Power Backup', TbBolt, /power|inverter|generator/i],
        ['Hot water', TbFlame, /hot water|geyser/i],
        ['Workspace', TbDesk, /work ?space|desk/i],
    ]],
    ['Kitchen and laundry', [
        ['Kitchen', TbToolsKitchen2, /kitchen/i],
        ['Washing machine', TbWashMachine, /wash|laundry/i],
    ]],
    ['Outdoors', [
        ['Balcony', TbWindow, /balcon|verand|sit.?out/i],
        ['Terrace', TbSun, /terrace|rooftop/i],
        ['Garden', TbPlant2, /garden|lawn|courtyard|patio/i],
        ['Swimming Pool', TbPool, /pool/i],
    ]],
    ['The building', [
        ['Parking', TbParking, /parking|garage/i],
        ['Elevator', TbElevator, /elevator|\blift\b/i],
        ['Gated Community', TbShieldLock, /gated|security/i],
        ['Gym', TbBarbell, /gym/i],
        ['Self check-in', TbKey, /self.?check/i],
    ]],
    ['Good for', [
        ['Family friendly', TbFriends, /family|kids/i],
        ['Pet-friendly', TbPaw, /pet/i],
        ['Near Metro', TbTrain, /metro|station|transit/i],
    ]],
];

/** What a kitchen has. Ids match KITCHEN_ITEMS in backend/models/listingModel.js. */
export const KITCHEN_ITEMS = [
    ['stove', 'Gas stove', TbFlame], ['fridge', 'Fridge', TbFridge], ['microwave', 'Microwave', TbMicrowave],
    ['cookware', 'Pots and pans', TbToolsKitchen2], ['crockery', 'Plates and cutlery', TbBowl], ['ro_water', 'RO drinking water', TbDroplet],
    ['kettle', 'Kettle', TbCup], ['mixer', 'Mixer grinder', TbBlender], ['toaster', 'Toaster', TbBread], ['dishwasher', 'Dishwasher', TbWashMachine],
];

const ALL = AMENITY_GROUPS.flatMap(([g, xs]) => xs.map(([name, Icon, re]) => ({ name, Icon, re, group: g })));
export const SUGGESTED_AMENITIES = ALL.map((a) => a.name);
const lookup = (tag) => ALL.find((a) => a.re.test(tag));
export const iconFor = (tag) => lookup(tag)?.Icon || TbCheck;
export const hasKitchen = (tags = []) => tags.some((t) => /kitchen/i.test(t));

/** The promise a single amenity makes, if guests are asked about it after their stay. */
export const promiseFor = (tag) => { const [id] = listingClaims({ tags: [tag] }); return id ? CLAIMS[id].label : null; };

/** Tags sorted into groups; anything unrecognised lands in "Also". */
export function groupTags(tags = []) {
    const out = AMENITY_GROUPS.map(([g]) => [g, []]);
    const also = [];
    for (const t of tags) {
        const a = lookup(t);
        if (a) out.find(([g]) => g === a.group)[1].push(t); else also.push(t);
    }
    if (also.length) out.push(['Also', also]);
    return out.filter(([, xs]) => xs.length);
}

/** The listing page's amenities: grouped, with icons, marking the ones guests check after a stay. */
export function Amenities({ listing }) {
    const tags = [...(listing.tags || [])];
    if (listing.selfCheckIn?.enabled && !tags.some((t) => /self.?check/i.test(t))) tags.push('Self check-in');
    const groups = groupTags(tags);
    const kitchen = KITCHEN_ITEMS.filter(([id]) => listing.kitchen?.includes(id));
    if (!groups.length) return null;
    const checked = tags.some((t) => promiseFor(t));
    return (
        <section className="border-b border-ink/10 py-8" aria-labelledby="offers">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
                <h2 id="offers" className="h-section">What this place offers</h2>
                {checked && (
                    <p className="flex items-center gap-1.5 text-[13px] text-ink-muted">
                        <span className="grid h-4 w-4 place-items-center rounded-full bg-forest-50 text-forest-700 ring-1 ring-forest-200"><TbCheck size={10} strokeWidth={3} /></span>
                        Checked by guests after every stay
                    </p>
                )}
            </div>
            <div className="mt-6 grid gap-x-10 gap-y-7 sm:grid-cols-2">
                {groups.map(([g, xs]) => (
                    <div key={g}>
                        <p className="eyebrow text-ink-muted">{g}</p>
                        <ul className="mt-3 space-y-3">
                            {xs.map((t) => {
                                const Icon = iconFor(t);
                                const promise = promiseFor(t);
                                const isKitchen = /kitchen/i.test(t);
                                return (
                                    <li key={t}>
                                        <div className="flex items-center gap-3 text-[15px] text-ink">
                                            <Icon size={22} strokeWidth={1.5} className="shrink-0 text-forest-800" aria-hidden />
                                            <span>{t.charAt(0).toUpperCase() + t.slice(1)}</span>
                                            {promise && <span title={`Guests are asked about “${promise}” after their stay`} className="grid h-4 w-4 place-items-center rounded-full bg-forest-50 text-forest-700 ring-1 ring-forest-200"><TbCheck size={10} strokeWidth={3} aria-label="Checked by guests" /></span>}
                                        </div>
                                        {isKitchen && kitchen.length > 0 && (
                                            <ul className="ml-[34px] mt-2 flex flex-wrap gap-1.5" aria-label="In the kitchen">
                                                {kitchen.map(([id, label]) => <li key={id} className="rounded-full bg-sand-100 px-2.5 py-0.5 text-[13px] text-ink-soft">{label}</li>)}
                                            </ul>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                ))}
            </div>
        </section>
    );
}
