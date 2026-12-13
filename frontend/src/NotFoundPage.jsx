import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FiHome, FiArrowLeft } from 'react-icons/fi';
import AskBar from './components/AskBar';
import Seo from './components/Seo';

const NotFoundPage = () => {
    const navigate = useNavigate();
    return (
        <main className="grid min-h-[80vh] place-items-center px-4 pb-16 pt-32">
            <Seo title="Page not found" noindex />
            <div className="w-full max-w-xl text-center animate-fade-up">
                <p className="font-display text-[8rem] font-semibold leading-none text-forest-100">404</p>
                <h1 className="-mt-6 font-display text-3xl font-semibold sm:text-4xl">This path is overgrown.</h1>
                <p className="mt-3 text-ink-soft">The page you’re looking for doesn’t exist or has moved. Tell Nest what you need instead:</p>
                <div className="mt-8">
                    <AskBar size="md" onSubmit={(q) => navigate(`/concierge?q=${encodeURIComponent(q)}`)} />
                </div>
                <div className="mt-8 flex justify-center gap-3">
                    <button onClick={() => navigate(-1)} className="btn-secondary"><FiArrowLeft /> Go back</button>
                    <Link to="/" className="btn-primary"><FiHome /> Home</Link>
                </div>
            </div>
        </main>
    );
};

export default NotFoundPage;
