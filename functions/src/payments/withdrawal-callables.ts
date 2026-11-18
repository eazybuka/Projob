// =============================================================================
// WITHDRAWAL AND BANK CALLABLES — the provider's bank list, account check and
// withdrawal request, and the admin's approve/reject. Moved from index.ts as is;
// the money moves through payouts.ts (Paystack Transfers) and wallets.ts.
// =============================================================================

import * as crypto from "crypto";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {onCall} from "firebase-functions/https";
import {HttpsError} from "firebase-functions/v2/https";
import axios from "axios";
import {PLATFORM_ACCOUNTS, userWalletAccount} from "./ledger/index.js";
import {EntryBuilder, historyRowId, moveMoney, toKobo} from "./wallets.js";
import {decidePayoutApproval, ensureTransferRecipient, loadPayoutPolicy, startTransfer} from "./payouts.js";
import {guardMoneyCall, verifyAdminAuth} from "./guards.js";
import {loadPromoterSettings} from "../promoters/profiles.js";
import {sendInAppNotificationAndPush} from "../shared/notifications.js";
import {naira, sendUserEmail} from "../shared/email.js";

// Firestore, resolved when called: index.ts initialises the app after these imports load.
const db = () => admin.firestore();

type WithdrawalNotice = "requested" | "sent" | "rejected" | "paid_manually";

/**
 * Tell the account holder what happened to their withdrawal, in the app and by
 * email (money leaving an account should never be a surprise). Paystack's
 * outcomes (paid / failed / reversed) are told by the payout notifier instead.
 * Never throws.
 * @param {FirebaseFirestore.DocumentData} w The withdrawal (userId, userRole, amount, bankDetails).
 * @param {WithdrawalNotice} kind What happened.
 * @param {string} [reason] Why it was rejected.
 */
async function tellWithdrawal(w: FirebaseFirestore.DocumentData, kind: WithdrawalNotice, reason?: string): Promise<void> {
  const uid = String(w.userId || "");
  const amount = naira(Number(w.amount) || 0);
  const bank = w.bankDetails ? `${w.bankDetails.bankName || "your bank"} (…${String(w.bankDetails.accountNumber || "").slice(-4)})` : "your bank";
  const m = {
    requested: {title: "Withdrawal requested", body: `Your ${amount} withdrawal to ${bank} is waiting for review. We'll tell you when it's sent.`, emoji: "🏧"},
    sent: {title: "Withdrawal on its way", body: `${amount} is being sent to ${bank}. We'll tell you when it lands.`, emoji: "🏧"},
    rejected: {title: "Withdrawal declined", body: `Your ${amount} withdrawal was declined and the money is back in your wallet.`, emoji: "⚠️"},
    paid_manually: {title: "Withdrawal paid", body: `${amount} has been paid to ${bank}.`, emoji: "🏦"},
  }[kind];
  await sendInAppNotificationAndPush(uid, {
    title: m.title, body: m.body, category: "wallet", type: `withdrawal_${kind}`, link: "/wallet",
    data: {withdrawalId: String(w.id || w.reference || ""), amount: String(Number(w.amount) || 0), type: `withdrawal_${kind}`},
  }).catch((e) => logger.warn(`Withdrawal ${kind} notification error:`, e));
  await sendUserEmail(uid, {
    subject: `${m.title}: ${amount}`,
    title: m.title,
    emoji: m.emoji,
    paragraphs: [m.body, ...(reason ? [`Reason: ${reason}`] : []),
      "If you didn't request this, contact support straight away."],
    details: [["Amount", amount], ["To", bank], ["Reference", String(w.id || w.reference || "")]],
    cta: {label: "Open your wallet", path: "/wallet", app: w.userRole === "provider" ? "provider" : "user"},
  });
}

/**
 * Fallback list of top Nigerian commercial banks and fintech institutions.
 * Used when Paystack API is unavailable or rate-limited.
 */
