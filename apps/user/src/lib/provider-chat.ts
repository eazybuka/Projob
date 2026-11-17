import { httpsCallable } from "firebase/functions";
import { functions } from "@/config/firebase";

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
 * return the chat screen's URL. Threads are created only on the server
 * (openConversation, BUG-026/027): the rules refuse a thread a client writes,
 * and the server works out the two parties and their display names itself.
 * Throws if the server refuses; callers show the toast.
 */
export async function openProviderChat(user: ChatUser, target: ProviderChatTarget): Promise<string> {
    const convId = providerConversationId(user.uid, target.providerId);
    await httpsCallable(functions, "openConversation")({
        conversationId: convId,
        recipientId: target.providerId,
        title: target.title,
    });

    const params = new URLSearchParams({
        requestId: convId,
        providerId: target.providerId,
        storeName: target.providerName,
    });
    if (target.productTitle) params.set("productTitle", target.productTitle);
    return `/field-experts/message-expert?${params.toString()}`;
}
