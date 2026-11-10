import { useDashboardSummary } from "@/hooks/use-dashboard-summary";
import { useMarketplaceProducts } from "@/hooks/use-marketplace-products";
import { DashboardHero } from "./components/dashboard-hero";
import { PromoCards } from "./components/promo-cards";
import { NextSteps } from "./components/next-steps";
import { ShopByCategory } from "./components/shop-by-category";
import { ProductRails } from "./components/product-rails";
import { TopStores } from "./components/top-stores";
import { EventsSection } from "./components/events-section";
import { CoursesSection } from "./components/courses-section";
import { ExpertBanner } from "./components/expert-banner";
import { UpcomingSchedule } from "./components/upcoming-schedule";
import { WhyEazyBuka } from "./components/why-eazybuka";
import { CommunityReviews } from "./components/community-reviews";

/**
 * User dashboard, ordered by launch priority: search and the user's account,
 * then Marketplace → Events → Courses → Consultations. Sections with nothing
 * to show render nothing, so a new account isn't a wall of empty cards.
 */
function HomePage() {
    const summary = useDashboardSummary();
    const { products, loading: productsLoading } = useMarketplaceProducts();

    return (
        <div className="mx-auto w-full max-w-7xl space-y-8 px-3 pb-16 sm:space-y-12 sm:px-4 md:px-6">
            <div className="space-y-4">
                <DashboardHero summary={summary} />
                <PromoCards />
            </div>
            <NextSteps summary={summary} />
            <UpcomingSchedule summary={summary} />
            <ShopByCategory />
            <ProductRails products={products} loading={productsLoading} />
            <TopStores products={products} />
            <EventsSection />
            <CoursesSection />
            <ExpertBanner />
            <WhyEazyBuka />
            <CommunityReviews />
        </div>
    );
}

export default HomePage;