const DEFAULT_NIGERIAN_BANKS = [
  {name: "Access Bank", code: "044", slug: "access-bank", id: 1},
  {name: "Guaranty Trust Bank (GTBank)", code: "058", slug: "guaranty-trust-bank", id: 9},
  {name: "Zenith Bank", code: "057", slug: "zenith-bank", id: 21},
  {name: "First Bank of Nigeria", code: "011", slug: "first-bank-of-nigeria", id: 8},
  {name: "United Bank For Africa (UBA)", code: "033", slug: "united-bank-for-africa", id: 19},
  {name: "Kuda Bank", code: "50211", slug: "kuda-bank", id: 43},
  {name: "OPay Digital Services (Paycom)", code: "999992", slug: "paycom", id: 295},
  {name: "Palmpay", code: "999991", slug: "palmpay", id: 294},
  {name: "Moniepoint MFB", code: "50515", slug: "moniepoint-mfb-ng", id: 494},
  {name: "Stanbic IBTC Bank", code: "221", slug: "stanbic-ibtc-bank", id: 17},
  {name: "Fidelity Bank", code: "070", slug: "fidelity-bank", id: 6},
  {name: "First City Monument Bank (FCMB)", code: "214", slug: "first-city-monument-bank", id: 7},
  {name: "Sterling Bank", code: "232", slug: "sterling-bank", id: 18},
  {name: "Union Bank of Nigeria", code: "032", slug: "union-bank-of-nigeria", id: 20},
  {name: "Wema Bank", code: "035", slug: "wema-bank", id: 22},
  {name: "Polaris Bank", code: "076", slug: "polaris-bank", id: 14},
  {name: "Jaiz Bank", code: "301", slug: "jaiz-bank", id: 11},
  {name: "Taj Bank", code: "302", slug: "taj-bank", id: 177},
  {name: "Ecobank Nigeria", code: "050", slug: "ecobank-nigeria", id: 5},
  {name: "Keystone Bank", code: "082", slug: "keystone-bank", id: 13},
  {name: "Providus Bank", code: "101", slug: "providus-bank", id: 15},
  {name: "Titan Trust Bank", code: "102", slug: "titan-trust-bank", id: 73},
  {name: "Rubies MFB", code: "125", slug: "rubies-mfb", id: 69},
  {name: "VFD Microfinance Bank", code: "566", slug: "vfd", id: 71},
];

let cachedBanks: any[] | null = null;
let lastBanksFetchTime = 0;

/**
 * Loose-but-not-trivial name comparison between a user's registered name and
 * the account name Paystack resolves for a bank account. Every word of the
 * registered first and last name must appear in the bank account name, in any
 * order (Nigerian banks often print SURNAME FIRSTNAME MIDDLENAME).
 * @param {string} registeredName The user's first + last name on file.
 * @param {string} accountName The bank account name returned by Paystack.
 * @return {boolean} Whether the names match.
 */
function bankAccountNameMatches(registeredName: string, accountName: string): boolean {
  const tokens = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter((t) => t.length > 1);
  const required = tokens(registeredName);
  const available = new Set(tokens(accountName));
  return required.length > 0 && required.every((t) => available.has(t));
}

/** Paystack's test bank: test mode resolves it without the 3-a-day limit on real banks. */
export const PAYSTACK_TEST_BANK = {name: "Test Bank (Paystack test mode)", code: "001", slug: "test-bank", id: 0};

/**
 * The bank list to show, with Paystack's test bank first while the key is a test key, so
 * withdrawals can be tested end to end (J-14). With a live key it never appears.
 * @param {Array<{name: string, code: string}>} banks The banks.
 * @param {string} secretKey The Paystack secret key in use.
 * @return {Array<{name: string, code: string}>} The list to show.
 */
export function banksForMode<T extends {code: string}>(banks: T[], secretKey: string): (T | typeof PAYSTACK_TEST_BANK)[] {
  if (!secretKey.startsWith("sk_test_")) return banks;
  return [PAYSTACK_TEST_BANK, ...banks.filter((b) => b.code !== PAYSTACK_TEST_BANK.code)];
}

/**
 * Fetch official list of Nigerian Banks from Paystack with in-memory caching.
 */
