// firestore.rules tests: what each kind of client may read and write.
// Run with `npm run test:rules` (Firestore emulator, loaded with the real
// ../firestore.rules). Talks to the emulator's REST API with unsigned
// emulator tokens, so no extra packages are needed. Data is seeded as the
// emulator owner, which bypasses rules, like Cloud Functions do.
//
// Users: B buys tickets, O organises events, S is any other signed-in user,
// A is an admin (custom claim), null is signed out.
import {before, describe, it} from "node:test";
import assert from "node:assert/strict";

const PROJECT = "demo-easybuka-rules";
const host = process.env.FIRESTORE_EMULATOR_HOST;
const base = `http://${host}/v1/projects/${PROJECT}/databases/(default)/documents`;

type Who = "B" | "C" | "O" | "S" | "A" | "P" | "E" | "K" | "N" | "M" | "D" | "owner" | null;
type Value = string | number | boolean | Value[] | {[k: string]: Value};

/**
 * @param {object} o Any JSON value.
 * @return {string} It, base64url-encoded.
 */
function b64(o: object): string {
  return Buffer.from(JSON.stringify(o)).toString("base64url");
}

/**
 * An unsigned ID token the emulator accepts.
 * @param {string} uid The user.
 * @return {string} The token.
 */
function token(uid: string): string {
  const now = Math.floor(Date.now() / 1000);
  return `${b64({alg: "none", typ: "JWT"})}.${b64({
    sub: uid, user_id: uid, aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`,
    iat: now, exp: now + 3600, auth_time: now, firebase: {sign_in_provider: "password"},
    ...(uid === "A" ? {admin: true} : {}),
  })}.`;
}

/**
 * @param {Who} who Who is asking.
 * @return {Record<string, string>} Request headers.
 */
function headers(who: Who): Record<string, string> {
  const auth: Record<string, string> = who === "owner" ? {Authorization: "Bearer owner"} : who ? {Authorization: `Bearer ${token(who)}`} : {};
  return {"Content-Type": "application/json", ...auth};
}

/**
 * @param {Record<string, Value>} o Plain fields.
 * @return {object} Firestore REST fields.
 */
function fields(o: Record<string, Value>): object {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, value(v)]));
}

/**
 * @param {Value} v A plain value.
 * @return {object} It as a Firestore REST value.
 */
function value(v: Value): object {
  if (Array.isArray(v)) return {arrayValue: {values: v.map(value)}};
  if (typeof v === "object") return {mapValue: {fields: fields(v)}};
  return typeof v === "number" ? {integerValue: String(v)} : typeof v === "boolean" ? {booleanValue: v} : {stringValue: v};
}

/**
 * @param {Who} who Who is asking.
 * @param {string} method HTTP method.
 * @param {string} path Document path.
 * @param {object} body Request body.
 * @return {Promise<number>} The HTTP status.
 */
async function call(who: Who, method: string, path: string, body?: object): Promise<number> {
  const res = await fetch(`${base}/${path}`, {method, headers: headers(who), body: body ? JSON.stringify(body) : undefined});
  await res.text();
  return res.status;
}

const get = (who: Who, path: string) => call(who, "GET", path);
const del = (who: Who, path: string) => call(who, "DELETE", path);
const create = (who: Who, path: string, o: Record<string, Value>) => call(who, "PATCH", path, {fields: fields(o)});
const seed = (path: string, o: Record<string, Value>) => create("owner", path, o);
/**
 * Update only the given fields.
 * @param {Who} who Who is asking.
 * @param {string} path Document path.
 * @param {Record<string, Value>} o Fields to set.
 * @return {Promise<number>} The HTTP status.
 */
function update(who: Who, path: string, o: Record<string, Value>): Promise<number> {
  const mask = Object.keys(o).map((k) => `updateMask.fieldPaths=${k}`).join("&");
  return call(who, "PATCH", `${path}?${mask}&currentDocument.exists=true`, {fields: fields(o)});
}

/**
 * Run an equality query.
 * @param {Who} who Who is asking.
 * @param {string} collection Collection id.
 * @param {Record<string, Value>} where field == value filters.
 * @return {Promise<number>} The HTTP status.
 */
async function query(who: Who, collection: string, where: Record<string, Value>): Promise<number> {
  const filters = Object.entries(where).map(([f, v]) => ({fieldFilter: {field: {fieldPath: f}, op: "EQUAL", value: Object.values(fields({[f]: v}))[0]}}));
  const res = await fetch(`${base}:runQuery`, {method: "POST", headers: headers(who), body: JSON.stringify({
    structuredQuery: {from: [{collectionId: collection}], where: {compositeFilter: {op: "AND", filters}}},
  })});
  await res.text();
  return res.status;
}

/**
 * Run a single-filter query with any operator ("IN", "EQUAL", ...).
 * @param {Who} who Who is asking.
 * @param {string} collection Collection id.
 * @param {string} field Field path.
 * @param {string} op Firestore REST operator.
 * @param {Value} v The value.
 * @return {Promise<number>} The HTTP status.
 */
async function queryOp(who: Who, collection: string, field: string, op: string, v: Value): Promise<number> {
  const res = await fetch(`${base}:runQuery`, {method: "POST", headers: headers(who), body: JSON.stringify({
    structuredQuery: {from: [{collectionId: collection}], where: {fieldFilter: {field: {fieldPath: field}, op, value: value(v)}}},
  })});
  await res.text();
  return res.status;
}

/**
 * Read a whole collection with no filter.
 * @param {Who} who Who is asking.
 * @param {string} collection Collection id.
 * @return {Promise<number>} The HTTP status.
 */
async function listAll(who: Who, collection: string): Promise<number> {
  const res = await fetch(`${base}:runQuery`, {method: "POST", headers: headers(who), body: JSON.stringify({
    structuredQuery: {from: [{collectionId: collection}]},
  })});
  await res.text();
  return res.status;
}

const ALLOW = 200;
const DENY = 403;

before(async () => {
  if (!host) throw new Error("FIRESTORE_EMULATOR_HOST is not set — run with `npm run test:rules`");
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, {method: "DELETE"});

  await seed("events/paid", {title: "Paid", providerId: "O", status: "published", grossRevenue: 5000, totalTicketsSold: 1});
  await seed("events/free", {title: "Free", providerId: "O", status: "published", grossRevenue: 0, totalTicketsSold: 0});
  await seed("eventOrders/o1", {userId: "B", providerId: "O", eventId: "paid", userEmail: "b@example.com", grandTotal: 5000});
  await seed("eventTickets/valid", {userId: "B", providerId: "O", eventId: "paid", orderId: "o1", ticketCode: "PAID-AAAA", attendeeEmail: "b@example.com", status: "valid"});
  await seed("eventTickets/cancelled", {userId: "B", providerId: "O", eventId: "paid", orderId: "o1", ticketCode: "PAID-BBBB", status: "cancelled"});
  await seed("events/paid/attendees/valid", {attendeeName: "B", email: "b@example.com", amount: 5000, status: "valid"});
  await seed("wallets/B", {balance: 1000});
  await seed("wallets/B/transactions/t1", {amount: 1000, type: "top_up"});
  await seed("payments/p1", {userId: "B", amount: 1000, status: "success"});
  await seed("productOrderSecrets/po1", {buyerId: "B", deliveryPin: "1234"});
  await seed("ledger_accounts/user:B:wallet", {balanceKobo: 100000});
  await seed("admin_alerts/a1", {kind: "rate_limited", count: 1});
  await seed("marketplace_coupons/c1", {code: "WELCOME10", discountType: "percentage", discountValue: 10, isActive: true});
  await seed("promoters/B", {uid: "B", handle: "BISI", status: "pending"});
  await seed("promoter_handles/BISI", {uid: "B"});
  await seed("promoters/P", {uid: "P", handle: "PAT", status: "active"});
  await seed("promo_campaigns/open", {providerId: "S", status: "active", joinMode: "open", title: "Open"});
  await seed("promo_campaigns/vip", {providerId: "S", status: "active", joinMode: "invite_only", title: "VIP"});
  await seed("promo_campaigns/open/members/P", {promoterId: "P", code: "PAT-SEYI", status: "active"});
  await seed("promo_invites/vip_P", {campaignId: "vip", providerId: "S", promoterId: "P", status: "pending"});
  await seed("promo_campaigns/vip2", {providerId: "S", status: "active", joinMode: "invite_only", title: "VIP 2"});
  await seed("promo_campaigns/vip2/members/P", {promoterId: "P", code: "PAT-SEYI2", status: "active"});
  await seed("promo_attributions/po1", {orderId: "po1", providerId: "S", promoterId: "P", buyerId: "B", commissionAmount: 500, status: "pending"});
  await seed("promo_codes/WELCOME10", {code: "WELCOME10", kind: "platform", discountType: "percentage", discountValue: 10, isActive: true});
  await seed("promo_codes/TOLU-AMAKA", {code: "TOLU-AMAKA", kind: "promoter", promoterId: "B", providerId: "S", isActive: true});
  await seed("geo_regions/LA", {code: "LA", name: "Lagos", isActive: true});
  await seed("shipping_zones/south_west", {name: "South-West", stateCodes: ["LA", "OG"], isActive: true});
  await seed("platform_settings/marketplace", {minShippingFee: 0, maxShippingFee: 50000, legacyFlatFee: 2500});
  await seed("platform_settings/secret", {note: "admins only"});
  await seed("platform_settings/promoters", {minWithdrawal: 1000, attributionWindowDays: 7});
  await seed("shipping_profiles/sp1", shippingProfile("S"));
  await seed("courses/c1", {providerId: "S", status: "published", title: "Law 101", price: 5000, enrolledCount: 3});
  await seed("courseEnrollments/B_c1", {userId: "B", courseId: "c1", providerId: "S", paymentStatus: "paid", passed: false});
  await seed("certificates/EB-CERT-2026-AAAA", {userId: "P", courseId: "c1", studentName: "Pat", finalGrade: 90});
});

/**
 * @param {string} providerId The owner.
 * @return {Record<string, Value>} A valid shipping profile.
 */
function shippingProfile(providerId: string): Record<string, Value> {
  return {
    providerId, name: "Default", isDefault: true,
    origin: {stateCode: "FC", cityId: "abuja_municipal"},
    rates: [{id: "r1", destination: {type: "rest_of_country"}, fee: 6000, etaMinDays: 3, etaMaxDays: 6}],
    pickup: {available: false},
  };
}

describe("team buying", () => {
  it("team prices are set only through setTeamBuy; teams are public, their members aren't", async () => {
    await seed("users/O", {role: "provider", verified: false});
    await seed("products/tb_rule", {providerId: "O", title: "Blender", price: 1000});
    assert.equal(await update("O", "products/tb_rule", {teamBuy: {price: 1, size: 2}}), DENY);
    assert.equal(await create("O", "products/tb_new", {providerId: "O", title: "New", price: 1000, teamBuy: {price: 1, size: 2}}), DENY);
    await seed("group_buys/g1", {productId: "tb_rule", size: 2, reserved: 1, paid: 1, status: "forming", leaderName: "Ada"});
    await seed("group_buys/g1/members/B", {uid: "B", orderId: "o1", paid: true});
    assert.equal(await get(null, "group_buys/g1"), ALLOW);
    assert.equal(await get("B", "group_buys/g1/members/B"), DENY);
    assert.equal(await update("B", "group_buys/g1", {paid: 2, status: "complete"}), DENY);
    assert.equal(await update("A", "group_buys/g1", {status: "complete"}), DENY);
  });

  it("an order waiting for its team can't be disputed or shipped", async () => {
    await seed("product_orders/team1", {buyerId: "B", providerId: "O", paymentStatus: "escrow_held", deliveryStatus: "awaiting_team"});
    assert.equal(await update("B", "product_orders/team1", {deliveryStatus: "disputed", disputeReason: "x"}), DENY);
    assert.equal(await update("O", "product_orders/team1", {deliveryStatus: "confirmed"}), DENY);
  });
});

describe("order lifecycle", () => {
  it("only the server moves an order: sellers, buyers and admins can't write its status", async () => {
    await seed("product_orders/lc1", {buyerId: "B", providerId: "O", paymentStatus: "escrow_held", deliveryStatus: "order_placed"});
    assert.equal(await update("O", "product_orders/lc1", {deliveryStatus: "confirmed"}), DENY);
    await seed("product_orders/lc2", {buyerId: "B", providerId: "O", paymentStatus: "escrow_held", deliveryStatus: "confirmed"});
    assert.equal(await update("O", "product_orders/lc2", {deliveryStatus: "dispatched", trackingInfo: {courierName: "GIG"}}), DENY);
    assert.equal(await update("O", "product_orders/lc2", {trackingInfo: {courierName: "GIG"}}), DENY);
    assert.equal(await update("B", "product_orders/lc2", {deliveryStatus: "disputed", disputeReason: "x"}), DENY);
    assert.equal(await update("B", "product_orders/lc2", {deliveryStatus: "cancelled"}), DENY);
    assert.equal(await update("B", "product_orders/lc2", {acceptBy: "2099-01-01"}), DENY);
    assert.equal(await update("A", "product_orders/lc2", {deliveryStatus: "completed"}), DENY);
    // Marking items reviewed is still the buyer's.
    assert.equal(await update("B", "product_orders/lc2", {reviewedItems: ["p1"]}), ALLOW);
  });

  it("seller stats and order timings are public and computed", async () => {
    await seed("seller_stats/O", {onTimeRate: 90, usualShipDays: 2});
    assert.equal(await get(null, "seller_stats/O"), ALLOW);
    assert.equal(await update("O", "seller_stats/O", {onTimeRate: 100}), DENY);
    assert.equal(await update("A", "seller_stats/O", {onTimeRate: 100}), DENY);
    await seed("platform_settings/orders", {acceptHours: 24});
    assert.equal(await get(null, "platform_settings/orders"), ALLOW);
    assert.equal(await update("O", "platform_settings/orders", {acceptHours: 1}), DENY);
    await seed("platform_settings/returns", {windowDays: 7});
    assert.equal(await get(null, "platform_settings/returns"), ALLOW);
    assert.equal(await update("O", "platform_settings/returns", {windowDays: 30}), DENY);
  });
});

describe("paid boosts", () => {
  it("can't be set on a product by a client, and receipts are the seller's own", async () => {
    await seed("users/O", {role: "provider", verified: false});
    await seed("products/bs_rule", {providerId: "O", title: "Fan", price: 1000});
    assert.equal(await update("O", "products/bs_rule", {boostedUntil: "2099-01-01T00:00:00Z"}), DENY);
    assert.equal(await create("O", "products/bs_new", {providerId: "O", title: "New", price: 1000, boostedUntil: "2099-01-01T00:00:00Z"}), DENY);
    await seed("product_boosts/b1", {providerId: "O", productId: "bs_rule", days: 7, total: 2150});
    assert.equal(await get("O", "product_boosts/b1"), ALLOW);
    assert.equal(await get("S", "product_boosts/b1"), DENY);
    assert.equal(await create("O", "product_boosts/forged", {providerId: "O", productId: "bs_rule", days: 30}), DENY);
    assert.equal(await update("A", "product_boosts/b1", {days: 30}), DENY);
    await seed("platform_settings/boosts", {price7: 2000});
    assert.equal(await get(null, "platform_settings/boosts"), ALLOW);
  });
});

describe("flash sales", () => {
  it("are public to read and written only by the backend", async () => {
    await seed("flash_sales/fs1", {productId: "p1", providerId: "O", salePrice: 800, quantity: 5, sold: 0, status: "active"});
    assert.equal(await get(null, "flash_sales/fs1"), ALLOW);
    assert.equal(await update("O", "flash_sales/fs1", {sold: 0, quantity: 500}), DENY);
    assert.equal(await update("A", "flash_sales/fs1", {status: "cancelled"}), DENY); // admins cancel via cancelFlashSale
    assert.equal(await create("O", "flash_sales/forged", {productId: "p1", providerId: "O", salePrice: 1}), DENY);
  });

  it("lock the product's sale copy, and its price while a sale runs", async () => {
    await seed("users/O", {role: "provider", verified: false});
    await seed("products/fs_on", {providerId: "O", title: "On sale", price: 1000, flashSale: {id: "fs1", salePrice: 800}});
    await seed("products/fs_off", {providerId: "O", title: "No sale", price: 1000});
    assert.equal(await update("O", "products/fs_on", {price: 2000}), DENY);
    assert.equal(await update("O", "products/fs_on", {title: "Renamed"}), ALLOW);
    assert.equal(await update("O", "products/fs_off", {price: 2000}), ALLOW);
    assert.equal(await update("O", "products/fs_off", {flashSale: {id: "fake", salePrice: 1}}), DENY);
    assert.equal(await create("O", "products/fs_new", {providerId: "O", title: "New", price: 1000, flashSale: {id: "x"}}), DENY);
  });
});

describe("invite rewards and EazyBuka credit", () => {
  it("are read only by their owner (and admins), and never written by a client", async () => {
    await seed("reward_credits/B", {balance: 500});
    await seed("reward_credits/B/history/h1", {type: "earned", amount: 500});
    await seed("referral_profiles/B", {code: "EB-AAAAAA", invited: 1});
    await seed("referrals/C", {friendUid: "C", inviterUid: "B", status: "signed_up"});
    await seed("referral_codes/EB-AAAAAA", {uid: "B"});
    await seed("platform_settings/referrals", {enabled: true, friendReward: 500});

    assert.equal(await get("B", "reward_credits/B"), ALLOW);
    assert.equal(await get("B", "reward_credits/B/history/h1"), ALLOW);
    assert.equal(await get("S", "reward_credits/B"), DENY);
    assert.equal(await update("B", "reward_credits/B", {balance: 999999}), DENY);
    assert.equal(await update("A", "reward_credits/B", {balance: 999999}), DENY); // admins move money via callables only
    assert.equal(await create("B", "reward_credits/B/history/forged", {type: "earned", amount: 1}), DENY);

    assert.equal(await get("B", "referral_profiles/B"), ALLOW);
    assert.equal(await get("S", "referral_profiles/B"), DENY);
    assert.equal(await update("B", "referral_profiles/B", {rewarded: 99}), DENY);

    assert.equal(await get("C", "referrals/C"), ALLOW);
    assert.equal(await get("B", "referrals/C"), ALLOW); // the inviter
    assert.equal(await get("S", "referrals/C"), DENY);
    assert.equal(await update("C", "referrals/C", {status: "rewarded"}), DENY);
    assert.equal(await create("S", "referrals/S", {friendUid: "S", inviterUid: "S2", status: "signed_up"}), DENY);

    assert.equal(await get("B", "referral_codes/EB-AAAAAA"), DENY);
    assert.equal(await create("S", "referral_codes/EB-ZZZZZZ", {uid: "S"}), DENY);
    assert.equal(await get("B", "platform_settings/referrals"), ALLOW);
    assert.equal(await create("B", "platform_settings/referrals", {friendReward: 1000000}), DENY);
  });
});

describe("recently viewed products", () => {
  const items = (n: number) => Array.from({length: n}, (_, i) => ({id: `p${i}`, at: i}));
  it("are read and written only by their owner, 30 at most", async () => {
    assert.equal(await create("B", "users/B/recentlyViewed/products", {items: items(3)}), ALLOW);
    assert.equal(await get("B", "users/B/recentlyViewed/products"), ALLOW);
    assert.equal(await get("S", "users/B/recentlyViewed/products"), DENY);
    assert.equal(await create("S", "users/B/recentlyViewed/products", {items: items(1)}), DENY);
    assert.equal(await create("B", "users/B/recentlyViewed/products", {items: items(31)}), DENY);
    assert.equal(await create("B", "users/B/recentlyViewed/products", {items: items(1), role: "admin"}), DENY);
    assert.equal(await create("B", "users/B/recentlyViewed/other", {items: items(1)}), DENY);
  });
});

describe("event tickets", () => {
  it("are read only by the buyer, the organiser and admins", async () => {
    assert.equal(await get("B", "eventTickets/valid"), ALLOW);
    assert.equal(await get("O", "eventTickets/valid"), ALLOW);
    assert.equal(await get("A", "eventTickets/valid"), ALLOW);
    assert.equal(await get("S", "eventTickets/valid"), DENY);
    assert.equal(await get(null, "eventTickets/valid"), DENY);
  });

  it("allow only queries that filter on the reader's own userId or providerId", async () => {
    assert.equal(await query("B", "eventTickets", {orderId: "o1", userId: "B"}), ALLOW);
    assert.equal(await query("B", "eventTickets", {orderId: "o1"}), DENY);
    assert.equal(await query("S", "eventTickets", {ticketCode: "PAID-AAAA", userId: "S"}), ALLOW); // finds nothing
    assert.equal(await query("O", "eventTickets", {eventId: "paid", providerId: "O"}), ALLOW);
    assert.equal(await query("S", "eventTickets", {eventId: "paid", providerId: "O"}), DENY);
  });

  it("can't be edited by the buyer, even to revive a cancelled ticket", async () => {
    assert.equal(await update("B", "eventTickets/valid", {status: "valid"}), DENY);
    assert.equal(await update("B", "eventTickets/cancelled", {status: "valid"}), DENY);
  });

  it("let the organiser check in a valid ticket and nothing else", async () => {
    assert.equal(await update("O", "eventTickets/valid", {attendeeEmail: "x@example.com"}), DENY);
    assert.equal(await update("O", "eventTickets/cancelled", {status: "checked_in"}), DENY);
    assert.equal(await update("O", "eventTickets/valid", {status: "checked_in", checkedInAt: "2026-10-23T10:00:00Z"}), ALLOW);
    assert.equal(await update("O", "eventTickets/valid", {status: "checked_in"}), DENY); // already checked in
  });

  it("are never created by a client", async () => {
    assert.equal(await create("B", "eventTickets/forged", {userId: "B", providerId: "O", eventId: "paid", status: "valid"}), DENY);
    assert.equal(await create("O", "eventTickets/forged", {userId: "O", providerId: "O", eventId: "paid", status: "valid"}), DENY);
  });
});

describe("online event meeting links", () => {
  it("can't be put on the public event doc, which anyone signed in can read", async () => {
    assert.equal(await create("O", "events/new-link", {
      title: "New", providerId: "O", status: "pending_approval", virtualJoinUrl: "https://zoom.us/j/1",
    }), DENY);
    assert.equal(await create("O", "events/new-notes", {
      title: "New", providerId: "O", status: "pending_approval", virtualInstructions: "Passcode 1234",
    }), DENY);
    assert.equal(await create("O", "events/new-blank-link", {title: "New", providerId: "O", status: "pending_approval", virtualJoinUrl: ""}), ALLOW);
    assert.equal(await update("O", "events/free", {virtualJoinUrl: "https://zoom.us/j/2"}), DENY);
  });

  it("leave an older event editable until its link is moved, and let it be cleared", async () => {
    await seed("events/legacy-link", {title: "Legacy", providerId: "O", status: "published", virtualJoinUrl: "https://zoom.us/j/old"});
    assert.equal(await update("O", "events/legacy-link", {title: "Renamed"}), ALLOW);
    assert.equal(await update("O", "events/legacy-link", {virtualJoinUrl: "https://zoom.us/j/new"}), DENY);
    assert.equal(await update("O", "events/legacy-link", {virtualJoinUrl: ""}), ALLOW);
  });

  it("live in private/access: written and read by the organiser and admins only", async () => {
    assert.equal(await create("O", "events/free/private/access", {virtualJoinUrl: "https://zoom.us/j/3", virtualInstructions: "Mute on entry"}), ALLOW);
    assert.equal(await get("O", "events/free/private/access"), ALLOW);
    assert.equal(await get("A", "events/free/private/access"), ALLOW);
    // Ticket holders get it from getEventAccess, never by reading it directly.
    assert.equal(await get("B", "events/free/private/access"), DENY);
    assert.equal(await get("S", "events/free/private/access"), DENY);
    assert.equal(await get(null, "events/free/private/access"), DENY);
    assert.equal(await create("S", "events/free/private/access", {virtualJoinUrl: "https://evil.example"}), DENY);
    assert.equal(await create("O", "events/free/private/other", {virtualJoinUrl: "https://zoom.us/j/3"}), DENY);
    assert.equal(await create("O", "events/free/private/access", {virtualJoinUrl: "https://zoom.us/j/3", grossRevenue: 0}), DENY);
  });
});

describe("event orders", () => {
  it("are read only by the buyer, the organiser and admins", async () => {
    assert.equal(await get("B", "eventOrders/o1"), ALLOW);
    assert.equal(await get("O", "eventOrders/o1"), ALLOW);
    assert.equal(await get("A", "eventOrders/o1"), ALLOW);
    assert.equal(await get("S", "eventOrders/o1"), DENY);
    assert.equal(await query("B", "eventOrders", {userId: "B"}), ALLOW);
    assert.equal(await query("S", "eventOrders", {eventId: "paid"}), DENY);
  });

  it("are never written by a buyer or organiser", async () => {
    assert.equal(await update("B", "eventOrders/o1", {grandTotal: 0}), DENY);
    assert.equal(await update("O", "eventOrders/o1", {grandTotal: 0}), DENY);
    assert.equal(await create("B", "eventOrders/forged", {userId: "B", eventId: "paid", paymentStatus: "paid"}), DENY);
  });
});

describe("event attendees", () => {
  it("are read only by the organiser and admins", async () => {
    assert.equal(await get("O", "events/paid/attendees/valid"), ALLOW);
    assert.equal(await get("A", "events/paid/attendees/valid"), ALLOW);
    assert.equal(await get("S", "events/paid/attendees/valid"), DENY);
    assert.equal(await get("B", "events/paid/attendees/valid"), DENY);
  });

  it("can't be created by clients; the organiser may only record a check-in", async () => {
    assert.equal(await create("S", "events/paid/attendees/fake", {attendeeName: "Fake"}), DENY);
    assert.equal(await create("O", "events/paid/attendees/fake", {attendeeName: "Fake"}), DENY);
    assert.equal(await update("O", "events/paid/attendees/valid", {amount: 0}), DENY);
    assert.equal(await update("O", "events/paid/attendees/valid", {status: "checked_in", checkedIn: true}), ALLOW);
  });
});

describe("events", () => {
  it("let the organiser edit details but not the sales counters", async () => {
    assert.equal(await update("O", "events/paid", {title: "Renamed"}), ALLOW);
    assert.equal(await update("O", "events/paid", {grossRevenue: 0}), DENY);
    assert.equal(await update("O", "events/paid", {totalTicketsSold: 0}), DENY);
    assert.equal(await update("S", "events/paid", {title: "Hijacked"}), DENY);
  });

  it("are created waiting for review, never published or pre-loaded by the organiser", async () => {
    assert.equal(await create("O", "events/new-ok", {title: "New", providerId: "O", status: "pending_approval", grossRevenue: 0, totalTicketsSold: 0}), ALLOW);
    assert.equal(await create("O", "events/new-published", {title: "New", providerId: "O", status: "published"}), DENY);
    assert.equal(await create("O", "events/new-revenue", {title: "New", providerId: "O", status: "pending_approval", grossRevenue: 100}), DENY);
    assert.equal(await create("O", "events/new-settled", {title: "New", providerId: "O", status: "pending_approval", ticketPayoutsSettledAt: "2026-10-23"}), DENY);
  });

  it("change status only through an admin, and a cancelled event stays cancelled", async () => {
    await seed("events/pending", {title: "Pending", providerId: "O", status: "pending_approval"});
    await seed("events/suspended", {title: "Suspended", providerId: "O", status: "Suspended"});
    await seed("events/cancelled", {title: "Cancelled", providerId: "O", status: "cancelled", cancellationReason: "Venue flooded"});
    assert.equal(await update("O", "events/pending", {status: "published"}), DENY);
    assert.equal(await update("O", "events/suspended", {status: "published"}), DENY);
    assert.equal(await update("O", "events/paid", {status: "cancelled"}), DENY); // use the Cancel button (cancelEvent)
    assert.equal(await update("A", "events/pending", {status: "published"}), ALLOW);
    assert.equal(await update("A", "events/suspended", {status: "published"}), ALLOW);
    assert.equal(await update("O", "events/cancelled", {status: "published"}), DENY);
    assert.equal(await update("A", "events/cancelled", {status: "published"}), DENY);
    assert.equal(await update("O", "events/cancelled", {title: "Still cancelled"}), ALLOW);
  });

  it("keep the cancellation and payout record for Cloud Functions only", async () => {
    assert.equal(await update("O", "events/cancelled", {cancellationReason: "Changed my mind"}), DENY);
    assert.equal(await update("A", "events/cancelled", {cancellationReason: "Edited"}), DENY);
    assert.equal(await update("O", "events/paid", {ticketPayoutsSettledAt: "2026-10-23"}), DENY);
  });

  it("can't be deleted once they sold paid tickets, by the organiser or an admin", async () => {
    assert.equal(await del("O", "events/paid"), DENY);
    assert.equal(await del("A", "events/paid"), DENY);
    assert.equal(await del("O", "events/free"), ALLOW);
  });
});

describe("money", () => {
  it("wallets and their history are read by the owner and admins, written by nobody", async () => {
    assert.equal(await get("B", "wallets/B"), ALLOW);
    assert.equal(await get("A", "wallets/B"), ALLOW);
    assert.equal(await get("S", "wallets/B"), DENY);
    assert.equal(await get("B", "wallets/B/transactions/t1"), ALLOW);
    assert.equal(await get("S", "wallets/B/transactions/t1"), DENY);
    assert.equal(await update("B", "wallets/B", {balance: 1000000}), DENY);
    assert.equal(await update("A", "wallets/B", {balance: 1000000}), DENY);
    assert.equal(await create("B", "wallets/B/transactions/forged", {amount: 1000000, type: "top_up"}), DENY);
  });

  it("payments and withdrawals are never written by a client", async () => {
    assert.equal(await get("B", "payments/p1"), ALLOW);
    assert.equal(await update("B", "payments/p1", {status: "success", amount: 9999999}), DENY);
    assert.equal(await create("B", "withdrawals/forged", {userId: "B", amount: 1000, status: "approved"}), DENY);
    assert.equal(await create("A", "withdrawals/forged", {userId: "B", amount: 1000, status: "approved"}), DENY);
  });

  it("the delivery PIN is read only by the buyer", async () => {
    assert.equal(await get("B", "productOrderSecrets/po1"), ALLOW);
    assert.equal(await get("S", "productOrderSecrets/po1"), DENY);
    assert.equal(await update("B", "productOrderSecrets/po1", {deliveryPin: "0000"}), DENY);
  });

  it("the ledger, alerts and rate limits are admin read-only, even for admins' browsers", async () => {
    assert.equal(await get("B", "ledger_accounts/user:B:wallet"), DENY);
    assert.equal(await get("A", "ledger_accounts/user:B:wallet"), ALLOW);
    assert.equal(await update("A", "ledger_accounts/user:B:wallet", {balanceKobo: 0}), DENY);
    assert.equal(await create("A", "ledger_journals/forged", {type: "admin_adjustment"}), DENY);
    assert.equal(await create("A", "ledger_adjustments/forged", {status: "proposed", proposedBy: "someone-else"}), DENY);
    assert.equal(await get("S", "admin_alerts/a1"), DENY);
    assert.equal(await update("A", "admin_alerts/a1", {count: 0}), DENY);
    assert.equal(await create("B", "rate_limits/withdrawal:B:60", {count: 0}), DENY);
    // Sign-up code hashes: no client access; admins can't forge one either.
    assert.equal(await get("B", "emailSignupCodes/abc"), DENY);
    assert.equal(await create("B", "emailSignupCodes/abc", {hash: "x", salt: "y", attempts: 0}), DENY);
    assert.equal(await create("A", "emailSignupCodes/abc", {hash: "x", salt: "y", attempts: 0}), DENY);
    assert.equal(await get("B", "phoneVerificationCodes/B"), DENY);
    assert.equal(await create("B", "phoneVerificationCodes/B", {hash: "x", salt: "y", attempts: 0}), DENY);
  });

  it("old coupons are read and written only by admins, so nobody can list every code", async () => {
    assert.equal(await get(null, "marketplace_coupons/c1"), DENY);
    assert.equal(await query("B", "marketplace_coupons", {code: "WELCOME10", isActive: true}), DENY);
    assert.equal(await listAll("B", "marketplace_coupons"), DENY);
    assert.equal(await get("A", "marketplace_coupons/c1"), ALLOW);
    assert.equal(await create("S", "marketplace_coupons/forged", {code: "FREE100", discountType: "percentage", discountValue: 100, isActive: true}), DENY);
    assert.equal(await update("B", "marketplace_coupons/c1", {discountValue: 100}), DENY);
    assert.equal(await del("S", "marketplace_coupons/c1"), DENY);
    assert.equal(await create("A", "marketplace_coupons/admin", {code: "ADMIN5", discountType: "percentage", discountValue: 5, isActive: true}), ALLOW);
  });

  it("promo codes are written only by admins and read only by their promoter", async () => {
    assert.equal(await get(null, "promo_codes/WELCOME10"), DENY);
    assert.equal(await get("B", "promo_codes/WELCOME10"), DENY);
    assert.equal(await get("B", "promo_codes/TOLU-AMAKA"), ALLOW);
    assert.equal(await get("S", "promo_codes/TOLU-AMAKA"), DENY);
    assert.equal(await create("S", "promo_codes/FREE100", {code: "FREE100", kind: "platform", discountType: "percentage", discountValue: 100, isActive: true}), DENY);
    assert.equal(await update("B", "promo_codes/TOLU-AMAKA", {discountValue: 100}), DENY);
    assert.equal(await del("S", "promo_codes/WELCOME10"), DENY);
    assert.equal(await get("A", "promo_codes/WELCOME10"), ALLOW);
    assert.equal(await create("A", "promo_codes/ADMIN5", {code: "ADMIN5", kind: "platform", discountType: "percentage", discountValue: 5, isActive: true}), ALLOW);
  });

  it("promoter profiles are read by their owner and written only by the backend", async () => {
    assert.equal(await get("B", "promoters/B"), ALLOW);
    assert.equal(await get("S", "promoters/B"), DENY);
    assert.equal(await get(null, "promoters/B"), DENY);
    assert.equal(await create("S", "promoters/S", {uid: "S", handle: "SEYI", status: "active"}), DENY);
    assert.equal(await update("B", "promoters/B", {status: "active"}), DENY);
    assert.equal(await get("B", "promoter_handles/BISI"), DENY);
    assert.equal(await create("S", "promoter_handles/SEYI", {uid: "S"}), DENY);
    assert.equal(await get("A", "promoters/B"), ALLOW);
  });

  it("campaigns, members and invites are read by their provider and promoters, written only by the backend", async () => {
    assert.equal(await get("S", "promo_campaigns/vip"), ALLOW);
    assert.equal(await get("P", "promo_campaigns/open"), ALLOW);
    assert.equal(await get("P", "promo_campaigns/vip"), DENY);
    assert.equal(await get("P", "promo_campaigns/vip2"), ALLOW); // a member
    assert.equal(await get("B", "promo_campaigns/open"), DENY); // pending promoter
    assert.equal(await get("O", "promo_campaigns/open"), DENY); // not a promoter
    assert.equal(await create("S", "promo_campaigns/forged", {providerId: "S", status: "active"}), DENY);
    assert.equal(await update("S", "promo_campaigns/open", {title: "Mine"}), DENY);
    assert.equal(await get("S", "promo_campaigns/open/members/P"), ALLOW);
    assert.equal(await get("P", "promo_campaigns/open/members/P"), ALLOW);
    assert.equal(await get("B", "promo_campaigns/open/members/P"), DENY);
    assert.equal(await create("P", "promo_campaigns/vip/members/P", {promoterId: "P"}), DENY);
    assert.equal(await get("P", "promo_invites/vip_P"), ALLOW);
    assert.equal(await get("S", "promo_invites/vip_P"), ALLOW);
    assert.equal(await get("B", "promo_invites/vip_P"), DENY);
    assert.equal(await update("P", "promo_invites/vip_P", {status: "accepted"}), DENY);
  });

  it("promoter settings are read by signed-in users and written only by admins", async () => {
    assert.equal(await get("B", "platform_settings/promoters"), ALLOW);
    assert.equal(await get(null, "platform_settings/promoters"), DENY);
    assert.equal(await update("P", "platform_settings/promoters", {minWithdrawal: 1}), DENY);
    assert.equal(await update("A", "platform_settings/promoters", {minWithdrawal: 2000}), ALLOW);
  });

  it("promo attributions are read by their seller and promoter only", async () => {
    assert.equal(await get("S", "promo_attributions/po1"), ALLOW);
    assert.equal(await get("P", "promo_attributions/po1"), ALLOW);
    assert.equal(await get("B", "promo_attributions/po1"), DENY);
    assert.equal(await update("P", "promo_attributions/po1", {commissionAmount: 5000}), DENY);
    assert.equal(await create("P", "promo_attributions/forged", {promoterId: "P", commissionAmount: 5000}), DENY);
  });

  it("shipping reference data is read by anyone and written only by admins", async () => {
    assert.equal(await get(null, "geo_regions/LA"), ALLOW);
    assert.equal(await get(null, "shipping_zones/south_west"), ALLOW);
    assert.equal(await get(null, "platform_settings/marketplace"), ALLOW);
    assert.equal(await get("S", "platform_settings/secret"), DENY);
    assert.equal(await update("S", "geo_regions/LA", {name: "Lagos Republic"}), DENY);
    assert.equal(await update("S", "shipping_zones/south_west", {stateCodes: ["LA", "KN"]}), DENY);
    assert.equal(await update("S", "platform_settings/marketplace", {maxShippingFee: 9999999}), DENY);
    assert.equal(await update("A", "platform_settings/marketplace", {minShippingFee: 0}), ALLOW);
  });

  it("shipping profiles are public and written only by their provider", async () => {
    assert.equal(await get(null, "shipping_profiles/sp1"), ALLOW);
    assert.equal(await create("O", "shipping_profiles/mine", shippingProfile("O")), ALLOW);
    assert.equal(await create("O", "shipping_profiles/forged", shippingProfile("S")), DENY);
    assert.equal(await update("O", "shipping_profiles/sp1", {name: "Hijacked"}), DENY);
    assert.equal(await update("S", "shipping_profiles/sp1", {name: "Bulky items"}), ALLOW);
    assert.equal(await update("S", "shipping_profiles/sp1", {providerId: "O"}), DENY);
    assert.equal(await create("O", "shipping_profiles/extra", {...shippingProfile("O"), paidOut: true}), DENY);
    assert.equal(await create("O", "shipping_profiles/noorigin", {...shippingProfile("O"), origin: "Abuja"}), DENY);
    const tooMany = Array.from({length: 101}, (_, i) => ({id: `r${i}`, destination: {type: "rest_of_country"}, fee: 1000, etaMinDays: 1, etaMaxDays: 2}));
    assert.equal(await create("O", "shipping_profiles/huge", {...shippingProfile("O"), rates: tooMany}), DENY);
    assert.equal(await del("O", "shipping_profiles/sp1"), DENY);
    assert.equal(await del("O", "shipping_profiles/mine"), ALLOW);
  });
});

// S is an unverified provider; P has been verified by an admin.
describe("verification and trust fields", () => {
  before(async () => {
    await seed("users/S", {role: "provider", verified: false});
    await seed("users/P", {role: "provider", verified: true});
    await seed("services/svcS", {userId: "S", verified: false, verifying: false, verifiedServices: []});
    await seed("field-experts/S", {userId: "S", verified: false});
    await seed("verification/vS", {userId: "S", status: "pending", type: "identity_kyc"});
    await seed("products/old", {providerId: "S", title: "Old listing", stock: 5, providerVerified: true});
  });

  it("users can't verify themselves or edit their rating totals", async () => {
    assert.equal(await update("S", "users/S", {fullName: "Seyi"}), ALLOW);
    assert.equal(await update("S", "users/S", {verified: true}), DENY);
    assert.equal(await update("S", "users/S", {isCertified: true}), DENY);
    assert.equal(await update("S", "users/S", {ratingSum: 50, ratingCount: 10}), DENY);
    assert.equal(await create("B", "users/B", {role: "client", verified: true}), DENY);
    // Email/phone verification flags come only from the auth callables.
    assert.equal(await update("S", "users/S", {phoneVerified: true}), DENY);
    assert.equal(await update("S", "users/S", {emailVerified: true}), DENY);
    assert.equal(await create("B", "users/B", {role: "client", phoneVerified: true}), DENY);
    // A verified number can't be swapped from the browser; an unverified one can.
    await seed("users/P", {role: "provider", verified: true, phoneNumber: "+2348000000001", phoneVerified: true});
    assert.equal(await update("P", "users/P", {phoneNumber: "+2348000000002"}), DENY);
    assert.equal(await update("S", "users/S", {phoneNumber: "+2348000000003"}), ALLOW);
    assert.equal(await create("B", "users/B", {role: "client"}), ALLOW);
    assert.equal(await update("A", "users/S", {verified: true}), ALLOW);
    await seed("users/S", {role: "provider", verified: false});
  });

  // BUG-059: withdrawals match the bank account's name against firstName/lastName, so once the
  // identity is verified (KYC approved) or the person can withdraw as a promoter, the name can't
  // be changed from the app; an admin can. Before, anyone who got into the account could rename
  // it to match their own bank and withdraw.
  it("lock a verified (KYC) name; payout names are server-only", async () => {
    await seed("users/K", {role: "provider", firstName: "Ada", lastName: "Obi", kycStatus: "approved"});
    assert.equal(await update("K", "users/K", {firstName: "Victor"}), DENY);
    assert.equal(await update("K", "users/K", {lastName: "Owokolade"}), DENY);
    assert.equal(await update("K", "users/K", {storeName: "Ada's Tools"}), ALLOW); // other fields still editable
    assert.equal(await update("A", "users/K", {firstName: "Adaeze"}), ALLOW); // support can correct it
    await seed("users/N", {role: "provider", firstName: "Bayo", lastName: "Ade", kycStatus: "pending"});
    assert.equal(await update("N", "users/N", {firstName: "Bayode"}), ALLOW); // not verified yet: still editable
    // BUG-071: a promoter's payouts go by the bank-confirmed payout name, so their display name is free.
    await seed("users/M", {role: "client", firstName: "Chi", lastName: "Eze", payoutName: "EZE CHINEDU"});
    await seed("promoters/M", {status: "active"});
    assert.equal(await update("M", "users/M", {lastName: "Okafor"}), ALLOW);
    // ...and nobody but the server sets or changes the payout name.
    assert.equal(await update("M", "users/M", {payoutName: "THIEF NAME"}), DENY);
    await seed("users/D", {role: "client", firstName: "Dayo", lastName: "Ola"});
    assert.equal(await update("D", "users/D", {firstName: "Dayọ"}), ALLOW); // ordinary customer
  });

  it("providers and experts can apply but not approve themselves", async () => {
    assert.equal(await update("S", "services/svcS", {verifying: true}), ALLOW);
    assert.equal(await update("S", "services/svcS", {verified: true}), DENY);
    assert.equal(await update("S", "services/svcS", {verifiedServices: [{id: "hair"}]}), DENY);
    assert.equal(await create("B", "services/svcB", {userId: "B", verified: true}), DENY);
    assert.equal(await create("B", "services/svcB", {userId: "B", verified: false, verifying: true, verifiedServices: []}), ALLOW);
    assert.equal(await update("S", "field-experts/S", {bio: "Stylist"}), ALLOW);
    assert.equal(await update("S", "field-experts/S", {verified: true}), DENY);
    assert.equal(await update("S", "field-experts/S", {ratingSum: 50}), DENY);
  });

  it("KYC is submitted by the owner but only the review trigger approves it", async () => {
    assert.equal(await update("S", "users/S", {kycStatus: "pending", kycSubmitted: true}), ALLOW);
    assert.equal(await update("S", "users/S", {kycStatus: "approved"}), DENY);
    assert.equal(await update("S", "users/S", {kycStatus: "rejected"}), DENY);
    assert.equal(await update("S", "users/S", {kycApprovedAt: "2026-11-12"}), DENY);
    assert.equal(await create("B", "users/B", {role: "client", kycStatus: "approved"}), DENY);
    await seed("users/S", {role: "provider", verified: false});
  });

  it("an expert applies through pendingExpertise; live expertise is server-only", async () => {
    assert.equal(await update("S", "field-experts/S", {pendingExpertise: [{id: "tiling", name: "Tiling"}], verifying: true}), ALLOW);
    assert.equal(await update("S", "field-experts/S", {expertise: [{id: "tiling", name: "Tiling"}]}), DENY);
    assert.equal(await update("S", "field-experts/S", {certifications: [{id: "c"}]}), DENY);
    assert.equal(await update("S", "field-experts/S", {consultationCategories: []}), DENY);
    assert.equal(await create("B", "field-experts/B", {userId: "B", verified: false, expertise: [{id: "x"}]}), DENY);
    assert.equal(await create("B", "field-experts/B", {userId: "B", verified: false, pendingExpertise: [{id: "x"}]}), ALLOW);
  });

  it("verification applications start pending and only an admin reviews them", async () => {
    assert.equal(await create("S", "verification/vNew", {userId: "S", status: "approved"}), DENY);
    assert.equal(await create("S", "verification/vNew", {userId: "S", status: "pending"}), ALLOW);
    assert.equal(await update("S", "verification/vS", {status: "approved"}), DENY);
    assert.equal(await update("S", "verification/vS", {type: "expert"}), DENY);
    assert.equal(await update("S", "verification/vS", {appliedAt: "2026-11-12"}), DENY);
    assert.equal(await create("S", "verification/vNew2", {userId: "S", status: "pending", appliedAt: "2026-11-12"}), DENY);
    assert.equal(await update("A", "verification/vS", {status: "approved"}), ALLOW);
  });

  it("a listing says its seller is verified only when an admin verified them", async () => {
    assert.equal(await create("S", "products/fake", {providerId: "S", title: "Fake", providerVerified: true}), DENY);
    assert.equal(await create("S", "products/honest", {providerId: "S", title: "Honest", providerVerified: false}), ALLOW);
    assert.equal(await create("P", "products/real", {providerId: "P", title: "Real", providerVerified: true}), ALLOW);
    // An old listing still carrying the badge can be edited without touching it...
    assert.equal(await update("S", "products/old", {stock: 4}), ALLOW);
    // ...dropped, but never re-claimed.
    assert.equal(await update("S", "products/old", {providerVerified: false}), ALLOW);
    assert.equal(await update("S", "products/old", {providerVerified: true}), DENY);
  });
});

describe("marketplace reviews, listings and catalogs", () => {
  before(async () => {
    await seed("users/S", {role: "provider", verified: false});
    await seed("users/B", {role: "client"});
    await seed("products/sProd", {providerId: "S", title: "Shampoo", rating: 4, reviewCount: 1, ratingSum: 4, providerVerified: false});
    await seed("product_reviews/o1_sProd", {productId: "sProd", buyerId: "B", rating: 4, comment: "Nice", helpfulCount: 0});
    await seed("services-catalog/hair", {serviceName: "Hairstyle", rating: 4});
    await seed("product_categories/cat_beauty", {name: "Beauty", isActive: true});
  });

  it("only providers list products, and listings start unrated", async () => {
    assert.equal(await create("B", "products/byClient", {providerId: "B", title: "Not a seller", providerVerified: false}), DENY);
    assert.equal(await create("S", "products/preRated", {providerId: "S", title: "Pre-rated", providerVerified: false, rating: 5}), DENY);
    assert.equal(await create("S", "products/fresh", {providerId: "S", title: "Fresh", providerVerified: false, rating: 0, reviewCount: 0}), ALLOW);
  });

  it("product ratings move only through submitProductReview", async () => {
    assert.equal(await update("B", "products/sProd", {rating: 5, reviewCount: 99}), DENY);
    assert.equal(await update("S", "products/sProd", {rating: 5}), DENY);
    assert.equal(await update("S", "products/sProd", {title: "Shampoo 500ml"}), ALLOW);
  });

  it("reviews can't be written by clients, only voted on and answered by the seller", async () => {
    assert.equal(await create("B", "product_reviews/forged", {productId: "sProd", buyerId: "B", rating: 5}), DENY);
    assert.equal(await update("B", "product_reviews/o1_sProd", {rating: 1}), DENY);
    assert.equal(await update("S", "product_reviews/o1_sProd", {helpfulCount: 1}), ALLOW);
    assert.equal(await update("S", "product_reviews/o1_sProd", {helpfulCount: 50}), DENY);
    assert.equal(await update("S", "product_reviews/o1_sProd", {sellerReply: {comment: "Thanks!"}}), ALLOW);
    assert.equal(await update("B", "product_reviews/o1_sProd", {sellerReply: {comment: "Fake reply"}}), DENY);
    assert.equal(await del("B", "product_reviews/o1_sProd"), DENY);
  });

  it("the services catalog and product departments are edited only by admins", async () => {
    assert.equal(await get("B", "services-catalog/hair"), ALLOW);
    assert.equal(await update("S", "services-catalog/hair", {rating: 5}), DENY);
    assert.equal(await create("S", "services-catalog/mine", {serviceName: "Mine", userId: "S"}), DENY);
    assert.equal(await update("A", "services-catalog/hair", {serviceName: "Hair Styling"}), ALLOW);
    assert.equal(await get(null, "product_categories/cat_beauty"), ALLOW);
    assert.equal(await update("S", "product_categories/cat_beauty", {name: "Hijacked"}), DENY);
    assert.equal(await update("A", "product_categories/cat_beauty", {name: "Beauty & Care"}), ALLOW);
  });
});

describe("guest browsing (signed out)", () => {
  before(async () => {
    await seed("events/draft", {title: "Draft", providerId: "O", status: "pending_approval"});
    await seed("field-experts/E", {userId: "E", userName: "Ada", verified: true, offersConsultation: true, rating: 5});
    await seed("field-experts/U", {userId: "U", userName: "Unverified", verified: false});
    await seed("services-catalog/law", {serviceName: "Law", rating: 4});
    await seed("consultationReviews/c1", {expertId: "E", rating: 5, comment: "Great"});
    await seed("public_stats/expertDirectory", {total: 1});
    await seed("users/E", {role: "provider", email: "e@example.com", phoneNumber: "+2348000000000"});
    await seed("services/E", {userId: "E", verified: true});
    await seed("reviews/r1", {providerId: "E", rating: 5});
  });

  it("see published events, never drafts", async () => {
    assert.equal(await get(null, "events/paid"), ALLOW);
    assert.equal(await get(null, "events/draft"), DENY);
    assert.equal(await queryOp(null, "events", "status", "IN", ["published", "Active"]), ALLOW);
    assert.equal(await listAll(null, "events"), DENY);
    assert.equal(await listAll("S", "events"), ALLOW);
  });

  it("see verified field experts only", async () => {
    assert.equal(await get(null, "field-experts/E"), ALLOW);
    assert.equal(await get(null, "field-experts/U"), DENY);
    assert.equal(await query(null, "field-experts", {verified: true}), ALLOW);
    assert.equal(await listAll(null, "field-experts"), DENY);
    assert.equal(await get("S", "field-experts/U"), ALLOW);
  });

  it("see the services catalog, consultation reviews and directory stats", async () => {
    assert.equal(await get(null, "services-catalog/law"), ALLOW);
    assert.equal(await listAll(null, "services-catalog"), ALLOW);
    assert.equal(await get(null, "consultationReviews/c1"), ALLOW);
    assert.equal(await get(null, "public_stats/expertDirectory"), ALLOW);
  });

  it("can't read profiles, services, service reviews or anything private", async () => {
    assert.equal(await get(null, "users/E"), DENY);
    assert.equal(await get(null, "services/E"), DENY);
    assert.equal(await get(null, "reviews/r1"), DENY);
    assert.equal(await get(null, "wallets/B"), DENY);
    assert.equal(await get(null, "eventOrders/o1"), DENY);
  });

  it("never see an expert's private side, which only the expert and admins read", async () => {
    await seed("field-experts/E/private/profile", {phoneNumber: "+2348000000000", upcomingConsultations: [{bookingId: "b1", address: "1 Home St"}]});
    assert.equal(await get(null, "field-experts/E/private/profile"), DENY);
    assert.equal(await get("S", "field-experts/E/private/profile"), DENY);
    assert.equal(await get("E", "field-experts/E/private/profile"), ALLOW);
    assert.equal(await get("A", "field-experts/E/private/profile"), ALLOW);
    assert.equal(await create("E", "field-experts/E/private/profile", {amountEarned: 1000000}), DENY);
    assert.equal(await create("E", "field-experts/E/private/other", {note: "x"}), DENY);
  });

  it("still can't write any of the public collections", async () => {
    assert.equal(await create(null, "events/guest", {title: "Guest", status: "pending_approval"}), DENY);
    assert.equal(await update(null, "field-experts/E", {rating: 1}), DENY);
    assert.equal(await create(null, "consultationReviews/forged", {expertId: "E", rating: 1}), DENY);
    assert.equal(await update(null, "services-catalog/law", {rating: 1}), DENY);
  });
});

describe("courses and certificates", () => {
  it("only the server creates enrollments, so a student can't plant fields before paying", async () => {
    assert.equal(await create("B", "courseEnrollments/B_c2", {userId: "B", courseId: "c2", paymentStatus: "unpaid", certificateId: "EB-CERT-2026-AAAA"}), DENY);
    assert.equal(await create("B", "courseEnrollments/B_c3", {userId: "B", courseId: "c3"}), DENY);
  });

  it("a student updates their progress and exam date, but never their result", async () => {
    assert.equal(await update("B", "courseEnrollments/B_c1", {progress: {completionPercentage: 40}}), ALLOW);
    assert.equal(await update("B", "courseEnrollments/B_c1", {passed: true}), DENY);
    assert.equal(await update("B", "courseEnrollments/B_c1", {certificateId: "EB-CERT-2026-AAAA"}), DENY);
  });

  it("a student disputes a grade through the server, not by writing the dispute fields", async () => {
    assert.equal(await update("B", "courseEnrollments/B_c1", {disputeStatus: "open", disputeReason: "unfair"}), DENY);
  });

  it("anyone can verify a certificate by its id, but only admins can list them", async () => {
    assert.equal(await get(null, "certificates/EB-CERT-2026-AAAA"), ALLOW);
    assert.equal(await listAll(null, "certificates"), DENY);
    assert.equal(await listAll("B", "certificates"), DENY);
    assert.equal(await listAll("A", "certificates"), ALLOW);
    assert.equal(await create("B", "certificates/EB-CERT-2026-FAKE", {userId: "B", courseId: "c1"}), DENY);
  });

  it("a course author edits the course but not the enrolled count that locks its price", async () => {
    assert.equal(await update("S", "courses/c1", {title: "Law 101 (2nd edition)"}), ALLOW);
    assert.equal(await update("S", "courses/c1", {enrolledCount: 0}), DENY);
    assert.equal(await update("S", "courses/c1", {price: 1}), DENY);
  });
});

describe("notifications", () => {
  it("only the owner or an admin creates one; nobody drops a notification in someone else's inbox", async () => {
    assert.equal(await create("B", "users/B/notifications/n_self", {title: "Reminder", read: false}), ALLOW);
    assert.equal(await create("B", "users/S/notifications/n_spoof", {title: "Payout failed", link: "https://evil.example", read: false}), DENY);
    assert.equal(await create(null, "users/S/notifications/n_guest", {title: "Hi"}), DENY);
    assert.equal(await create("A", "users/S/notifications/n_admin", {title: "From support", read: false}), ALLOW);
  });

  it("are read only by their owner", async () => {
    assert.equal(await get("S", "users/S/notifications/n_admin"), ALLOW);
    assert.equal(await get("B", "users/S/notifications/n_admin"), DENY);
  });
});

describe("public provider profiles", () => {
  it("anyone reads a provider's public record; no client writes it", async () => {
    await seed("publicProfiles/S", {displayName: "Seyi Stores", bio: "Phones and repairs", verified: false});
    assert.equal(await get(null, "publicProfiles/S"), ALLOW);
    assert.equal(await get("B", "publicProfiles/S"), ALLOW);
    assert.equal(await update("S", "publicProfiles/S", {verified: true}), DENY);
    assert.equal(await update("S", "publicProfiles/S", {bio: "Edited"}), DENY);
    assert.equal(await create("S", "publicProfiles/new", {displayName: "Forged"}), DENY);
    assert.equal(await create(null, "publicProfiles/guest", {displayName: "Forged"}), DENY);
    assert.equal(await del("S", "publicProfiles/S"), DENY);
  });

  it("the owner sets bio, city, state and cover on their users doc, within limits", async () => {
    await seed("users/S", {role: "provider", verified: false});
    assert.equal(await update("S", "users/S", {publicBio: "x".repeat(500), publicCity: "Ikeja", publicState: "Lagos"}), ALLOW);
    assert.equal(await update("S", "users/S", {coverImage: "https://example.com/cover.jpg"}), ALLOW);
    assert.equal(await update("S", "users/S", {publicBio: "x".repeat(501)}), DENY);
    assert.equal(await update("S", "users/S", {publicCity: "x".repeat(61)}), DENY);
    assert.equal(await update("S", "users/S", {publicState: "x".repeat(61)}), DENY);
    assert.equal(await update("S", "users/S", {publicBio: 42}), DENY);
    assert.equal(await update("S", "users/S", {coverImage: "x".repeat(1025)}), DENY);
    assert.equal(await update("B", "users/S", {publicBio: "Not mine"}), DENY);
    await seed("users/S", {role: "provider", verified: false});
  });
});

/**
 * A collection-group query (every collection with this id, at any depth).
 * @param {Who} who Who is asking.
 * @param {string} collection The collection id.
 * @return {Promise<number>} The HTTP status.
 */
async function listGroup(who: Who, collection: string): Promise<number> {
  const res = await fetch(`${base}:runQuery`, {method: "POST", headers: headers(who), body: JSON.stringify({
    structuredQuery: {from: [{collectionId: collection, allDescendants: true}]},
  })});
  await res.text();
  return res.status;
}

describe("access control between users", () => {
  before(async () => {
    await seed("users/C", {firstName: "Chi", email: "chi@example.com", phoneNumber: "08011111111", role: "client", location: {latitude: 6, longitude: 3}}); // the helper sends whole numbers
    await seed("users/O", {firstName: "Ola", email: "ola@example.com", role: "provider", kycStatus: "approved"});
    await seed("users/O/incomingConsultations/req1", {userId: "C", status: "pending", userName: "Chi", address: "1 Lagos Rd"});
    await seed("users/O/incomingBookings/bk1", {userId: "C", status: "pending"});
    await seed("serviceRequests/sr1", {userId: "C", status: "searching", services: [{id: "s1", price: 20000}]});
    await seed("orders/co1", {userId: "C", providerId: "O", expertId: "O", orderType: "consultation", totalAmount: 5500});
    await seed("consultationRequests/cr1", {userId: "C", status: "accepted", quotedAmount: 5500});
    await seed("consultationSessions/co1", {userId: "C", expertId: "O", providerId: "O"});
    await seed("orderSecrets/co1", {userId: "C", startOtp: "1234"});
    await seed("conversations/cv1", {participants: ["C", "O"], userId: "C", expertId: "O"});
    await seed("conversations/cv1/messages/m1", {senderId: "C", text: "Hello"});
    await seed("admins/A", {role: "admin"});
  });

  it("a user's profile (email, phone, location, KYC) is read only by them and admins", async () => {
    assert.equal(await get("C", "users/C"), ALLOW);
    assert.equal(await get("B", "users/C"), DENY);
    assert.equal(await get("O", "users/C"), DENY);
    assert.equal(await get("C", "users/O"), DENY);
    assert.equal(await get(null, "users/C"), DENY);
    assert.equal(await query("B", "users", {role: "provider"}), DENY);
    assert.equal(await listAll("B", "users"), DENY);
    assert.equal(await get("A", "users/C"), ALLOW);
  });

  it("nobody makes themselves a provider, admin or verified", async () => {
    assert.equal(await update("C", "users/C", {role: "provider"}), DENY);
    assert.equal(await update("C", "users/C", {role: "admin"}), DENY);
    assert.equal(await update("C", "users/C", {kycStatus: "approved"}), DENY);
    assert.equal(await update("C", "users/C", {emailVerified: true}), DENY);
    assert.equal(await create("C", "admins/C", {role: "admin"}), DENY);
  });

  it("a user can check whether they're an admin, but not list who the admins are", async () => {
    // No entry for C: allowed, and "not found" (404) is the answer.
    assert.notEqual(await get("C", "admins/C"), DENY);
    assert.equal(await get("C", "admins/A"), DENY);
    assert.equal(await listAll("C", "admins"), DENY);
    assert.equal(await listAll("A", "admins"), ALLOW);
  });

  it("a provider's incoming queues are theirs alone, and only the backend adds to them", async () => {
    assert.equal(await get("O", "users/O/incomingConsultations/req1"), ALLOW);
    assert.equal(await update("O", "users/O/incomingConsultations/req1", {status: "accepted"}), ALLOW);
    assert.equal(await get("B", "users/O/incomingConsultations/req1"), DENY);
    assert.equal(await listGroup("B", "incomingConsultations"), DENY);
    assert.equal(await create("B", "users/O/incomingConsultations/fake", {userId: "B", status: "pending"}), DENY);
    assert.equal(await create("B", "users/O/incomingBookings/fake", {userId: "B", status: "pending"}), DENY);
    // Planting a request in their own queue would let them accept one never offered to them.
    assert.equal(await create("O", "users/O/incomingConsultations/planted", {userId: "C", status: "pending"}), DENY);
  });

  it("a client only cancels their own service request, never edits its prices", async () => {
    assert.equal(await update("C", "serviceRequests/sr1", {services: [{id: "s1", price: 1}]}), DENY);
    assert.equal(await update("C", "serviceRequests/sr1", {status: "accepted"}), DENY);
    assert.equal(await update("B", "serviceRequests/sr1", {status: "cancelled"}), DENY);
    assert.equal(await del("C", "serviceRequests/sr1"), DENY);
    assert.equal(await update("C", "serviceRequests/sr1", {status: "cancelled", cancelledReason: "Changed my mind"}), ALLOW);
  });

  it("orders, requests, sessions and doorstep codes are read only by their own parties", async () => {
    assert.equal(await get("C", "orders/co1"), ALLOW);
    assert.equal(await get("O", "orders/co1"), ALLOW);
    assert.equal(await get("B", "orders/co1"), DENY);
    assert.equal(await update("C", "orders/co1", {totalAmount: 1}), DENY);
    assert.equal(await get("B", "consultationRequests/cr1"), DENY);
    assert.equal(await update("C", "consultationRequests/cr1", {quotedAmount: 1}), DENY);
    assert.equal(await get("B", "consultationSessions/co1"), DENY);
    assert.equal(await create("O", "consultationSessions/co1", {providerJoinedAt: "now"}), DENY);
    assert.equal(await get("C", "orderSecrets/co1"), ALLOW);
    assert.equal(await get("O", "orderSecrets/co1"), DENY); // the expert must be given the code in person
  });

  it("conversations are read and written only by their participants, as themselves", async () => {
    assert.equal(await get("C", "conversations/cv1"), ALLOW);
    assert.equal(await get("O", "conversations/cv1/messages/m1"), ALLOW);
    assert.equal(await get("B", "conversations/cv1"), DENY);
    assert.equal(await get("B", "conversations/cv1/messages/m1"), DENY);
    assert.equal(await create("O", "conversations/cv1/messages/spoof", {senderId: "C", text: "I approve"}), DENY);
    assert.equal(await update("C", "conversations/cv1/messages/m1", {text: "edited"}), DENY);
  });

  it("backend-only collections are closed to every client", async () => {
    // Real documents: some rules let a client ask about a document that doesn't exist.
    const closed = ["mail_queue/x", "paystack_events/x", "emailSignupCodes/x", "phoneVerificationCodes/C", "emailRateLimits/x",
      "phoneOtpRateLimits/x", "earning_holds/x", "promo_clicks/x", "config/payouts", "payments/x", "withdrawals/x"];
    for (const path of closed) await seed(path, {userId: "B", note: "backend only"});
    for (const path of closed) {
      assert.equal(await get("C", path), DENY, `read ${path}`);
      assert.equal(await create("C", path, {anything: true}), DENY, `write ${path}`);
      assert.equal(await get(null, path), DENY, `guest read ${path}`);
    }
  });
});

describe("chat threads (BUG-026/027)", () => {
  before(async () => {
    await seed("conversations/ct1", {participants: ["C", "O"], userId: "C", expertId: "O", lastMessage: ""});
    await seed("conversations/ct1/messages/m1", {senderId: "C", text: "private"});
    await seed("conversations/ct1/typing/O", {isTyping: true});
  });

  it("nobody adds themselves to someone else's thread, so its messages stay private", async () => {
    assert.equal(await update("B", "conversations/ct1", {participants: ["C", "O", "B"]}), DENY);
    assert.equal(await update("B", "conversations/ct1", {userId: "B"}), DENY);
    assert.equal(await get("B", "conversations/ct1/messages/m1"), DENY);
  });

  it("threads are created only on the server, never naming whoever the client likes", async () => {
    assert.equal(await create("B", "conversations/ct2", {participants: ["B", "C"], userId: "B", expertId: "C"}), DENY);
    assert.equal(await create("C", "conversations/market_C_O", {participants: ["C", "O"], userId: "C", expertId: "O"}), DENY);
  });

  it("participants update only the preview and read markers", async () => {
    assert.equal(await update("C", "conversations/ct1", {lastMessage: "hi", lastSenderId: "C", readBy: ["C"]}), ALLOW);
    assert.equal(await update("C", "conversations/ct1", {participants: ["C", "O", "B"]}), DENY);
    assert.equal(await update("O", "conversations/ct1", {orderId: "someone-elses-order"}), DENY);
    assert.equal(await update("O", "conversations/ct1", {expertName: "Impostor"}), DENY);
  });

  it("only participants post messages, and typing status is private to them", async () => {
    assert.equal(await create("B", "conversations/ct1/messages/x1", {senderId: "B", text: "spam"}), DENY);
    assert.equal(await create("O", "conversations/ct1/messages/x2", {senderId: "O", text: "Hello"}), ALLOW);
    assert.equal(await get("B", "conversations/ct1/typing/O"), DENY);
    assert.equal(await get("C", "conversations/ct1/typing/O"), ALLOW);
    assert.equal(await create("B", "conversations/ct1/typing/B", {isTyping: true}), DENY);
  });
});
