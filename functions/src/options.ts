// Runtime options for every function. index.ts imports this module FIRST.
//
// Why a module of its own: firebase-functions (v7) copies the global options
// into each function when onCall/onSchedule/onDocument* is called, i.e. while
// its module loads. setGlobalOptions inside index.ts ran after every imported
// module (payments/, promoters/, …) had already defined its functions, so
// those silently got Firebase's defaults instead: 1 vCPU and NO instance cap.
// Importing this file first makes the defaults apply everywhere.
//
// Why these defaults: the project's Cloud Run CPU quota in us-central1 is 20
// vCPU, counted across every running instance (and each deploy's health-check
// instance). With ~115 functions at 1 vCPU each, ~20 warm instances used it up
// and deploys failed with "Quota exceeded for total allowable CPU per project
// per region". "gcf_gen1" gives each instance ~0.17 vCPU (at 256 MB), with one
// request at a time, and 10 instances per function: up to 10 requests at once.
import {setGlobalOptions} from "firebase-functions/v2/options";

setGlobalOptions({cpu: "gcf_gen1", maxInstances: 10});

/**
 * For the few user-facing functions that see bursts (checkout, wallet pay,
 * shipping quotes, promo codes and clicks, new service requests): a full vCPU
 * serving 40 requests at once. Two instances = 80 requests at once instead of
 * 10, for at most 2 vCPU of the quota each. Their work is mostly waiting on
 * Firestore and Paystack, which concurrency handles well.
 *
 * Raise maxInstances (or add functions here) only after the region's CPU quota
 * is increased: 6 functions × 2 instances × 1 vCPU = 12 of today's 20.
 */
export const HOT_OPTIONS = {cpu: 1, concurrency: 40, maxInstances: 2} as const;