export const getNigerianBanks = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], cors: true},
  async () => {
    try {
      const now = Date.now();
      const paystackSecret = process.env.PAYSTACK_SECRET_KEY || "";
      if (cachedBanks && now - lastBanksFetchTime < 24 * 60 * 60 * 1000) {
        return {success: true, banks: banksForMode(cachedBanks, paystackSecret)};
      }

      if (!paystackSecret) {
        return {success: true, banks: DEFAULT_NIGERIAN_BANKS};
      }

      const response = await axios.get("https://api.paystack.co/bank?country=nigeria&perPage=100", {
        headers: {Authorization: `Bearer ${paystackSecret}`},
        timeout: 10000,
      });

      if (response.data?.status && Array.isArray(response.data?.data)) {
        const fetched = response.data.data.map((b: any) => ({
          name: b.name,
          code: b.code,
          slug: b.slug,
          id: b.id,
        }));
        cachedBanks = fetched;
        lastBanksFetchTime = now;
        return {success: true, banks: banksForMode(fetched, paystackSecret)};
      }

      return {success: true, banks: banksForMode(DEFAULT_NIGERIAN_BANKS, paystackSecret)};
    } catch (error) {
      logger.warn("⚠️ getNigerianBanks API call failed, using default list:", error);
      return {success: true, banks: banksForMode(DEFAULT_NIGERIAN_BANKS, process.env.PAYSTACK_SECRET_KEY || "")};
    }
  }
);

/**
 * Verify and resolve a 10-digit Nigerian bank account number with Paystack.
 */
export const resolveBankAccount = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], cors: true},
  async (request) => {
    await guardMoneyCall(request, "bank_lookup");
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");

    const {accountNumber, bankCode} = request.data || {};
    if (!accountNumber || !bankCode) {
      throw new HttpsError("invalid-argument", "Missing accountNumber or bankCode");
    }

    const cleanedAccount = String(accountNumber).trim();
    const cleanedBankCode = String(bankCode).trim();

    if (cleanedAccount.length !== 10 || !/^\d+$/.test(cleanedAccount)) {
      throw new HttpsError("invalid-argument", "Invalid account number. Must be 10 digits.");
    }

    const paystackSecret = process.env.PAYSTACK_SECRET_KEY || "";
    if (!paystackSecret) {
      throw new HttpsError("failed-precondition", "Paystack secret key is not configured");
    }

    try {
      const url = `https://api.paystack.co/bank/resolve?account_number=${cleanedAccount}&bank_code=${cleanedBankCode}`;
      const response = await axios.get(url, {
        headers: {Authorization: `Bearer ${paystackSecret}`},
        timeout: 10000,
      });

      if (response.data?.status && response.data?.data) {
        const data = response.data.data;
        return {
          success: true,
          accountName: data.account_name,
          accountNumber: data.account_number,
          bankId: data.bank_id,
        };
      }

      throw new Error(response.data?.message || "Could not resolve account details");
    } catch (error: any) {
      const msg = error.response?.data?.message || error.message || "Failed to resolve bank account";
      logger.error("❌ resolveBankAccount error:", msg);
      throw new HttpsError("invalid-argument", msg);
    }
  }
);

/**
 * Request a withdrawal from wallet to verified Nigerian bank account.
 */
/**
 * A promoter who isn't a provider may withdraw only the commission they've
 * earned and not yet withdrawn (spec 0007): withdrawals that were rejected,
 * failed or reversed don't count. With a transaction, the profile is read
 * first so concurrent withdrawals queue behind each other.
 * @param {FirebaseFirestore.Transaction | null} t The transaction, or null for a plain check.
 * @param {string} uid The promoter.
 * @param {number} amount The withdrawal, in naira.
 */
