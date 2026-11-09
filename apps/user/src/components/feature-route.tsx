import { Navigate, Outlet } from "react-router-dom";
import type { FeatureKey } from "@easybuka/shared";
import { featureEnabled } from "@/lib/features";

/**
 * Route guard for features that ship dark (see `@easybuka/shared` features).
 *
 * While the feature is off, every route under it redirects to the dashboard, so
 * old deep links (push notifications, emails, bookmarks) land somewhere useful
 * instead of a half-working flow. The pages themselves stay in the bundle,
 * ready for the release that switches the flag on.
 */
function FeatureRoute({ feature, fallback = "/dashboard" }: { feature: FeatureKey; fallback?: string }) {
    if (!featureEnabled(feature)) {
        return <Navigate to={fallback} replace />;
    }
    return <Outlet />;
}

export default FeatureRoute;
