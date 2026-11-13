import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "@/config/firebase";

interface ChatUser {
    uid: string;
    displayName?: string | null;
    photoURL?: string | null;
}

interface ProviderChatTarget {
    providerId: string;
    providerName: string;
    providerAvatar?: string;
    /** Conversation title, used only when the conversation is created. */
    title: string;
    /** First line shown in the inbox, used only when the conversation is created. */
    lastMessage?: string;
    /** Product the buyer is asking about, passed on to the chat screen. */
    productTitle?: string;
}

/** One conversation per buyer and provider pair, whichever page it was started from. */
export const providerConversationId = (uid: string, providerId: string) =>
    `market_${[uid, providerId].sort().join("_")}`;

/**
 * Open (creating if needed) the buyer's conversation with a provider and
 * return the chat screen's URL. Throws if Firestore refuses; callers show the toast.
 */
export async function openProviderChat(user: ChatUser, target: ProviderChatTarget): Promise<string> {
    const convId = providerConversationId(user.uid, target.providerId);
    const convRef = doc(db, "conversations", convId);
    const convSnap = await getDoc(convRef);

    if (!convSnap.exists()) {
        await setDoc(convRef, {
            requestId: convId,
            participants: [user.uid, target.providerId],
            userId: user.uid,
            userName: user.displayName || "Buyer",
            userProfileImage: user.photoURL || "",
            expertId: target.providerId,
            expertName: target.providerName,
            expertProfileImage: target.providerAvatar || "",
            title: target.title,
            type: "marketplace",
            lastMessage: target.lastMessage || "",
            lastMessageAt: serverTimestamp(),
            lastSenderId: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
        });
    }

    const params = new URLSearchParams({
        requestId: convId,
        providerId: target.providerId,
        storeName: target.providerName,
    });
    if (target.productTitle) params.set("productTitle", target.productTitle);
    return `/field-experts/message-expert?${params.toString()}`;
}
