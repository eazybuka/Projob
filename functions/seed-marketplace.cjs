const admin = require("firebase-admin");
const path = require("path");

const serviceAccount = require("./secrete_key.json");

if (!admin.apps.length) {
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
    });
}

const db = admin.firestore();

async function seedMarketplace() {
    console.log("🌱 Starting Marketplace database seed...");

    // 1. Get or find a verified provider
    let providerId = "provider_sample_demo";
    let providerName = "EazyBuka Verified Hardware Hub";
    let providerPhone = "+2348012345678";
    let providerEmail = "eazybuka@gmail.com";
    let providerProfileImage = "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=400&q=80";

    const providersSnap = await db.collection("users").where("role", "==", "provider").limit(1).get();
    if (!providersSnap.empty) {
        const pDoc = providersSnap.docs[0];
        providerId = pDoc.id;
        const pData = pDoc.data();
        providerName = pData.businessName || pData.fullName || pData.displayName || providerName;
        providerPhone = pData.phoneNumber || pData.phone || providerPhone;
        providerEmail = pData.email || providerEmail;
        providerProfileImage = pData.profileImage || pData.photoURL || providerProfileImage;
        console.log(`Found existing provider: ${providerName} (${providerId})`);
    } else {
        console.log(`Using default verified provider profile: ${providerName}`);
    }

    // 2. Categories
    const categories = [
        {
            id: "cat_tools_hardware",
            name: "Tools & Hardware",
            slug: "tools-hardware",
            icon: "Wrench",
            description: "Power tools, hand tools, plumbing and electrical repair kits",
            subcategories: [
                { id: "sub_power_tools", name: "Power Tools", slug: "power-tools" },
                { id: "sub_hand_tools", name: "Hand Tools", slug: "hand-tools" },
                { id: "sub_plumbing_tools", name: "Plumbing Equipment", slug: "plumbing-equipment" },
            ],
            order: 1,
            isActive: true,
        },
        {
            id: "cat_electronics_testing",
            name: "Electronics & Testing",
            slug: "electronics-testing",
            icon: "Cpu",
            description: "Multimeters, diagnostic scanners, soldering gear and testing meters",
            subcategories: [
                { id: "sub_testing_meters", name: "Diagnostic & Multimeters", slug: "diagnostic-multimeters" },
                { id: "sub_soldering_gear", name: "Soldering & Circuit Tools", slug: "soldering-circuit-tools" },
            ],
            order: 2,
            isActive: true,
        },
        {
            id: "cat_beauty_salon",
            name: "Beauty & Salon Equipment",
            slug: "beauty-salon",
            icon: "Sparkles",
            description: "Hair steamers, barber clippers, dryer hoods and aesthetic devices",
            subcategories: [
                { id: "sub_hair_equipment", name: "Hair Styling & Steamers", slug: "hair-styling-steamers" },
                { id: "sub_barber_gear", name: "Pro Clippers & Trimmers", slug: "pro-clippers-trimmers" },
            ],
            order: 3,
            isActive: true,
        },
        {
            id: "cat_home_cleaning",
            name: "Home, Cleaning & Garden",
            slug: "home-cleaning",
            icon: "SprayCan",
            description: "Pressure washers, industrial vacuums, sprayers and cleaning machines",
            subcategories: [
                { id: "sub_pressure_washers", name: "Pressure Washers", slug: "pressure-washers" },
                { id: "sub_industrial_vacuums", name: "Industrial Vacuums", slug: "industrial-vacuums" },
            ],
            order: 4,
            isActive: true,
        },
        {
            id: "cat_catering_kitchen",
            name: "Catering & Commercial Kitchen",
            slug: "catering-kitchen",
            icon: "Utensils",
            description: "Heavy duty blenders, fryers, food processors and warmer displays",
            subcategories: [
                { id: "sub_commercial_blenders", name: "Commercial Blenders", slug: "commercial-blenders" },
                { id: "sub_bakery_fryers", name: "Fryers & Warmers", slug: "fryers-warmers" },
            ],
            order: 5,
            isActive: true,
        },
    ];

    console.log("Adding categories...");
    for (const cat of categories) {
        await db.collection("product_categories").doc(cat.id).set(cat, { merge: true });
    }

    // 3. Products (6 Quality products)
    const products = [
        {
            id: "prod_bosch_cordless_drill",
            providerId,
            providerName,
            providerPhone,
            providerEmail,
            providerProfileImage,
            providerVerified: true,
            providerRating: 4.9,
            title: "Bosch Professional 18V Cordless Hammer Drill & Impact Driver Combo Kit",
            slug: "bosch-professional-18v-cordless-drill-combo-kit",
            shortDescription: "Heavy duty 18V brushless motor with 2x 4.0Ah Li-ion batteries and fast charger in L-BOXX carrying case.",
            description: "Engineered for professional tradesmen, electricians, and carpenters. Features an ultra-durable brushless motor delivering up to 60Nm torque, 20+1 clutch settings, and full metal chuck. Includes LED work light, 2 high-capacity 4.0Ah batteries, rapid charger, and shockproof transport case.",
            categoryId: "cat_tools_hardware",
            categoryName: "Tools & Hardware",
            subcategoryId: "sub_power_tools",
            subcategoryName: "Power Tools",
            brand: "Bosch Professional",
            condition: "new",
            tags: ["bosch", "drill", "cordless", "powertools", "hardware", "impact-driver"],
            price: 145000,
            compareAtPrice: 175000,
            costPrice: 120000,
            stock: 12,
            lowStockThreshold: 3,
            soldCount: 48,
            images: [
                "https://images.unsplash.com/photo-1504148455328-c376907d081c?auto=format&fit=crop&w=1000&q=80",
                "https://images.unsplash.com/photo-1572981779307-38b8cabb2407?auto=format&fit=crop&w=1000&q=80",
                "https://images.unsplash.com/photo-1581147036324-c17ac41dfa6c?auto=format&fit=crop&w=1000&q=80",
            ],
            thumbnailUrl: "https://images.unsplash.com/photo-1504148455328-c376907d081c?auto=format&fit=crop&w=600&q=80",
            hasVariants: true,
            variants: [
                {
                    id: "var_bosch_2ah",
                    title: "Kit with 2x 2.0Ah Compact Batteries",
                    sku: "BSH-18V-2AH",
                    price: 128000,
                    compareAtPrice: 155000,
                    stock: 5,
                    attributes: { battery: "2.0Ah Compact" },
                },
                {
                    id: "var_bosch_4ah",
                    title: "Kit with 2x 4.0Ah High Capacity Batteries",
                    sku: "BSH-18V-4AH",
                    price: 145000,
                    compareAtPrice: 175000,
                    stock: 7,
                    attributes: { battery: "4.0Ah ProCore" },
                },
            ],
            shipping: {
                freeShipping: false,
                shippingFee: 2500,
                estimatedDeliveryDays: "1 - 3 business days",
                pickupAvailable: true,
                pickupAddress: "Shop 14, Federal Hardware Plaza, Ikeja, Lagos",
                nationwideDelivery: true,
            },
            location: {
                state: "Lagos",
                city: "Ikeja",
                lga: "Ikeja",
                address: "Federal Hardware Plaza, Ikeja",
            },
            rating: 4.9,
            reviewCount: 23,
            status: "active",
            featured: true,
            verifiedByAdmin: true,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        {
            id: "prod_fluke_multimeter_115",
            providerId,
            providerName,
            providerPhone,
            providerEmail,
            providerProfileImage,
            providerVerified: true,
            providerRating: 4.9,
            title: "Fluke 115 True-RMS Digital Multimeter for Electrical Technicians",
            slug: "fluke-115-true-rms-digital-multimeter",
            shortDescription: "True-RMS precision AC/DC multimeter with backlit digital display, continuity, resistance, and capacitance testing.",
            description: "The gold standard for field technicians and electricians. Tested for safe use in CAT III 600V environments, provides accurate measurements on non-linear electrical loads, large white LED backlight for dim work sites, and ergonomic compact housing.",
            categoryId: "cat_electronics_testing",
            categoryName: "Electronics & Testing",
            subcategoryId: "sub_testing_meters",
            subcategoryName: "Diagnostic & Multimeters",
            brand: "Fluke",
            condition: "new",
            tags: ["fluke", "multimeter", "electrical", "tester", "diagnostics", "technician"],
            price: 92000,
            compareAtPrice: 110000,
            costPrice: 78000,
            stock: 9,
            lowStockThreshold: 2,
            soldCount: 31,
            images: [
                "https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=1000&q=80",
                "https://images.unsplash.com/photo-1581092335397-9583fe92d232?auto=format&fit=crop&w=1000&q=80",
            ],
            thumbnailUrl: "https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=600&q=80",
            hasVariants: false,
            shipping: {
                freeShipping: true,
                shippingFee: 0,
                estimatedDeliveryDays: "1 - 2 business days",
                pickupAvailable: true,
                pickupAddress: "Plot 8, Commercial Avenue, Yaba, Lagos",
                nationwideDelivery: true,
            },
            location: {
                state: "Lagos",
                city: "Yaba",
                lga: "Lagos Mainland",
                address: "Plot 8, Commercial Avenue, Yaba",
            },
            rating: 4.95,
            reviewCount: 18,
            status: "active",
            featured: true,
            verifiedByAdmin: true,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        {
            id: "prod_mastercraft_pipe_wrench_set",
            providerId,
            providerName,
            providerPhone,
            providerEmail,
            providerProfileImage,
            providerVerified: true,
            providerRating: 4.8,
            title: "Mastercraft Pro Heavy Duty Plumber Pipe Wrench Set (4-Piece: 8\", 10\", 12\", 14\")",
            slug: "mastercraft-pro-heavy-duty-pipe-wrench-set-4-piece",
            shortDescription: "Drop-forged ductile iron pipe wrenches with precision hardened teeth and non-slip I-beam handles.",
            description: "Essential heavy-duty kit for plumbers, pipe fitters, and borehole mechanics. Self-cleaning threads with easily replaceable hook and heel jaws. Resists rounding off rusty fittings and provides maximum leverage under tough field conditions.",
            categoryId: "cat_tools_hardware",
            categoryName: "Tools & Hardware",
            subcategoryId: "sub_plumbing_tools",
            subcategoryName: "Plumbing Equipment",
            brand: "Mastercraft",
            condition: "new",
            tags: ["pipe-wrench", "plumbing", "tools", "wrench", "heavy-duty"],
            price: 38500,
            compareAtPrice: 46000,
            costPrice: 29000,
            stock: 22,
            lowStockThreshold: 4,
            soldCount: 65,
            images: [
                "https://images.unsplash.com/photo-1586864387967-d02ef85d93e8?auto=format&fit=crop&w=1000&q=80",
                "https://images.unsplash.com/photo-1530124566582-a618bc2615dc?auto=format&fit=crop&w=1000&q=80",
            ],
            thumbnailUrl: "https://images.unsplash.com/photo-1586864387967-d02ef85d93e8?auto=format&fit=crop&w=600&q=80",
            hasVariants: false,
            shipping: {
                freeShipping: false,
                shippingFee: 2000,
                estimatedDeliveryDays: "2 - 3 business days",
                pickupAvailable: true,
                pickupAddress: "Bode Thomas Street, Surulere, Lagos",
                nationwideDelivery: true,
            },
            location: {
                state: "Lagos",
                city: "Surulere",
                lga: "Surulere",
                address: "Bode Thomas Street, Surulere",
            },
            rating: 4.8,
            reviewCount: 34,
            status: "active",
            featured: false,
            verifiedByAdmin: true,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        {
            id: "prod_ceramic_hair_steamer",
            providerId,
            providerName,
            providerPhone,
            providerEmail,
            providerProfileImage,
            providerVerified: true,
            providerRating: 4.85,
            title: "Pro Salon Ceramic Ozone Hair & Facial Steamer Stand with Adjustable Hood",
            slug: "pro-salon-ceramic-ozone-hair-steamer-stand",
            shortDescription: "2-in-1 professional salon hair conditioning steamer and facial deep-cleansing mist machine on rolling caster base.",
            description: "High-yield equipment for salon owners and mobile beauty experts. Features thermal protection, 60-minute precision timer, ozone steam switch for deep hair cuticle nourishment and dandruff reduction, plus swivel caster wheels for easy salon mobility.",
            categoryId: "cat_beauty_salon",
            categoryName: "Beauty & Salon Equipment",
            subcategoryId: "sub_hair_equipment",
            subcategoryName: "Hair Styling & Steamers",
            brand: "ProBeauty",
            condition: "new",
            tags: ["salon", "hair-steamer", "beauty", "hairdresser", "spa", "ozone"],
            price: 68000,
            compareAtPrice: 85000,
            costPrice: 52000,
            stock: 6,
            lowStockThreshold: 2,
            soldCount: 19,
            images: [
                "https://images.unsplash.com/photo-1560066984-138dadb4c035?auto=format&fit=crop&w=1000&q=80",
                "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?auto=format&fit=crop&w=1000&q=80",
            ],
            thumbnailUrl: "https://images.unsplash.com/photo-1560066984-138dadb4c035?auto=format&fit=crop&w=600&q=80",
            hasVariants: true,
            variants: [
                {
                    id: "var_white_steamer",
                    title: "Alpine White / Dual Ozone Mode",
                    sku: "STM-OZN-WHT",
                    price: 68000,
                    compareAtPrice: 85000,
                    stock: 4,
                    attributes: { color: "Alpine White" },
                },
                {
                    id: "var_black_steamer",
                    title: "Matte Black / Dual Ozone Mode",
                    sku: "STM-OZN-BLK",
                    price: 72000,
                    compareAtPrice: 89000,
                    stock: 2,
                    attributes: { color: "Matte Black" },
                },
            ],
            shipping: {
                freeShipping: false,
                shippingFee: 3000,
                estimatedDeliveryDays: "1 - 3 business days",
                pickupAvailable: true,
                pickupAddress: "Admiralty Way, Lekki Phase 1, Lagos",
                nationwideDelivery: true,
            },
            location: {
                state: "Lagos",
                city: "Lekki",
                lga: "Eti-Osa",
                address: "Admiralty Way, Lekki Phase 1",
            },
            rating: 4.88,
            reviewCount: 14,
            status: "active",
            featured: true,
            verifiedByAdmin: true,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        {
            id: "prod_karcher_pressure_washer",
            providerId,
            providerName,
            providerPhone,
            providerEmail,
            providerProfileImage,
            providerVerified: true,
            providerRating: 4.9,
            title: "Karcher K2 Compact High Pressure Washer (110 Bar, 360L/h) with Foam Jet Lance",
            slug: "karcher-k2-compact-high-pressure-washer-110-bar",
            shortDescription: "Compact and powerful 110-bar pressure washer for automobile detailing, building exterior washing, and patio cleaning.",
            description: "A favorite tool for auto detailing specialists and facility maintenance contractors. Lightweight, easy to transport, comes with high-pressure gun, 4m high-pressure hose, one-way spray lance, dirt blaster nozzle, and integrated fine mesh water filter.",
            categoryId: "cat_home_cleaning",
            categoryName: "Home, Cleaning & Garden",
            subcategoryId: "sub_pressure_washers",
            subcategoryName: "Pressure Washers",
            brand: "Karcher",
            condition: "new",
            tags: ["karcher", "pressure-washer", "car-wash", "cleaning", "detailing"],
            price: 115000,
            compareAtPrice: 135000,
            costPrice: 95000,
            stock: 8,
            lowStockThreshold: 2,
            soldCount: 42,
            images: [
                "https://images.unsplash.com/photo-1520340356584-f9917d1eea6f?auto=format&fit=crop&w=1000&q=80",
                "https://images.unsplash.com/photo-1607860108855-64acf2078ed9?auto=format&fit=crop&w=1000&q=80",
            ],
            thumbnailUrl: "https://images.unsplash.com/photo-1520340356584-f9917d1eea6f?auto=format&fit=crop&w=600&q=80",
            hasVariants: false,
            shipping: {
                freeShipping: false,
                shippingFee: 3500,
                estimatedDeliveryDays: "1 - 3 business days",
                pickupAvailable: true,
                pickupAddress: "Ahmadu Bello Way, Victoria Island, Lagos",
                nationwideDelivery: true,
            },
            location: {
                state: "Lagos",
                city: "Victoria Island",
                lga: "Eti-Osa",
                address: "Ahmadu Bello Way, Victoria Island",
            },
            rating: 4.92,
            reviewCount: 29,
            status: "active",
            featured: true,
            verifiedByAdmin: true,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        {
            id: "prod_commercial_blender_3200w",
            providerId,
            providerName,
            providerPhone,
            providerEmail,
            providerProfileImage,
            providerVerified: true,
            providerRating: 4.8,
            title: "SilverCrest Pro Commercial Heavy Duty 2L Food & Bean Grinder Blender (3200W)",
            slug: "silvercrest-pro-commercial-blender-3200w",
            shortDescription: "Ultra-heavy-duty 3200W commercial blender with Japanese stainless steel 6-blade assembly for beans, smoothies, and spices.",
            description: "Designed for commercial caterers, restaurants, and busy home kitchens. Effortlessly grinds dried tiger nuts, dry beans for moin-moin, frozen fruits, tough meats, and spices in seconds without water stress. Overheat surge protection and unbreakable 2L BPA-free jar.",
            categoryId: "cat_catering_kitchen",
            categoryName: "Catering & Commercial Kitchen",
            subcategoryId: "sub_commercial_blenders",
            subcategoryName: "Commercial Blenders",
            brand: "SilverCrest",
            condition: "new",
            tags: ["blender", "catering", "kitchen", "commercial", "silvercrest", "grinder"],
            price: 54000,
            compareAtPrice: 65000,
            costPrice: 42000,
            stock: 18,
            lowStockThreshold: 5,
            soldCount: 94,
            images: [
                "https://images.unsplash.com/photo-1570222094114-d054a817e56b?auto=format&fit=crop&w=1000&q=80",
                "https://images.unsplash.com/photo-1589365278144-c9e705f843ba?auto=format&fit=crop&w=1000&q=80",
            ],
            thumbnailUrl: "https://images.unsplash.com/photo-1570222094114-d054a817e56b?auto=format&fit=crop&w=600&q=80",
            hasVariants: false,
            shipping: {
                freeShipping: false,
                shippingFee: 2500,
                estimatedDeliveryDays: "2 - 4 business days",
                pickupAvailable: true,
                pickupAddress: "Wuse Zone 4, Abuja Municipal, FCT",
                nationwideDelivery: true,
            },
            location: {
                state: "Abuja (FCT)",
                city: "Wuse",
                lga: "Abuja Municipal",
                address: "Wuse Zone 4, Abuja",
            },
            rating: 4.86,
            reviewCount: 52,
            status: "active",
            featured: false,
            verifiedByAdmin: true,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
    ];

    console.log("Adding 6 quality products...");
    for (const prod of products) {
        await db.collection("products").doc(prod.id).set(prod, { merge: true });
    }

    console.log("✅ Successfully seeded 5 categories and 6 quality marketplace products!");
}

seedMarketplace()
    .then(() => process.exit(0))
    .catch((err) => {
        console.error("❌ Seeding failed:", err);
        process.exit(1);
    });
