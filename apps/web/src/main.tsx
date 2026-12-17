import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { AppShell } from './components/layout/AppShell';
import { ErrorBoundary } from './components/common/ui';
import { LandingPage } from './features/landing/LandingPage';
import { AcceptInvitePage, ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage, VerifyEmailPage } from './features/auth/pages';
import { ProjectsPage } from './features/projects/ProjectsPage';
import { EditorPage } from './features/editor/EditorPage';
import { MaterialsPage } from './features/catalog/MaterialsPage';
import { InventoryPage } from './features/inventory/InventoryPage';
import { TeamPage } from './features/team/TeamPage';
import { BillingPage } from './features/billing/BillingPage';
import { ProfilePage } from './features/profile/ProfilePage';
import { SharedProjectPage } from './features/shared/SharedProjectPage';
import { PricingPage } from './features/pricing/PricingPage';
import { AdminPage } from './features/admin/AdminPage';
import { ContactPage, PrivacyPage, RefundsPage, ShippingPage, TermsPage } from './features/legal/LegalPages';
import './styles.css';

const router = createBrowserRouter([
  { path: '/', element: <LandingPage /> },
  { path: '/pricing', element: <PricingPage /> },
  { path: '/terms', element: <TermsPage /> },
  { path: '/privacy', element: <PrivacyPage /> },
  { path: '/refunds', element: <RefundsPage /> },
  { path: '/shipping', element: <ShippingPage /> },
  { path: '/contact', element: <ContactPage /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/register', element: <RegisterPage /> },
  { path: '/verify-email', element: <VerifyEmailPage /> },
  { path: '/forgot-password', element: <ForgotPasswordPage /> },
  { path: '/reset-password', element: <ResetPasswordPage /> },
  { path: '/accept-invite', element: <AcceptInvitePage /> },
  { path: '/shared/:token', element: <SharedProjectPage /> },
  {
    path: '/app',
    element: <AppShell />,
    children: [
      { index: true, element: <ProjectsPage /> },
      { path: 'projects/:id', element: <EditorPage /> },
      { path: 'materials', element: <MaterialsPage /> },
      { path: 'inventory', element: <InventoryPage /> },
      { path: 'team', element: <TeamPage /> },
      { path: 'billing', element: <BillingPage /> },
      { path: 'profile', element: <ProfilePage /> },
      { path: 'admin', element: <AdminPage /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <RouterProvider router={router} />
    </ErrorBoundary>
  </StrictMode>,
);
