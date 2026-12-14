import { NavLink } from 'react-router-dom';

/** Trips and Waitlist are two views of the same thing: stays you want. */
export default function AccountTabs() {
    const cls = ({ isActive }) => `tab ${isActive ? 'tab-active' : ''}`;
    return (
        <nav className="tabs mb-8" aria-label="Your stays">
            <NavLink to="/my-bookings" className={cls}>Trips</NavLink>
            <NavLink to="/radar" className={cls}>Waitlist</NavLink>
        </nav>
    );
}
