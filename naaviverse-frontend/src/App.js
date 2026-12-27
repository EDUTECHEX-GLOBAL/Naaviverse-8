// [check] CORRECTED App.js - Phase 6 Optimized with React.lazy and Code-Splitting
import React, { Fragment, useEffect, Suspense, lazy } from "react";
import { Helmet } from "react-helmet-async";
import AOS from "aos";
import "aos/dist/aos.css";
import { BrowserRouter, Routes, Route, useLocation } from "react-router-dom";
import axios from "axios";
import ScrollToTop from "./components/ScrollToTop";

/* ================= PUBLIC (Eagerly Loaded) ================= */
import MapsPage from "./pages/MapsPage";
import Loginpage from "./pages/login/loginpage";
import NewHomePage from "./pages/Registration/Home";
import Dashboard from "./pages/dashboard/dashboard";

/* ================= LAZY-LOADED CHUNKS FOR CODE SPLITTING ================= */
/* User Subpages */
const UserProfile = lazy(() => import("./pages/UserProfile"));
const Wallet = lazy(() => import("./pages/Wallet"));
const StepPage = lazy(() => import("./pages/CurrentStep/StepPage"));
const MallProduct = lazy(() => import("./pages/dashboard/MallProduct/MallProduct"));

/* Accountant */
const AccDashboard = lazy(() => import("./pages/accDashbaoard/accDashboard"));
const AccProfile = lazy(() => import("./pages/accProfile/AccProfile"));
const NewStep1 = lazy(() => import("./globalComponents/GlobalDrawer/NewStep1"));
const PathPage = lazy(() => import("./components/Pathview/PathPage"));
const StepsListPage = lazy(() => import("./pages/accDashbaoard/StepsListPage"));
const ServicesListPage = lazy(() => import("./pages/accDashbaoard/ServicesListPage"));

/* Admin */
const AdminLogin = lazy(() => import("./pages/AdminLogin"));
const AdminAccDashbaoard = lazy(() => import("./pages/AdminAccDashbaoard"));
const AdminProfilePage = lazy(() => import("./pages/AdminAccDashbaoard/Profile/profile_page"));

/* Super Admin */
const SuperAdminLogin = lazy(() => import("./AdminDashboard/pages/SuperAdminLogin"));
const AdminDashboard = lazy(() => import("./AdminDashboard/pages/AdminDashboard"));
const HomeDashboard = lazy(() => import("./AdminDashboard/components/Home"));
const ContactList = lazy(() => import("./AdminDashboard/components/ContactList"));
const SubscriptionList = lazy(() => import("./AdminDashboard/components/SubscriptionList"));
const VisitorsList = lazy(() => import("./AdminDashboard/components/VisitorsList"));
const MarketplaceAssistance = lazy(() => import("./AdminDashboard/components/MarketplaceAssistance"));
const ObserverQualityDashboard = lazy(() => import("./AdminDashboard/components/ObserverQualityDashboard"));
const AdminNaliIntelligencePanel = lazy(() => import("./components/AdminNaliIntelligencePanel"));
const MarketplaceGovernance = lazy(() => import("./AdminDashboard/components/MarketplaceGovernance"));

/* Partner & Purchase */
const PurchaseSuccess = lazy(() => import("./pages/PurchaseSuccess"));
const RoutePage = lazy(() => import("./pages/RoutePage/routepage"));
const NaaviExclusivePage = lazy(() => import("./pages/NaaviExclusive/NaaviExclusivePage"));
const PartnerExclusiveDashboard = lazy(() => import("./pages/NaaviExclusive/PartnerExclusiveDashboard"));
const AppRouter = lazy(() => import("./router/AppRouter"));

const BASE_URL = process.env.REACT_APP_API_BASE_URL;

const RouteSuspenseFallback = () => (
  <div style={{ display: "flex", justifyContent: "center", alignItems: "center", height: "60vh", width: "100%" }}>
    <div style={{ fontSize: "14px", color: "#64748b", fontFamily: "sans-serif" }}>Loading module...</div>
  </div>
);

function VisitorLogger() {
  const location = useLocation();

  useEffect(() => {
    const isAdminRoute =
      location.pathname.startsWith("/admin") ||
      location.pathname.startsWith("/admin-dashboard") ||
      location.pathname.startsWith("/admin-login");

    if (isAdminRoute) return;

    axios
      .post(`${BASE_URL}/api/admin-visitors/admin-visitor`)
      .catch(() => { });
  }, [location.pathname]);

  return null;
}

