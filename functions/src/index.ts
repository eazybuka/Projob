import * as admin from "firebase-admin";
import * as nodemailer from "nodemailer";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import * as logger from "firebase-functions/logger";

// Import Google Cloud Vision
import { ImageAnnotatorClient } from '@google-cloud/vision';
// Stream Video server SDK — used to mint short-lived user tokens for in-app calls.
import { StreamClient } from '@stream-io/node-sdk';
admin.initializeApp();

const firestore = admin.firestore();
firestore.settings({
    ignoreUndefinedProperties: true,
});

let visionClient: ImageAnnotatorClient | null = null;

function getVisionClient() {
    if (!visionClient) {
        visionClient = new ImageAnnotatorClient();
    }
    return visionClient;
}

// Configure your email transporter
const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
        user: "eazybuka@gmail.com",
        pass: "avng paeb ktvb nshb",
    },
});

// Send welcome email when a new user document is created
export const sendWelcomeEmail = onDocumentCreated(
    {
        document: "users/{userId}",
        region: "us-central1"
    },
    async (event) => {
        const snapshot = event.data;
        if (!snapshot) {
            logger.log("No data associated with the event");
            return;
        }

        const userData = snapshot.data();
        const email = userData.email;
        const displayName = `${userData.firstName} ${userData.lastName}` || "User";

        if (!email) {
            logger.log("No email for user");
            return;
        }

        const mailOptions = {
            from: "Easy Buka <eazybuka@gmail.com>",
            to: email,
            subject: "Welcome to Easy Buka! 🎉",
            html: `
      <!DOCTYPE html>
      <html>
        <head>
          <style>
            body {
              font-family: Arial, sans-serif;
              line-height: 1.6;
              color: #333;
            }
            .container {
              max-width: 600px;
              margin: 0 auto;
              padding: 20px;
              background-color: #f9f9f9;
            }
            .header {
              background-color: #FFDB58;
              padding: 30px;
              text-align: center;
              border-radius: 10px 10px 0 0;
            }
            .content {
              background-color: white;
              padding: 30px;
              border-radius: 0 0 10px 10px;
            }
            .button {
              display: inline-block;
              padding: 12px 30px;
              background-color: #FFDB58;
              color: #333;
              text-decoration: none;
              border-radius: 5px;
              margin-top: 20px;
            }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1 style="margin: 0; color: #333;">Welcome to Easy Buka!</h1>
            </div>
            <div class="content">
              <p>Hi ${displayName},</p>
              <p>Welcome to Easy Buka! We're thrilled to have you on board.</p>
              <p>You've successfully created your account and can now access all our amazing services.</p>
              <p>Here's what you can do next:</p>
              <ul>
                <li>Complete your profile</li>
                <li>Browse available services</li>
                <li>Book field experts</li>
                <li>Manage your bookings and wallet</li>
              </ul>
              <p>If you have any questions or need assistance, feel free to reach out to our support team.</p>
              <a href="https://your-app-url.com/dashboard" class="button">Go to Dashboard</a>
              <p style="margin-top: 30px;">Best regards,<br>The Easy Buka Team</p>
            </div>
          </div>
        </body>
      </html>
    `,
        };

        try {
            await transporter.sendMail(mailOptions);
            logger.log("Welcome email sent to:", email);
        } catch (error) {
            logger.error("Error sending welcome email:", error);
        }
    }
);

interface CreateUserCollectionsData {
    firstName: string;
    lastName: string;
    email: string;
    phoneNumber: string;
    gender?: string;
    referralCode?: string;
    location: {
        latitude: number;
        longitude: number;
        accuracy: number;
    };
    locationEnabled: boolean;
    notificationsEnabled: boolean;
    role: string;
}

