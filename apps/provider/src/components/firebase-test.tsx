// src/components/FirebaseTest.tsx
import { useEffect, useState } from 'react';
import { db } from '@/config/firebase';
import { collection, getDocs } from 'firebase/firestore';

function FirebaseTest() {
    const [status, setStatus] = useState('Testing...');

    useEffect(() => {
        const testConnection = async () => {
            try {
                // Test Firestore connection
                const testCollection = collection(db, 'test');
                await getDocs(testCollection);

                setStatus('✅ Firebase connected successfully!');
                console.log('Firebase Config:', {
                    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
                    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN
                });
            } catch (error: any) {
                setStatus('❌ Firebase connection failed: ' + error.message);
                console.error('Firebase error:', error);
            }
        };

        testConnection();
    }, []);

    return (
        <div style={{
            padding: '20px',
            background: '#f0f0f0',
            margin: '20px',
            borderRadius: '8px'
        }}>
            <h3>Firebase Connection Test</h3>
            <p>{status}</p>
        </div>
    );
}

export default FirebaseTest;