function App() {
  useEffect(() => {
    AOS.init({
      duration: 1200,
      once: false,
    });
  }, []);

  return (
    <Fragment>
      <Helmet>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Helmet>

      <BrowserRouter>
        <VisitorLogger />
        <ScrollToTop />
        <Suspense fallback={<RouteSuspenseFallback />}>
          <Routes>

            {/* ================= PUBLIC ================= */}
            <Route path="/login" element={<Loginpage />} />
            <Route path="/partner/login" element={<Loginpage initialType="Partner" />} />
            <Route path="/register" element={<NewHomePage />} />
            <Route path="/maps" element={<MapsPage />} />

            {/* ================= USER DASHBOARD ================= */}
            <Route path="/dashboard/users" element={<Dashboard />} />
            <Route path="/dashboard/users/profile" element={<UserProfile />} />
            <Route path="/dashboard/users/paths" element={<Dashboard />} />
            <Route path="/dashboard/users/my-journey" element={<Dashboard />} />
            <Route path="/dashboard/users/current-step" element={<Dashboard />} />
            <Route path="/dashboard/users/transactions" element={<Dashboard />} />
            <Route path="/dashboard/users/purchases" element={<Dashboard />} />
            <Route path="/dashboard/users/mentors" element={<Dashboard />} />
            <Route path="/dashboard/users/wallet" element={<Wallet />} />
            <Route path="/dashboard/users/notifications" element={<Dashboard />} />
            <Route path="/dashboard/users/home" element={<Dashboard />} />

            {/* Marketplace MUST be before /:id wildcard so it doesn't get caught by MallProduct */}
            <Route path="/dashboard/users/Marketplace" element={<Dashboard />} />

            {/* This wildcard catches everything else like /dashboard/users/some-product-code */}
            <Route path="/dashboard/users/:id" element={<MallProduct />} />

            {/* ================= PATH / STEP ================= */}
            <Route path="/dashboard/path/:id" element={<PathPage />} />
            <Route path="/dashboard/step/:id" element={<StepPage />} />
            <Route path="/paths/:pathId/steps" element={<StepsListPage />} />

            {/* ================= SERVICES ROUTES ================= */}
            <Route path="/services/all" element={<ServicesListPage />} />

            {/* ================= ACCOUNTANT ================= */}
            <Route path="/dashboard/accountants" element={<AccDashboard />}>
              <Route index element={<AccDashboard />} />
              <Route path="home" element={<AccDashboard />} />
              <Route path="crm" element={<AccDashboard />} />
              <Route path="paths" element={<AccDashboard />} />
              <Route path="steps" element={<AccDashboard />} />
              <Route path="marketplace" element={<AccDashboard />} />
              <Route path="feedback" element={<AccDashboard />} />
              <Route path="path/:id/create-step" element={<NewStep1 />} />
              <Route path="path/:id" element={<PathPage />} />
            </Route>

            <Route path="/dashboard/accountants/profile" element={<AccProfile />} />

            {/* ================= ADMIN ================= */}
            <Route path="/admin/login" element={<AdminLogin />} />
            <Route path="/admin/dashboard/profile" element={<AdminProfilePage />} />

            <Route path="/admin/dashboard/accountants" element={<AdminAccDashbaoard />} />
            <Route path="/admin/dashboard/crm" element={<AdminAccDashbaoard />} />
            <Route path="/admin/dashboard/paths" element={<AdminAccDashbaoard />} />
            <Route path="/admin/dashboard/steps" element={<AdminAccDashbaoard />} />
            <Route path="/admin/dashboard/marketplace" element={<AdminAccDashbaoard />} />
            <Route path="/admin/dashboard/subscriptions" element={<AdminAccDashbaoard />} />
            <Route path="/admin/dashboard/feedback" element={<AdminAccDashbaoard />} />
            <Route path="/admin/dashboard/internal-partners" element={<AdminAccDashbaoard />} />
            <Route path="/admin/dashboard/academic-reviews" element={<AdminAccDashbaoard />} />
            <Route path="/admin/dashboard/continuous-improvement" element={<AdminAccDashbaoard />} />
            <Route path="/admin/dashboard/research-intelligence" element={<AdminAccDashbaoard />} />

            {/* ================= SUPER ADMIN ================= */}
            <Route path="/admin-login" element={<SuperAdminLogin />} />
            <Route path="/admin-dashboard" element={<AdminDashboard />}>
              <Route path="admin-home" element={<HomeDashboard />} />
              <Route path="admin-contact" element={<ContactList />} />
              <Route path="admin-subscribe" element={<SubscriptionList />} />
              <Route path="admin-visitors" element={<VisitorsList />} />
              <Route path="admin-marketplace-assistance" element={<MarketplaceAssistance />} />
              <Route path="admin-observer-quality" element={<ObserverQualityDashboard />} />
              <Route path="admin-nali-intelligence" element={<AdminNaliIntelligencePanel />} />
              <Route path="admin-marketplace" element={<MarketplaceGovernance />} />
            </Route>

            {/* ================= PURCHASE ================= */}
            <Route path="/purchase/success" element={<PurchaseSuccess />} />

            {/* ================= NAAVI EXCLUSIVE (External Partner Checkout) ================= */}
            <Route path="/naavi-exclusive" element={<NaaviExclusivePage />} />
            <Route path="/naavi-exclusive/:partnerId" element={<NaaviExclusivePage />} />
            <Route path="/partner/exclusive-dashboard" element={<PartnerExclusiveDashboard />} />
            <Route path="/partner/exclusive-dashboard/:tab" element={<PartnerExclusiveDashboard />} />

            {/* ================= FALLBACK ================= */}
            <Route path="/*" element={<AppRouter />} />
            <Route path="*" element={<RoutePage />} />

          </Routes>
        </Suspense>
      </BrowserRouter>
    </Fragment>
  );
}

export default App;
