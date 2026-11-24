// =============================================================================
// CHART OF ACCOUNTS
//
// Every naira EazyBuka holds sits in exactly one of these accounts. Balances
// are integer kobo, stored in each account's NORMAL direction: a credit-normal
// account (a liability such as a customer wallet) grows with credits, a
// debit-normal account (an asset such as money sitting at Paystack) grows
// with debits. See the "EazyBuka Payments Revamp Plan" doc for how each
// business event posts.
// =============================================================================

export type Direction = "debit" | "credit";

export type AccountKind =
  | "user_wallet"
  | "provider_pending"
  | "promoter_pending"
  | "platform";

export interface AccountInfo {
  accountId: string;
  kind: AccountKind;
  normalSide: Direction;
  /** The user or provider who owns the account; absent for platform accounts. */
  ownerId?: string;
  /** Customer and provider money can never go below zero. */
  mustStayNonNegative: boolean;
  /**
   * Platform accounts are touched by almost every journal, which would make a
   * single balance document a write hotspot (~1 sustained write/sec). Their
   * balance is spread over shard documents and summed on read instead.
   */
  sharded: boolean;
}

/** Platform-owned accounts, keyed by a stable code. */
export const PLATFORM_ACCOUNTS = {
  /** Asset: money Paystack holds for us (charges in, transfers and refunds out). */
  paystackClearing: {accountId: "platform:paystack_clearing", normalSide: "debit"},
  /** Liability: customer money held against orders until they settle. */
  escrow: {accountId: "platform:escrow", normalSide: "credit"},
  /** Revenue: EazyBuka's commission and maintenance fees. */
  commissionRevenue: {accountId: "platform:commission_revenue", normalSide: "credit"},
  /** Revenue: sellers paying for boosted (sponsored) listings (spec 0009). */
  advertisingRevenue: {accountId: "platform:advertising_revenue", normalSide: "credit"},
  /** Liability: VAT collected and owed to FIRS. */
  vatPayable: {accountId: "platform:vat_payable", normalSide: "credit"},
  /** Expense: fees Paystack deducts from charges and transfers. */
  paystackFees: {accountId: "platform:paystack_fees", normalSide: "debit"},
  /** Liability: provider withdrawals sent to Paystack but not yet confirmed. */
  payoutsInTransit: {accountId: "platform:payouts_in_transit", normalSide: "credit"},
  /** Liability: card refunds requested from Paystack but not yet confirmed. */
  refundsInTransit: {accountId: "platform:refunds_in_transit", normalSide: "credit"},
  /** Expense: platform-funded promo discounts (spec 0007), paid to the seller on delivery. */
  marketingExpense: {accountId: "platform:marketing_expense", normalSide: "debit"},
  /** Liability: EazyBuka credit owed to customers (invite rewards, spec 0009), spendable at checkout, never withdrawable. */
  customerCredit: {accountId: "platform:customer_credit", normalSide: "credit"},
  /** Equity: offsets the opening balances migrated from the old wallets. */
  openingBalanceEquity: {accountId: "platform:opening_balance_equity", normalSide: "credit"},
} as const satisfies Record<string, {accountId: string; normalSide: Direction}>;

export const PLATFORM_ACCOUNT_SHARDS = 10;

const OWNER_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Throw unless `ownerId` is safe to embed in an account id (Firebase uids are).
 * @param {string} ownerId The user or provider uid.
 */
function assertOwnerId(ownerId: string): void {
  if (!OWNER_ID_PATTERN.test(ownerId)) {
    throw new Error(`Invalid ledger account owner id '${ownerId}'`);
  }
}

/**
 * A user's spendable wallet — the balance the apps show. Every user has one,
 * providers included: released earnings land here and withdrawals leave from
 * here (withdrawal is a provider-only action; customer wallets are closed-loop).
 * @param {string} uid The user's uid.
 * @return {string} The account id.
 */
export function userWalletAccount(uid: string): string {
  assertOwnerId(uid);
  return `user:${uid}:wallet`;
}

/**
 * A provider's earnings inside the 48-hour holding period.
 * @param {string} uid The provider's uid.
 * @return {string} The account id.
 */
export function providerPendingAccount(uid: string): string {
  assertOwnerId(uid);
  return `provider:${uid}:pending`;
}

/**
 * A promoter's commission inside the 48-hour holding period (spec 0007). Kept
 * apart from provider earnings even when the promoter is also a provider.
 * @param {string} uid The promoter's uid.
 * @return {string} The account id.
 */
export function promoterPendingAccount(uid: string): string {
  assertOwnerId(uid);
  return `promoter:${uid}:pending`;
}

const PLATFORM_BY_ID = new Map<string, Direction>(
  Object.values(PLATFORM_ACCOUNTS).map((a) => [a.accountId, a.normalSide])
);

/**
 * Describe any account id, rejecting ids that are not in the chart.
 * @param {string} accountId An id built by the helpers above.
 * @return {AccountInfo} The account's kind, normal side and constraints.
 */
export function describeAccount(accountId: string): AccountInfo {
  const platformSide = PLATFORM_BY_ID.get(accountId);
  if (platformSide) {
    return {accountId, kind: "platform", normalSide: platformSide, mustStayNonNegative: false, sharded: true};
  }

  const match = /^(user|provider|promoter):([^:]+):(wallet|pending)$/.exec(accountId);
  if (match) {
    const [, owner, ownerId, bucket] = match;
    if (OWNER_ID_PATTERN.test(ownerId)) {
      if (owner === "user" && bucket === "wallet") {
        return {accountId, kind: "user_wallet", normalSide: "credit", ownerId, mustStayNonNegative: true, sharded: false};
      }
      if (owner === "provider" && bucket === "pending") {
        return {accountId, kind: "provider_pending", normalSide: "credit", ownerId, mustStayNonNegative: true, sharded: false};
      }
      if (owner === "promoter" && bucket === "pending") {
        return {accountId, kind: "promoter_pending", normalSide: "credit", ownerId, mustStayNonNegative: true, sharded: false};
      }
    }
  }

  throw new Error(`Unknown ledger account '${accountId}'`);
}