async function assertPromoterCanWithdraw(t: FirebaseFirestore.Transaction | null, uid: string, amount: number): Promise<void> {
  const promoterRef = db().collection("promoters").doc(uid);
  const pastQuery = db().collection("withdrawals").where("userId", "==", uid);
  const promoter = (t ? await t.get(promoterRef) : await promoterRef.get()).data();
  const past = t ? await t.get(pastQuery) : await pastQuery.get();
  const withdrawn = past.docs
    .filter((d) => !["rejected", "failed", "reversed"].includes(d.data().status))
    .reduce((sum, d) => sum + (Number(d.data().amount) || 0), 0);
  const withdrawable = Math.max(0, (Number(promoter?.stats?.earned) || 0) - withdrawn);
  if (amount > withdrawable) {
    throw new HttpsError("failed-precondition",
      `You can withdraw up to ₦${withdrawable.toLocaleString("en-NG")}, the promoter commission you've earned and not yet withdrawn`);
  }
}

export const requestWithdrawal = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY", "EMAIL_PASSWORD"], cors: true},
  async (request) => {
    await guardMoneyCall(request, "withdrawal");
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");

    const userId = request.auth.uid;
    const {amount, bankDetails} = request.data || {};
    const parsedAmount = Number(amount);

    if (!parsedAmount || isNaN(parsedAmount) || parsedAmount < 1000) {
      throw new HttpsError("invalid-argument", "Minimum withdrawal amount is ₦1,000");
    }
    if (!Number.isInteger(parsedAmount)) {
      throw new HttpsError("invalid-argument", "Withdrawal amount must be a whole naira amount");
    }

    if (
      !bankDetails ||
            !bankDetails.bankName ||
            !bankDetails.bankCode ||
            !bankDetails.accountNumber ||
            !bankDetails.accountName
    ) {
      throw new HttpsError("invalid-argument", "Complete bank account details are required");
    }

    const userDoc = await db().collection("users").doc(userId).get();
    const userData = userDoc.data() || {};
    const userName = `${userData.firstName || ""} ${userData.lastName || ""}`.trim() || userData.userName || "User";
    const userEmail = userData.email || "";
    const userRole = userData.role;

    // Customer wallets are closed-loop: customers can top up, pay and receive
    // refunds, but only providers can withdraw to a bank. Approved promoters
    // (spec 0007) can too, but only the commission they've earned, so a card
    // top-up can never be cashed out through the wallet.
    const promoterOnly = userRole !== "provider";
    // A provider withdraws to a bank only once their identity is verified (decision 2026-11-17):
    // the payout goes to an account in their verified name, which is locked after KYC (BUG-059).
    if (!promoterOnly && userData.kycStatus !== "approved") {
      throw new HttpsError("failed-precondition",
        "Please verify your identity (KYC) before withdrawing. Go to Settings → Verification to finish it.");
    }
    if (promoterOnly) {
      const promoter = (await db().collection("promoters").doc(userId).get()).data();
      if (promoter?.status !== "active") {
        throw new HttpsError("permission-denied", "Only providers and approved promoters can withdraw wallet funds to a bank account");
      }
      const {minWithdrawal} = await loadPromoterSettings(db());
      if (parsedAmount < minWithdrawal) {
        throw new HttpsError("invalid-argument", `Minimum withdrawal amount is ₦${minWithdrawal.toLocaleString("en-NG")}`);
      }
      // Checked here to fail fast, and again inside the transaction below.
      await assertPromoterCanWithdraw(null, userId, parsedAmount);
    }

    // Never trust the client's account name: resolve the account with
    // Paystack and match the name Paystack returns against the registered name.
    const accountNumber = String(bankDetails.accountNumber).replace(/\D/g, "");
    const bankCode = String(bankDetails.bankCode).trim();
    if (accountNumber.length !== 10) {
      throw new HttpsError("invalid-argument", "Account number must be 10 digits");
    }
    let resolvedAccountName = "";
    try {
      const resolveRes = await axios.get(
        `https://api.paystack.co/bank/resolve?account_number=${accountNumber}&bank_code=${encodeURIComponent(bankCode)}`,
        {headers: {Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY || ""}`}}
      );
      resolvedAccountName = resolveRes.data?.data?.account_name || "";
    } catch (err: any) {
      logger.warn("⚠️ requestWithdrawal bank resolve failed:", err.response?.data || err.message);
    }
    if (!resolvedAccountName) {
      throw new HttpsError("invalid-argument", "Could not verify this bank account. Please check the details and try again.");
    }

    // Who the money may go to (BUG-071). People sign up with any name, so the payout name is
    // the name their bank confirms: set from the first account they withdraw to, then locked
    // (only support can change it; the rules keep it out of the apps' reach). A provider with
    // approved KYC already has a verified name, which counts as theirs. First withdrawals always
    // go to an admin for review, which covers a hijacked account choosing its own bank.
    const kycName = userData.kycStatus === "approved" ?
      `${userData.firstName || ""} ${userData.lastName || ""}`.trim() || userName : "";
    const payoutName = String(userData.payoutName || "").trim() || kycName;
    if (payoutName) {
      if (!bankAccountNameMatches(payoutName, resolvedAccountName)) {
        throw new HttpsError(
          "invalid-argument",
          `This account is in the name "${resolvedAccountName}", but payouts can only go to accounts in your payout name, "${payoutName}". To change your payout name, contact support.`
        );
      }
    } else {
      await db().collection("users").doc(userId).set({
        payoutName: resolvedAccountName,
        payoutNameSource: "bank",
        payoutNameSetAt: admin.firestore.FieldValue.serverTimestamp(),
        payoutNameBank: {bankName: String(bankDetails.bankName || ""), accountEnding: accountNumber.slice(-4)},
      }, {merge: true});
      logger.log(`🪪 Payout name for ${userId} set from their bank: ${resolvedAccountName}`);
    }

    const verifiedBankDetails = {
      bankName: String(bankDetails.bankName),
      bankCode,
      accountNumber,
      accountName: resolvedAccountName,
    };

    // Register the account with Paystack once, then decide whether this payout
    // can go out automatically (see payments/payouts.ts for the policy).
    let recipient: {recipientCode: string; firstSeenAt: number};
    try {
      recipient = await ensureTransferRecipient(db(), userId, verifiedBankDetails);
    } catch (err: any) {
      logger.error("❌ requestWithdrawal recipient error:", err.response?.data || err.message);
      throw new HttpsError("unavailable", "Could not register this bank account for payouts. Please try again.");
    }
    const policy = await loadPayoutPolicy(db());
    // Africa/Lagos is UTC+1 all year.
    const lagosDayStartMs = Math.floor((Date.now() + 3600_000) / 86400_000) * 86400_000 - 3600_000;
    const [todays, paidBefore, sameAccount, sameName] = await Promise.all([
      db().collection("withdrawals").where("userId", "==", userId)
        .where("createdAt", ">=", admin.firestore.Timestamp.fromMillis(lagosDayStartMs)).get(),
      db().collection("withdrawals").where("userId", "==", userId).where("status", "==", "completed").limit(1).get(),
      // Duplicate accounts: the same bank account, or the same bank-confirmed payout name, on
      // another EazyBuka account sends this withdrawal to an admin (never paid automatically).
      db().collection("withdrawals").where("bankDetails.accountNumber", "==", accountNumber).limit(10).get(),
      db().collection("users").where("payoutName", "==", resolvedAccountName).limit(3).get(),
    ]);
    const sharedWithAnotherAccount = sameAccount.docs.some((d) => d.data().userId !== userId) ||
      sameName.docs.some((d) => d.id !== userId);
    const requestedTodayNaira = todays.docs
      .filter((d) => !["rejected", "failed", "reversed"].includes(d.data().status))
      .reduce((sum, d) => sum + (Number(d.data().amount) || 0), 0);
    const decision = decidePayoutApproval(policy, {
      amountNaira: parsedAmount,
      recipientFirstSeenAt: recipient.firstSeenAt,
      hasPaidWithdrawal: !paidBefore.empty,
      requestedTodayNaira,
      nowMs: Date.now(),
      sharedWithAnotherAccount,
    });
    if (!decision.allowed) throw new HttpsError("resource-exhausted", decision.reason);

    const withdrawalId = `wth_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const walletRef = db().collection("wallets").doc(userId);
    const topWithdrawalRef = db().collection("withdrawals").doc(withdrawalId);
    const userWithdrawalRef = walletRef.collection("withdrawal").doc(withdrawalId);
    const journalId = `withdrawal:${withdrawalId}:request`;

    let remainingBalance = 0;

    try {
      await db().runTransaction(async (t) => {
        // Reading (and below, writing) the promoter's profile in this
        // transaction makes two withdrawals at once take turns, so they
        // can't both fit under the same earnings.
        if (promoterOnly) await assertPromoterCanWithdraw(t, userId, parsedAmount);

        // Wallet → payouts in transit until the money reaches the bank.
        const amountKobo = toKobo(parsedAmount);
        const moved = await moveMoney(db(), t, {
          journalId,
          type: "withdrawal_request",
          description: `Withdrawal of ₦${parsedAmount.toLocaleString("en-NG")} to ${verifiedBankDetails.bankName}`,
          entries: new EntryBuilder()
            .debit(userWalletAccount(userId), amountKobo)
            .credit(PLATFORM_ACCOUNTS.payoutsInTransit.accountId, amountKobo)
            .entries,
          actor: {type: "user", id: userId},
          refs: {withdrawalId},
          wallets: [{
            uid: userId,
            balanceDelta: -parsedAmount,
            counters: {pendingBalance: parsedAmount},
            record: {
              type: "withdrawal",
              title: "Withdrawal Request",
              description: `Transfer to ${verifiedBankDetails.bankName} (${verifiedBankDetails.accountNumber})`,
              reference: withdrawalId,
              status: "pending",
              metadata: {bankDetails: verifiedBankDetails},
            },
          }],
        });
        remainingBalance = moved.balances[userId]?.after ?? 0;

        const withdrawalRecord = {
          id: withdrawalId,
          userId,
          userRole,
          userName,
          userEmail,
          amount: parsedAmount,
          bankDetails: verifiedBankDetails,
          // Auto-approved payouts go straight to Paystack; the rest wait for an admin.
          status: decision.auto ? "approved" : "pending",
          approvalReason: decision.reason,
          autoApproved: decision.auto,
          recipientCode: recipient.recipientCode,
          reference: withdrawalId,
          ledgerJournalId: journalId,
          historyRowId: historyRowId(journalId, userId),
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        };

        t.set(topWithdrawalRef, withdrawalRecord);
        t.set(userWithdrawalRef, withdrawalRecord);
        if (promoterOnly) {
          t.update(db().collection("promoters").doc(userId), {lastWithdrawalAt: admin.firestore.FieldValue.serverTimestamp()});
        }
      });


      logger.log(`🏧 Withdrawal requested: ${withdrawalId} for ₦${parsedAmount} by ${userId} (${decision.reason})`);
      const status = decision.auto ? await startTransfer(db(), withdrawalId) : "pending";
      // "completed"/"failed" already went out through the payout notifier.
      if (status === "pending" || status === "processing" || status === "approved") {
        await tellWithdrawal({id: withdrawalId, userId, userRole, amount: parsedAmount, bankDetails: verifiedBankDetails},
          status === "pending" ? "requested" : "sent");
      }

      return {
        success: true,
        withdrawalId,
        amount: parsedAmount,
        remainingBalance,
        status,
        message: decision.auto ?
          "Your withdrawal is on its way to your bank account." :
          `Withdrawal request submitted and waiting for approval: ${decision.reason}.`,
      };
    } catch (error: any) {
      logger.error("❌ requestWithdrawal error:", error);
      throw new HttpsError("invalid-argument", error.message || "Failed to process withdrawal request");
    }
  }
);

export const approveWithdrawal = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY", "EMAIL_PASSWORD"], cors: true},
  async (request) => {
    await guardMoneyCall(request, "admin_money");
    const isAdmin = await verifyAdminAuth(request);
    if (!isAdmin) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");

    const {withdrawalId, adminNotes, manual} = request.data || {};
    if (!withdrawalId) throw new HttpsError("invalid-argument", "withdrawalId is required");

    const withdrawalRef = db().collection("withdrawals").doc(withdrawalId);

    if (manual !== true) {
      // Normal path: approve, then send it with Paystack Transfers. The money is
      // only marked paid when Paystack confirms the transfer (webhook/reconciler).
      try {
        const existing = (await withdrawalRef.get()).data();
        if (!existing) throw new Error("Withdrawal request not found");
        if (!["pending", "transfer_error"].includes(existing.status)) {
          throw new Error(`Cannot approve withdrawal in status '${existing.status}'.`);
        }
        // Resolve the recipient against the current Paystack account: withdrawals
        // requested before payouts, or before a Paystack account/mode switch, need one.
        let recipientCode = existing.recipientCode as string | undefined;
        const bank = existing.bankDetails || {};
        if (bank.accountNumber && bank.bankCode) {
          recipientCode = (await ensureTransferRecipient(db(), existing.userId, {
            accountName: String(bank.accountName || existing.userName || ""),
            accountNumber: String(bank.accountNumber),
            bankCode: String(bank.bankCode),
            bankName: String(bank.bankName || ""),
          })).recipientCode;
        }
        if (!recipientCode) throw new Error("This withdrawal has no bank account on file");

        await db().runTransaction(async (t) => {
          const w = (await t.get(withdrawalRef)).data();
          if (!w || !["pending", "transfer_error"].includes(w.status)) {
            throw new Error(`Cannot approve withdrawal in status '${w?.status}'.`);
          }
          const updates = {
            status: w.status === "pending" ? "approved" : w.status,
            recipientCode,
            adminNotes: adminNotes || "",
            approvedBy: request.auth?.uid,
            approvedAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          };
          t.update(withdrawalRef, updates);
          t.set(db().collection("wallets").doc(w.userId).collection("withdrawal").doc(withdrawalId), updates, {merge: true});
        });

        const status = await startTransfer(db(), withdrawalId);
        logger.log(`✅ Withdrawal ${withdrawalId} approved by admin; transfer ${status}`);
        const messages: Record<string, string> = {
          processing: "Approved. The transfer is on its way to the provider's bank.",
          completed: "Approved and paid.",
          transfer_error: "Approved, but Paystack did not accept the transfer. Check the error and retry.",
          awaiting_otp: "Approved, but Paystack wants an OTP. Turn off transfer OTP in the Paystack dashboard, then retry.",
        };
        return {success: status !== "transfer_error", status, message: messages[status] || `Transfer status: ${status}`};
      } catch (error: any) {
        logger.error("❌ approveWithdrawal error:", error);
        throw new HttpsError("invalid-argument", error.message || "Failed to approve withdrawal");
      }
    }

    // manual: true — an admin paid this outside Paystack and records it here.
    try {
      await db().runTransaction(async (t) => {
        const wSnap = await t.get(withdrawalRef);
        if (!wSnap.exists) throw new Error("Withdrawal request not found");

        const wData = wSnap.data()!;
        if (wData.status !== "pending") {
          throw new Error(`Cannot approve withdrawal in status '${wData.status}'. Must be 'pending'.`);
        }

        const userId = wData.userId;
        const amount = Number(wData.amount) || 0;
        const walletRef = db().collection("wallets").doc(userId);
        const userWithdrawalRef = walletRef.collection("withdrawal").doc(withdrawalId);
        const historyRef = walletRef.collection("transactions").doc(wData.historyRowId || withdrawalId);

        // Payouts in transit → out of our Paystack balance. Withdrawals requested
        // before the ledger were never moved into transit; they settle against
        // the opening balance instead.
        await moveMoney(db(), t, {
          journalId: `withdrawal:${withdrawalId}:paid`,
          type: "withdrawal_paid",
          description: `Withdrawal ${withdrawalId} paid out`,
          entries: new EntryBuilder()
            .debit(wData.ledgerJournalId ?
              PLATFORM_ACCOUNTS.payoutsInTransit.accountId :
              PLATFORM_ACCOUNTS.openingBalanceEquity.accountId, toKobo(amount))
            .credit(PLATFORM_ACCOUNTS.paystackClearing.accountId, toKobo(amount))
            .entries,
          actor: {type: "admin", id: request.auth!.uid},
          reason: adminNotes || "Approved and paid by admin",
          refs: {withdrawalId},
          wallets: [{uid: userId, counters: {pendingBalance: -amount, totalWithdrawn: amount}}],
        });

        const updates = {
          status: "completed",
          adminNotes: adminNotes || "",
          approvedBy: request.auth?.uid,
          approvedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        };

        t.update(withdrawalRef, updates);
        t.update(userWithdrawalRef, updates);
        t.set(historyRef, {
          status: "completed",
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, {merge: true});
      });


      logger.log(`✅ Withdrawal ${withdrawalId} approved by admin`);
      const paid = (await withdrawalRef.get()).data();
      if (paid) await tellWithdrawal({...paid, id: withdrawalId}, "paid_manually");
      return {success: true, message: "Withdrawal approved successfully"};
    } catch (error: any) {
      logger.error("❌ approveWithdrawal error:", error);
      throw new HttpsError("invalid-argument", error.message || "Failed to approve withdrawal");
    }
  }
);

/**
 * Admin action to reject a pending withdrawal request and refund funds to wallet.
 */
export const rejectWithdrawal = onCall(
  {region: "us-central1", cors: true, secrets: ["EMAIL_PASSWORD"]},
  async (request) => {
    await guardMoneyCall(request, "admin_money");
    const isAdmin = await verifyAdminAuth(request);
    if (!isAdmin) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");

    const {withdrawalId, reason} = request.data || {};
    if (!withdrawalId) throw new HttpsError("invalid-argument", "withdrawalId is required");

    const withdrawalRef = db().collection("withdrawals").doc(withdrawalId);

    try {
      await db().runTransaction(async (t) => {
        const wSnap = await t.get(withdrawalRef);
        if (!wSnap.exists) throw new Error("Withdrawal request not found");

        const wData = wSnap.data()!;
        if (wData.status !== "pending") {
          throw new Error(`Cannot reject withdrawal in status '${wData.status}'. Must be 'pending'.`);
        }

        const userId = wData.userId;
        const amount = Number(wData.amount) || 0;
        const walletRef = db().collection("wallets").doc(userId);
        const userWithdrawalRef = walletRef.collection("withdrawal").doc(withdrawalId);
        const historyRef = walletRef.collection("transactions").doc(wData.historyRowId || withdrawalId);

        // Payouts in transit → back to the wallet (opening balance for
        // withdrawals requested before the ledger).
        await moveMoney(db(), t, {
          journalId: `withdrawal:${withdrawalId}:rejected`,
          type: "withdrawal_rejected",
          description: `Withdrawal ${withdrawalId} rejected; funds returned`,
          entries: new EntryBuilder()
            .debit(wData.ledgerJournalId ?
              PLATFORM_ACCOUNTS.payoutsInTransit.accountId :
              PLATFORM_ACCOUNTS.openingBalanceEquity.accountId, toKobo(amount))
            .credit(userWalletAccount(userId), toKobo(amount))
            .entries,
          actor: {type: "admin", id: request.auth!.uid},
          reason: reason || "Declined by administrator",
          refs: {withdrawalId},
          wallets: [{uid: userId, balanceDelta: amount, counters: {pendingBalance: -amount}}],
        });

        const updates = {
          status: "rejected",
          rejectionReason: reason || "Declined by administrator",
          rejectedBy: request.auth?.uid,
          rejectedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        };

        t.update(withdrawalRef, updates);
        t.update(userWithdrawalRef, updates);
        t.set(historyRef, {
          status: "cancelled",
          rejectionReason: reason || "",
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, {merge: true});
      });


      logger.log(`🚫 Withdrawal ${withdrawalId} rejected by admin. Funds refunded.`);
      const rejected = (await withdrawalRef.get()).data();
      if (rejected) await tellWithdrawal({...rejected, id: withdrawalId}, "rejected", reason || "Declined by administrator");
      return {success: true, message: "Withdrawal rejected and funds refunded to user wallet"};
    } catch (error: any) {
      logger.error("❌ rejectWithdrawal error:", error);
      throw new HttpsError("invalid-argument", error.message || "Failed to reject withdrawal");
    }
  }
);
