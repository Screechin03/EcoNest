import { BrowserRouter as Router, Routes, Route, useLocation } from 'react-router-dom'
import React, { Suspense, lazy, useEffect } from 'react'
import Navbar from './navbar.jsx'
import HomePage from './HomePage.jsx'
import { RedirectIfAuthenticated, ProtectedRoute } from './utils/AuthUtils.jsx'
import Footer from './components/Footer.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
// Import navigation handler to fix "not found" errors
import './utils/navigationHandler.js'

// Route-level code splitting: the home page ships in the main bundle; every
// other page (maps, date pickers, payments) loads on demand.
const Login = lazy(() => import('./Login.jsx'))
const Register = lazy(() => import('./Register.jsx'))
const Listings = lazy(() => import('./Listings.jsx'))
const RadarPage = lazy(() => import('./RadarPage.jsx'))
const ListingPage = lazy(() => import('./ListingPage.jsx'))
const BookingPage = lazy(() => import('./BookingPage.jsx'))
const PropertyDetails = lazy(() => import('./PropertyDetails.jsx'))
const MyBookings = lazy(() => import('./MyBookings.jsx'))
const BookingDetails = lazy(() => import('./BookingDetails.jsx'))
const StayReview = lazy(() => import('./StayReview.jsx'))
const PreCheckIn = lazy(() => import('./PreCheckIn.jsx'))
const CheckInReview = lazy(() => import('./CheckInReview.jsx'))
const OwnerBookings = lazy(() => import('./OwnerBookings.jsx'))
const BookingSummary = lazy(() => import('./BookingSummary.jsx'))
const CitiesPage = lazy(() => import('./CitiesPage.jsx'))
const Contact = lazy(() => import('./Contact.jsx'))
const ConciergePage = lazy(() => import('./ConciergePage.jsx'))
const NotFoundPage = lazy(() => import('./NotFoundPage.jsx'))
const PaymentPage = lazy(() => import('./PaymentPage.jsx'))

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [pathname])
  return null
}

function PageFallback() {
  return (
    <div className="grid min-h-[70vh] place-items-center" role="status" aria-label="Loading">
      <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-forest-200 border-t-forest-700" />
    </div>
  )
}

function App() {
  useEffect(() => {
    // Hide the error container since React has loaded successfully
    const errorContainer = document.getElementById('error-container');
    if (errorContainer) {
      errorContainer.style.display = 'none';
    }
  }, []);

  return (
    <Router>
      <ErrorBoundary>
        <ScrollToTop />
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[2000] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:shadow-lift">
          Skip to content
        </a>
        <div className="flex flex-col min-h-screen">
          <Navbar />
          <div id="main" className="flex-grow">
            <Suspense fallback={<PageFallback />}>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/concierge" element={<ConciergePage />} />
                <Route path="/login" element={
                  <RedirectIfAuthenticated>
                    <Login />
                  </RedirectIfAuthenticated>
                } />
                <Route path="/register" element={
                  <RedirectIfAuthenticated>
                    <Register />
                  </RedirectIfAuthenticated>
                } />
                <Route path="/createListing" element={
                  <ProtectedRoute>
                    <Listings />
                  </ProtectedRoute>
                } />
                <Route path="/listing" element={<ListingPage />} />
                <Route path="/bookings" element={<BookingPage />} />
                <Route path="/listing/:id" element={<PropertyDetails />} />
                <Route path="/checkout/:bookingId" element={
                    <ProtectedRoute>
                        <PaymentPage />
                    </ProtectedRoute>
                } />
                <Route path="/radar" element={
                  <ProtectedRoute>
                    <RadarPage />
                  </ProtectedRoute>
                } />
                <Route path="/my-bookings" element={
                  <ProtectedRoute>
                    <MyBookings />
                  </ProtectedRoute>
                } />
                <Route path="/booking/:id" element={
                  <ProtectedRoute>
                    <BookingDetails />
                  </ProtectedRoute>
                } />
                <Route path="/booking/:id/check-in" element={
                  <ProtectedRoute>
                    <PreCheckIn />
                  </ProtectedRoute>
                } />
                <Route path="/hosting/check-in/:bookingId" element={
                  <ProtectedRoute>
                    <CheckInReview />
                  </ProtectedRoute>
                } />
                <Route path="/review/:bookingId" element={
                  <ProtectedRoute>
                    <StayReview />
                  </ProtectedRoute>
                } />
                <Route path="/owner-bookings" element={
                  <ProtectedRoute>
                    <OwnerBookings />
                  </ProtectedRoute>
                } />
                <Route path="/booking-summary" element={<BookingSummary />} />
                <Route path="/cities" element={<CitiesPage />} />
                <Route path="/contact" element={<Contact />} />
                {/* Catch 404 errors with NotFoundPage */}
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </div>
          <Footer />
        </div>
      </ErrorBoundary>
    </Router>
  )
}

export default App
