// First: start error reporting before anything else can throw.
import { rootErrorHandlers } from "./lib/sentry";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "./index.css";
import { createBrowserRouter, RouterProvider } from "react-router-dom";

import { adminRoutes } from "./routes/AdminRoutes";
import { Toaster } from "react-hot-toast";
import AuthContextProvider from "./context/AuthContext";
import GlobalContextProvider from "./context/GlobalContext";

const router = createBrowserRouter([...adminRoutes]);

createRoot(document.getElementById("root"), rootErrorHandlers).render(
    <StrictMode>
        <AuthContextProvider>
            <GlobalContextProvider>
                <RouterProvider router={router} />
                <Toaster />
            </GlobalContextProvider>
        </AuthContextProvider>
    </StrictMode>
);
