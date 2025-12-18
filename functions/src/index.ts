import * as admin from "firebase-admin";
import * as nodemailer from "nodemailer";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import * as logger from "firebase-functions/logger";

admin.initializeApp();

// Initialize Firestore - Standard mode uses (default) database automatically
const firestore = admin.firestore();
firestore.settings({
    ignoreUndefinedProperties: true,
});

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
    locationEnabled: boolean;
    notificationsEnabled: boolean;
    provider: string;
}

// Create user document and collections after phone verification
export const createUserCollections = onCall<CreateUserCollectionsData>(
    {
        region: "us-central1"  // Valid Cloud Functions region
    },
    async (request) => {
        // Verify the user is authenticated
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
            locationEnabled,
            notificationsEnabled,
            provider,
        } = request.data;

        // Validate that location and notifications are enabled
        if (!locationEnabled || !notificationsEnabled) {
            throw new HttpsError(
                "failed-precondition",
                "Location and notifications must be enabled to continue"
            );
        }

        const userId = request.auth.uid;
        const batch = firestore.batch();

        try {
            // 1. User Collection
            const userRef = firestore.collection("users").doc(userId);
            batch.set(userRef, {
                userId,
                firstName,
                lastName,
                email,
                provider,
                phoneNumber,
                gender: gender || null,
                referralCode: referralCode || null,
                locationEnabled,
                notificationsEnabled,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                isActive: true,
                profileComplete: false,
            });

            // 2. Services Collection (user's services)
            const servicesRef = firestore.collection("services").doc(userId);
            batch.set(servicesRef, {
                userId,
                services: [],
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            // 3. Field Expert Collection (if user becomes an expert)
            const fieldExpertRef = firestore.collection("fieldExperts").doc(userId);
            batch.set(fieldExpertRef, {
                userId,
                isExpert: false,
                expertise: [],
                rating: 0,
                totalReviews: 0,
                completedJobs: 0,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            // 4. Events Collection (user's events)
            const eventsRef = firestore.collection("events").doc(userId);
            batch.set(eventsRef, {
                userId,
                events: [],
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            // 5. Bookings Collection (user's bookings)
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

            // 6. Wallet Collection (user's wallet)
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

            // 7. Settings Collection (user's settings)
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

            // Commit all changes
            await batch.commit();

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
        region: "us-central1"  // Valid Cloud Functions region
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
            // Update auth email
            await admin.auth().updateUser(userId, { email });

            // Update Firestore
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