import React, { lazy, Suspense } from 'react'
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PageLayout from './components/layout/PageLayout'
import RoleRouteGuard from './components/auth/RoleRouteGuard'
import useAppStore, { getRolePath } from './store/useStore'
import { ToastContainer } from './components/ui/Toast'
import RouteLoading from './components/ui/RouteLoading'

// Load screens on demand instead of shipping every page in the initial bundle.
const LoginPage = lazy(() => import('./pages/auth/LoginPage'))
const SimpleDashboard = lazy(() => import('./pages/SimpleDashboard'))
const SimpleLeads = lazy(() => import('./pages/SimpleLeads'))
const SimpleInbox = lazy(() => import('./pages/SimpleInbox'))
const Reports = lazy(() => import('./pages/Reports'))
const Users = lazy(() => import('./pages/Users'))
const Settings = lazy(() => import('./pages/Settings'))
const Integrations = lazy(() => import('./pages/Integrations'))
const SalesAgent = lazy(() => import('./pages/SalesAgent'))
const Contacts = lazy(() => import('./pages/Contacts'))
const Comments = lazy(() => import('./pages/Comments'))
const MetaAds = lazy(() => import('./pages/MetaAds'))
const Notifications = lazy(() => import('./pages/Notifications'))
const Customers = lazy(() => import('./pages/Customers'))
const CustomerWallet = lazy(() => import('./pages/CustomerWallet'))
const SuperAdminBilling = lazy(() => import('./pages/SuperAdminBilling'))
const LeadSources = lazy(() => import('./pages/LeadSources'))
const ExternalSoftwareIntegrations = lazy(() => import('./pages/ExternalSoftwareIntegrations'))
const GoogleScraper = lazy(() => import('./pages/GoogleScraper'))
const MetaTechPartnerOnboarding = lazy(() => import('./pages/MetaTechPartnerOnboarding'))
const PrivacyPolicy = lazy(() => import('./pages/public/PrivacyPolicy'))
const RefundPolicy = lazy(() => import('./pages/public/RefundPolicy'))
const TermsAndConditions = lazy(() => import('./pages/public/TermsAndConditions'))
const BusinessInfo = lazy(() => import('./pages/public/BusinessInfo'))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
      staleTime: 30000
    }
  }
})

import PublicLayout from './components/layout/PublicLayout'
const HomePage = lazy(() => import('./pages/public/HomePage'))
const ContactPage = lazy(() => import('./pages/public/ContactPage'))

function AppRoutes() {
  const { isAuthenticated, role } = useAppStore()
  const activeRolePath = getRolePath(role || localStorage.getItem('role') || 'SUPER_ADMIN')
  const hasSession = isAuthenticated && Boolean(localStorage.getItem('user'))

  return (
    <>
      <Routes>
        {/* Public Website Routes */}
        <Route element={<PublicLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/privacy-policy" element={<PrivacyPolicy />} />
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/refund-policy" element={<RefundPolicy />} />
          <Route path="/refund" element={<RefundPolicy />} />
          <Route path="/terms-and-conditions" element={<TermsAndConditions />} />
          <Route path="/terms" element={<TermsAndConditions />} />
          <Route path="/business-info" element={<BusinessInfo />} />
          <Route path="/business-information" element={<BusinessInfo />} />
        </Route>

        {/* Auth Route */}
        <Route
          path="/login"
          element={
            <Suspense fallback={<RouteLoading />}>
              {hasSession ? (
                <Navigate to={`/${activeRolePath}/dashboard`} replace />
              ) : (
                <LoginPage />
              )}
            </Suspense>
          }
        />

        {/* Private CRM Routes (Frontend Demo RBAC Guarded) */}
        <Route element={<RoleRouteGuard />}>
          <Route element={<PageLayout />}>
            <Route path="/:rolePath/dashboard" element={<SimpleDashboard />} />
            <Route path="/:rolePath/leads" element={<SimpleLeads />} />
            <Route path="/:rolePath/my-leads" element={<SimpleLeads />} />
            <Route path="/:rolePath/inbox" element={<SimpleInbox />} />
            <Route path="/:rolePath/reports" element={<Reports />} />
            <Route path="/:rolePath/users" element={<Users />} />
            <Route path="/:rolePath/settings" element={<Settings />} />
            <Route path="/:rolePath/integrations" element={<Integrations />} />
            <Route path="/:rolePath/integration" element={<Integrations />} />
            <Route path="/:rolePath/sales-agent" element={<SalesAgent />} />
            <Route path="/:rolePath/contacts" element={<Contacts />} />
            <Route path="/:rolePath/comments" element={<Comments />} />
            <Route path="/:rolePath/meta-ads" element={<MetaAds />} />
            <Route path="/:rolePath/notifications" element={<Notifications />} />
            <Route path="/:rolePath/customers" element={<Customers />} />
            <Route path="/:rolePath/wallet" element={<CustomerWallet />} />
            <Route path="/:rolePath/billing" element={<SuperAdminBilling />} />
            <Route path="/:rolePath/lead-sources" element={<LeadSources />} />
            <Route path="/:rolePath/external-integrations" element={<ExternalSoftwareIntegrations />} />
            <Route path="/:rolePath/google-scraper" element={<GoogleScraper />} />
            <Route path="/:rolePath/google-business" element={<GoogleScraper />} />
            <Route path="/:rolePath/meta-onboarding" element={<MetaTechPartnerOnboarding />} />
            <Route path="/:rolePath/meta-partner" element={<MetaTechPartnerOnboarding />} />
          </Route>
        </Route>

        {/* Redirect /dashboard to role-based dashboard */}
        <Route
          path="/dashboard"
          element={
            hasSession ? (
              <Navigate to={`/${activeRolePath}/dashboard`} replace />
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />

        {/* Fallback */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <ToastContainer />
    </>
  )
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AppRoutes />
      </Router>
    </QueryClientProvider>
  )
}

export default App
