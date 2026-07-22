import * as admin from "firebase-admin";
import serviceAccount from './service-account.json';

admin.initializeApp({
    credential: admin.credential.cert(serviceAccount as admin.ServiceAccount)
});

async function createFirstAdmin() {
    const email = 'eazybuka@gmail.com';
    const password = '000000';

    try {
        // Create the user
        const userRecord = await admin.auth().createUser({
            email: email,
            password: password,
            emailVerified: true
        });

        // Set admin claim
        await admin.auth().setCustomUserClaims(userRecord.uid, {
            admin: true,
            role: 'admin'
        });

        // Add to admins collection
        await admin.firestore().collection('admins').doc(userRecord.uid).set({
            email: email,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            isFirstAdmin: true
        });

        console.log(`✅ First admin created: ${email}`);
        console.log(`UID: ${userRecord.uid}`);
        console.log(`⚠️  Change password after first login!`);

    } catch (error) {
        console.error('Error:', error);
    }

    process.exit();
}

createFirstAdmin();