export const createUserCollections = onCall<CreateUserCollectionsData>(
    {
        region: "us-central1"
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError(
                "unauthenticated",
                "User must be authenticated"
            );
        }

        const {
            firstName,
            lastName,
            email,
            phoneNumber,
            gender,
            referralCode,
            location,
            locationEnabled,
            notificationsEnabled,
            role,
        } = request.data;

        // Validate required permissions
        if (!locationEnabled || !notificationsEnabled) {
            throw new HttpsError(
                "failed-precondition",
                "Location and notifications must be enabled to continue"
            );
        }

        // Validate location data
        if (!location || isNaN(location.latitude) ||
            isNaN(location.longitude)) {
            throw new HttpsError(
                "invalid-argument",
                "Valid location coordinates are required"
            );
        }

        if (location.latitude < -90 || location.latitude > 90) {
            throw new HttpsError(
                "invalid-argument",
                "Invalid latitude value"
            );
        }

        if (location.longitude < -180 || location.longitude > 180) {
            throw new HttpsError(
                "invalid-argument",
                "Invalid longitude value"
            );
        }

        const userId = request.auth.uid;
        const batch = firestore.batch();

        try {
            const geoPoint = new admin.firestore.GeoPoint(
                location.latitude,
                location.longitude
            );

            const userRef = firestore.collection("users").doc(userId);
            batch.set(userRef, {
                userId,
                firstName,
                lastName,
                email,
                role,
                phoneNumber,
                gender: gender || null,
                referralCode: referralCode || null,

                // Location data
                location: geoPoint,
                locationAccuracy: location.accuracy,
                locationUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),

                verified: false,
                locationEnabled,
                notificationsEnabled,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                isActive: true,
                profileComplete: false,
            });

            const servicesRef = firestore.collection("services").doc(userId);
            batch.set(servicesRef, {
                userId,
                verified: false,
                verifying: false,
                verifiedServices: [],
                amountEarned: 0,
                upcomingBookingsCount: 0,
                completedBookingsCount: 0,
                incomingBookings: [],
                upcomingBookings: [],
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            const fieldExpertRef = firestore.collection("field-experts").doc(userId);
            batch.set(fieldExpertRef, {
                userId,
                expertise: [],
                rating: 0,
                totalReviews: 0,
                verified: false,
                amountEarned: 0,
                courses: [],
                upcomingConsultations: [],
                upcomingExams: [],
                bookings: [],
                completedExams: [],
                completedConsultations: [],
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            const eventsRef = firestore.collection("events").doc(userId);
            batch.set(eventsRef, {
                userId,
                events: [],
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            const bookingsRef = firestore.collection("bookings").doc(userId);
            batch.set(bookingsRef, {
                userId,
                bookings: [],
                totalBookings: 0,
                activeBookings: 0,
                completedBookings: 0,
                cancelledBookings: 0,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            const walletRef = firestore.collection("wallets").doc(userId);
            batch.set(walletRef, {
                userId,
                balance: 0,
                currency: "NGN",
                transactions: [],
                totalEarnings: 0,
                totalSpending: 0,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            const settingsRef = firestore.collection("settings").doc(userId);
            batch.set(settingsRef, {
                userId,
                notifications: {
                    email: true,
                    push: notificationsEnabled,
                    sms: false,
                },
                privacy: {
                    profileVisibility: "public",
                    showEmail: false,
                    showPhoneNumber: false,
                },
                language: "en",
                theme: "light",
                locationServices: locationEnabled,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            // If provider, create active provider entry for faster nearby queries
            if (role === "provider") {
                const activeProviderRef = firestore.collection("activeProviders").doc(userId);
                batch.set(activeProviderRef, {
                    userId,
                    location: geoPoint,
                    isAvailable: true,
                    isOnline: false,
                    locationUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                });
            }

            await batch.commit();

            logger.log(`User collections created for ${userId} with location: ${location.latitude}, ${location.longitude}`);

            return {
                success: true,
                message: "User collections created successfully",
                userId,
            };
        } catch (error) {
            logger.error("Error creating user collections:", error);
            throw new HttpsError(
                "internal",
                "Failed to create user collections"
            );
        }
    }
);

interface UpdateUserEmailData {
    email: string;
}

// Update user email after phone verification
export const updateUserEmail = onCall<UpdateUserEmailData>(
    {
        region: "us-central1"
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError(
                "unauthenticated",
                "User must be authenticated"
            );
        }

        const { email } = request.data;
        const userId = request.auth.uid;

        try {
            await admin.auth().updateUser(userId, { email });

            await firestore.collection("users").doc(userId).update({
                email,
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            return { success: true };
        } catch (error) {
            logger.error("Error updating email:", error);
            throw new HttpsError(
                "internal",
                "Failed to update email"
            );
        }
    }
);


// NEW: Google Cloud Vision API Functions

interface ExtractTextData {
    imageBase64: string;
}

// Extract text from image using Google Cloud Vision
export const extractTextFromImage = onCall<ExtractTextData>(
    {
        region: "us-central1"
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError(
                "unauthenticated",
                "User must be authenticated to use OCR"
            );
        }

        const { imageBase64 } = request.data;

        if (!imageBase64) {
            throw new HttpsError(
                "invalid-argument",
                "Image data is required"
            );
        }

        try {
            logger.log(`Processing OCR for user: ${request.auth.uid}`);

            // Get Vision client (lazy initialization)
            const client = getVisionClient();

            // Prepare the image for Vision API
            const visionRequest = {
                image: {
                    content: imageBase64,
                },
                features: [
                    {
                        type: 'DOCUMENT_TEXT_DETECTION',
                        maxResults: 1,
                    },
                ],
            };

            // Call Vision API
            const [result] = await client.annotateImage(visionRequest);
            const fullTextAnnotation = result.fullTextAnnotation;

            if (!fullTextAnnotation) {
                logger.log("No text detected in image");
                return {
                    success: false,
                    text: '',
                    message: 'No text detected in image',
                };
            }

            const extractedText = fullTextAnnotation.text;

            return {
                success: true,
                text: extractedText,
                message: 'Text extracted successfully',
            };

        } catch (error: any) {
            logger.error('Vision API Error:', error);
            throw new HttpsError(
                'internal',
                'Failed to extract text from image',
                error.message
            );
        }
    }
);

// Extract date from document image using Google Cloud Vision
export const extractDateFromDocument = onCall<ExtractTextData>(
    {
        region: "us-central1"
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError(
                "unauthenticated",
                "User must be authenticated"
            );
        }

        const { imageBase64 } = request.data;

        if (!imageBase64) {
            throw new HttpsError(
                "invalid-argument",
                "Image data is required"
            );
        }

        try {
            logger.log(`Processing date extraction for user: ${request.auth.uid}`);

            // Get Vision client (lazy initialization)
            const client = getVisionClient();

            // Call Vision API
            const visionRequest = {
                image: { content: imageBase64 },
                features: [{ type: 'DOCUMENT_TEXT_DETECTION' }],
            };

            const [result] = await client.annotateImage(visionRequest);
            const text = result.fullTextAnnotation?.text || '';

            if (!text) {
                logger.log("No text detected");
                return {
                    success: false,
                    text: '',
                    dates: [],
                    message: 'No text detected in image',
                };
            }

            logger.log(`Extracted text length: ${text.length} characters`);

            // Extract dates using regex patterns
            const datePatterns = [
                // Expiry patterns
                /(?:exp(?:iry)?\.?\s*(?:date)?\.?\s*:?\s*)(\d{1,2}[\s/-]*\d{1,2}(?:[\s/-]*\d{2,4})?)/gi,
                /(?:valid\s+until|expires?|expiry)[\s:]+(\d{1,2}[\s/-]*\d{1,2}(?:[\s/-]*\d{2,4})?)/gi,
                // General date patterns
                /(\d{1,2}[\s/-]+\d{1,2}[\s/-]+\d{2,4})/g,
                /(\d{2}[\s/-]+\d{2})/g, // MM/YY format
            ];

            const foundDates: string[] = [];

            datePatterns.forEach(pattern => {
                const matches = text.matchAll(pattern);
                for (const match of matches) {
                    const dateStr = match[1] || match[0];
                    if (dateStr && dateStr.trim()) {
                        foundDates.push(dateStr.trim());
                    }
                }
            });

            // Remove duplicates
            const uniqueDates = [...new Set(foundDates)];

            logger.log(`Found ${uniqueDates.length} potential dates`);

            return {
                success: true,
                text: text,
                dates: uniqueDates,
                message: uniqueDates.length > 0
                    ? `Found ${uniqueDates.length} potential date(s)`
                    : 'No dates detected',
            };

        } catch (error: any) {
            logger.error('Vision API Error:', error);
            throw new HttpsError(
                'internal',
                'Failed to extract dates',
                error.message
            );
        }
    }
);

// ==========================================
// STREAM VIDEO — token minting for in-app consultation calls
// ==========================================
// The web app never sees the Stream API secret; it calls this to get a short-lived
// user token (plus the public API key). Issuance is gated to the order's participants
// (client or the assigned expert/provider), so only a real party can join the call.
//
// Requires two secrets, set the same way as PAYSTACK_SECRET_KEY:
//   npx firebase functions:secrets:set STREAM_API_KEY
//   npx firebase functions:secrets:set STREAM_API_SECRET
//
// Cross-app contract: both apps join Stream call type "default", id
// `consult-<requestId>`, each minting its own token for its own uid via this callable.

interface StreamTokenData {
    orderId: string;
}

export const getStreamVideoToken = onCall<StreamTokenData>(
    {
        region: "us-central1",
        secrets: ["STREAM_API_KEY", "STREAM_API_SECRET"],
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "User must be authenticated");
        }

        const userId = request.auth.uid;
        const { orderId } = request.data;

        if (!orderId) {
            throw new HttpsError("invalid-argument", "orderId is required");
        }

        try {
            const snap = await firestore.collection("orders").doc(orderId).get();
            if (!snap.exists) {
                throw new HttpsError("not-found", "Order not found");
            }
            const order = snap.data() as Record<string, any>;

            if (order.orderType !== "consultation") {
                throw new HttpsError("failed-precondition", "Not a consultation order");
            }

            // Ownership gate: the caller must be a party to this order. Consultation
            // orders carry the client as `userId` and the expert as `expertId` /
            // `providerId` (field naming varies across older docs), so accept any.
            const isParticipant =
                userId === order.userId ||
                userId === order.expertId ||
                userId === order.providerId;
            if (!isParticipant) {
                throw new HttpsError("permission-denied", "Not a participant in this order");
            }

            // Trim: secrets set via the CLI often pick up a trailing newline (e.g. a
            // piped value on Windows), which would corrupt both the WS api_key query
            // param and the JWT signature.
            const apiKey = (process.env.STREAM_API_KEY || "").trim();
            const apiSecret = (process.env.STREAM_API_SECRET || "").trim();
            if (!apiKey || !apiSecret) {
                throw new HttpsError("failed-precondition", "Stream credentials are not configured");
            }

            const client = new StreamClient(apiKey, apiSecret);

            // Keep the Stream-side display name fresh, but don't let a failure here block
            // the token (the call can still proceed with a stale/absent name).
            const displayName =
                userId === order.userId
                    ? order.userName || "User"
                    : order.expertName || order.providerName || "Expert";
            try {
                await client.upsertUsers([{ id: userId, name: displayName, role: "user" }]);
            } catch (e) {
                logger.warn("getStreamVideoToken: upsertUsers failed (non-fatal):", e);
            }

            // Validity = booked window + 30 min buffer, clamped to [1h, 24h].
            const hours = Number(order.hours) > 0 ? Number(order.hours) : 1;
            const validity = Math.min(Math.max(hours * 3600 + 1800, 3600), 86400);
            const token = client.generateUserToken({
                user_id: userId,
                validity_in_seconds: validity,
            });

            return { apiKey, token, userId };
        } catch (e: any) {
            if (e instanceof HttpsError) throw e;
            logger.error("❌ getStreamVideoToken error:", e);
            throw new HttpsError("internal", "Failed to create video token");
        }
    }
);