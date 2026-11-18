import Sidebar from "../components/common/SIdeBar";
import OrderDetails from "../components/orders/OrderDetails";
import VerificationDetailsPanel from "../components/verification/VerificationDetailsPanel";
import VerificationDetails from "../pages/client/VerificationDetails";
import WalletsDetailsPanel from "../components/wallets/WalletsDetailsPanel";
import AuthLayout from "../Layout/AuthLayout";
import Login from "../pages/client/auth/Login";
import Register from "../pages/client/auth/Register";
import EventDetails from "../pages/client/EventDetails";
import { Events } from "../pages/client/Events";
import { Courses } from "../pages/client/Courses";
import CourseDetails from "../pages/client/CourseDetails";
import HomePage from "../pages/client/HomePage";
import { Orders } from "../pages/client/Orders";
import UserDetails from "../pages/client/UserDetails";
import { Users } from "../pages/client/Users";
import Verification from "../pages/client/Verification";
import { Wallet } from "../pages/client/Wallet";
import ProtectedRoute from "./ProtectedRoute";
import ServicePage from "../pages/client/services/service.jsx";
import AdminAddServicePage from "@/pages/client/services/addService.jsx";
import AdminServiceDetailsPage from "@/pages/client/services/servicesDetails.jsx";
import AdminEditServicePage from "@/pages/client/services/editSevice.jsx";
import FieldExpertsPage from "../pages/client/FieldExperts.jsx";
import ConsultationTrackingDetails from "../components/consultations/ConsultationTrackingDetails.jsx";
import RouteErrorBoundary from "../components/common/RouteErrorBoundary.jsx";
import MarketplaceAdminPage from "../pages/client/Marketplace.jsx";
import Treasury from "../pages/client/Treasury.jsx";
import AccountDeletions from "../pages/client/AccountDeletions.jsx";
export const adminRoutes = [
    {
        path: "/",
        element: <Sidebar />,
        errorElement: <RouteErrorBoundary />,
        children: [
            {
                path: "",
                element: (
                    <ProtectedRoute>
                        <HomePage />
                    </ProtectedRoute>
                ),
            },
            {
                path: "users",
                element:
                    <ProtectedRoute>
                        <Users />
                    </ProtectedRoute>
                ,
            },
            {
                path: "account-deletions",
                element:
                    <ProtectedRoute>
                        <AccountDeletions />
                    </ProtectedRoute>
            },
            {
                path: "users/:userId",
                element:
                    <ProtectedRoute>
                        <UserDetails />
                    </ProtectedRoute>
            },
            {
                path: "verify",
                element:
                    <ProtectedRoute>
                        <Verification />
                    </ProtectedRoute>
            },
            {
                path: "verify/:userId",
                element:
                    <ProtectedRoute>
                        <VerificationDetails />
                    </ProtectedRoute>
            },
            {
                path: "wallets",
                element:
                    <ProtectedRoute>
                        <Wallet />
                    </ProtectedRoute>
                ,
            },
            {
                path: "treasury",
                element:
                    <ProtectedRoute>
                        <Treasury />
                    </ProtectedRoute>
                ,
            },

            {
                path: "services",
                element:
                    <ProtectedRoute>
                        <ServicePage />
                    </ProtectedRoute>
                ,
            },

            {
                path: "services/add",
                element:
                    <ProtectedRoute>
                        <AdminAddServicePage/>
                    </ProtectedRoute>
                ,
            },

            {
                path: "services/:id",
                element: <ProtectedRoute><AdminServiceDetailsPage/></ProtectedRoute>,
            },

            //
            {
                path: "services/edit/:id",
                element: <ProtectedRoute><AdminEditServicePage/></ProtectedRoute>,
            },
            {
                path: "wallets/:userId",
                element:
                    <ProtectedRoute>
                        <WalletsDetailsPanel />
                    </ProtectedRoute>
                ,
            },
            {
                path: "events",
                element:
                    <ProtectedRoute>
                        <Events />
                    </ProtectedRoute>
            },
            {
                path: "events/:userId",
                element:
                    <ProtectedRoute>

                        <EventDetails />
                    </ProtectedRoute>,
            },
            {
                path: "orders",
                element:
                    <ProtectedRoute>
                        <Orders />
                    </ProtectedRoute>
                ,
            },
            {
                path: "orders/:orderId",
                element:
                    <ProtectedRoute>
                        <OrderDetails />
                    </ProtectedRoute>
            },
            {
                path: "courses",
                element:
                    <ProtectedRoute>
                        <Courses />
                    </ProtectedRoute>
                ,
            },
            {
                path: "courses/:courseId",
                element:
                    <ProtectedRoute>
                        <CourseDetails />
                    </ProtectedRoute>
            },
            {
                path: "field-experts",
                element: (
                    <ProtectedRoute>
                        <FieldExpertsPage />
                    </ProtectedRoute>
                ),
            },
            {
                path: "field-experts/consultation/:orderId",
                element: (
                    <ProtectedRoute>
                        <ConsultationTrackingDetails />
                    </ProtectedRoute>
                ),
            },
            {
                path: "marketplace",
                element: (
                    <ProtectedRoute>
                        <MarketplaceAdminPage />
                    </ProtectedRoute>
                ),
            },
        ],
    },
    {
        path: "/auth",
        element: <AuthLayout />,
        errorElement: <RouteErrorBoundary />,
        children: [
            { path: "register", element: <Register /> },
            { path: "login", element: <Login /> },
        ],
    },
];
