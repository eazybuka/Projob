# Implementation prompt: Switch consultation call/video to Stream.io

## Goal

Replace the Jitsi (`meet.jit.si`) voice/video call with **Stream Video** (`@stream-io/video-react-sdk`),
customized to the EasyBuka brand. Two behavioural adds requested by the user:

1. **Redirect to the consultation details page after the call ends.**
2. **Tie the call duration to the booked hours** — the call is capped to the order's `hours`, shows a
   live countdown, and auto-ends (then redirects) when time runs out.

## Decisions (locked with the user)

- **Credentials**: not provisioned yet. Build against a Cloud Function that mints the token from
  Firebase **secrets**; the call stays dark until the keys are set. Document exactly what to set.
- **Duration**: **per-call cap + countdown** = `order.hours`. Auto-end at zero. No cumulative
  cross-session metering (noted as follow-up).
- **Where**: **order page only.** The Stream call launches from the consultation **order** page
  (`consultation details.tsx`), which is the only place with a paid order + `hours`. Remove the call
  entry point from the match-result screen; `message-expert.tsx` becomes chat-only.

## Why a Cloud Function for the token

Stream needs an **API key** (public) and an **API secret** (server-only). User tokens must be signed
server-side with the secret. Per AGENTS.md ("No secrets or privileged writes on the client"), a callable
mints the token; the client never sees the secret. The callable also gates issuance to the order owner,
so only a real participant can join.

## Dependencies

- **Web** (`package.json`): add `@stream-io/video-react-sdk`. **Remove `@jitsi/react-sdk`** (it is used
  only in `message-expert.tsx`, which this change strips).
- **Functions** (`functions/package.json`): add `@stream-io/node-sdk`.
- Run `npm install` at the root and in `functions/` after editing the manifests.

## Configuration (document; do not hardcode)

Two Firebase Functions secrets, set the same way as `PAYSTACK_SECRET_KEY`:

```bash
cd functions
npx firebase functions:secrets:set STREAM_API_KEY
npx firebase functions:secrets:set STREAM_API_SECRET
```

No client env var: the callable **returns** the API key alongside the token, so the web app needs no
`VITE_STREAM_*`. Add both secret names to the callable's `secrets: [...]` array. Note the two values in
`functions/AGENTS.md` (key file `.env` row / secrets line).

## Cloud Function: `getStreamVideoToken` (add to `functions/src/index.ts`)

`onCall`, `region: "us-central1"`, `secrets: ["STREAM_API_KEY", "STREAM_API_SECRET"]`. Mirror the
existing callable style (auth check, try/catch, `logger.error("❌ getStreamVideoToken error:", e)`,
`throw new Error(msg)` on failure).

1. Require `request.auth`; `const userId = request.auth.uid`.
2. Input `{ orderId }`. Load `orders/{orderId}`; require it exists, is `orderType === "consultation"`,
   and `data.userId === userId` (ownership gate). Otherwise throw.
3. `const client = new StreamClient(process.env.STREAM_API_KEY!, process.env.STREAM_API_SECRET!);`
4. Optionally `await client.upsertUsers([{ id: userId, name: <order.userName || "User">, role: "user" }]);`
   (keeps the Stream-side display name fresh; wrap so a failure here doesn't block token issuance).
5. Validity = the booked window plus a buffer, bounded:
   `const validity = Math.min(Math.max((order.hours || 1) * 3600 + 1800, 3600), 86400);`
   `const token = client.generateUserToken({ user_id: userId, validity_in_seconds: validity });`
6. Return `{ apiKey: process.env.STREAM_API_KEY, token, userId }`.

Must pass `cd functions && npm run build`.

> Access note (follow-up, not this slice): the `default` call type lets anyone holding a valid token
> join a given call id. The call id is the opaque `requestId` and tokens are only minted to the order
> owner, so exposure is low. For stricter control, later create the call server-side with explicit
> members (`userId`, `expertId`).

## Client: new full-screen call page

**New file `src/page/field-expert/consultation-call.tsx`** (page `export default`, kebab-case, `@/` alias).

Query params (via `useSearchParams`): `orderId` (required), `mode` = `"audio" | "video"` (default
`"video"`).

Flow:
1. Load `orders/{orderId}` (getDoc is fine — this is a one-shot session bootstrap). Pull `requestId`,
   `hours`, `expertName`, `sessionType`, `userName`. If missing/not found → error state with a "Go back"
   button (mirror `message-expert`'s not-found block).
2. Call `httpsCallable(functions, "getStreamVideoToken")({ orderId })` → `{ apiKey, token, userId }`.
   On error, `toast.error("Video calling isn't available yet.")`, `console.error`, and route back to
   `/order/consultation/${orderId}`.
3. `const client = new StreamVideoClient({ apiKey, user: { id: userId, name: userName || "You" }, token });`
   Build it once (guard against React 19 StrictMode double-run — create in an effect / `useRef`, and
   `client.disconnectUser()` on cleanup).
4. `const call = client.call("default", `consult-${requestId}`);` — **same id scheme both apps share**
   (was `easybuka-consult-${requestId}`; standardize on `consult-${requestId}` and put it in the
   cross-app contract). `await call.join({ create: true });` For `mode === "audio"`, `await call.camera.disable()`.
   `call.leave()` on unmount.
5. Render:
   ```
   <StreamVideo client={client}>
     <StreamCall call={call}>
       <StreamTheme className="easybuka-call">
         <CallStage orderId={orderId} totalSeconds={hours * 3600} expertName={expertName} mode={mode} />
       </StreamTheme>
     </StreamCall>
   </StreamVideo>
   ```
   Import `"@stream-io/video-react-sdk/dist/css/styles.css"` once (top of this file).

**Inner `CallStage`** (must live inside `<StreamCall>` so the state hooks resolve):
- `const { useCallCallingState } = useCallStateHooks(); const state = useCallCallingState();`
- **Redirect on end**: when `state === CallingState.LEFT`, `navigate(`/order/consultation/${orderId}`, { replace: true })`.
- **Countdown tied to hours**: start a 1s interval when `state === CallingState.JOINED`; remaining =
  `totalSeconds - elapsed`. Render `hh:mm:ss` (or `mm:ss` under an hour) in a branded pill in a top bar
  with the expert's name. At `remaining <= 0`: `toast("Your booked time is up")`, call `call.leave()`
  (get `call` via `useCall()`), which flips state to `LEFT` and triggers the redirect above. Show a
  subtle warning style in the last 60s.
- Layout: `<SpeakerLayout />` + `<CallControls />`. The default `CallControls` hangup calls `leave`, so
  hanging up also lands on consultation details via the `LEFT` handler.

**Branding** (`.easybuka-call` scope, in the page or a small CSS file imported after the SDK CSS):
```css
.easybuka-call {
  --str-video__primary-color: #FFDB58;   /* mustard accent */
  --str-video__text-color1: #1F2937;
  --str-video__background-color1: #0b0b0b;
}
.easybuka-call { height: 100dvh; }
```
Full-viewport dark stage, mustard controls/active states, `#1F2937` on mustard for contrast.

## Wiring changes

- **`src/App.tsx`**: add `import ConsultationCall from "@/page/field-expert/consultation-call.tsx";` and
  a route under `/field-experts`: `<Route path={'consultation-call'} element={<ConsultationCall/>}/>`.
- **`src/page/order/consultation details.tsx`**: the Call and Video buttons currently navigate to the
  chat deep-link (`${chatBase}&call=audio|video`). Repoint them:
  - Call → `navigate(`/field-experts/consultation-call?orderId=${id}&mode=audio`)`
  - Video → `navigate(`/field-experts/consultation-call?orderId=${id}&mode=video`)`
  - Message button stays → `message-expert` chat unchanged.
- **`src/page/field-expert/consultation-match-result.tsx`**: remove the **Call** button from the sticky
  action bar (order-page-only decision). Keep **Message** (→ `message-expert?requestId=...`) and **Book**.
- **`src/page/field-expert/message-expert.tsx`**: strip the call feature — remove the `@jitsi/react-sdk`
  import, `CallMode`/`callMode` state, `initialCall`/`call` query param, `roomName`, the header `Phone`
  and `Video` buttons, and the entire Jitsi overlay block. Keep the chat, typing, and composer intact.
  Drop the now-unused `Phone`, `Video`, `X` icon imports and `useMemo` if it becomes unused.

## Cross-app contract (document, don't build the expert side)

The expert app must join Stream call type **`default`**, id **`consult-{requestId}`**, minting its own
token for the expert uid via an equivalent server function (Stream secret on their side). Record this in
`docs/specs/0004-consultation-match-hours/index.md` (update the existing follow-up bullet that currently
says "Voice/video is Jitsi … room `easybuka-consult-{requestId}`") and in `functions/AGENTS.md`.

## Acceptance checks

1. From **Orders → a consultation**, **Video** opens a full-screen Stream call; **Call** opens the same
   with the camera off. (With real keys set; without them, a clear toast + return to details.)
2. A **countdown** equal to the booked `hours` is visible and ticks down; at zero the call ends and the
   app lands on **`/order/consultation/{orderId}`**.
3. Tapping **hang up** ends the call and also lands on the consultation details page.
4. `message-expert` has **no** call/video buttons; the match-result sticky bar has **no** Call button.
5. A non-owner calling `getStreamVideoToken({ orderId })` is rejected (ownership gate).
6. `npm run build` (web) and `npm run lint` are clean; `cd functions && npm run build` passes.
7. `@jitsi/react-sdk` no longer appears in `package.json` or the source.

## Out of scope (note as follow-ups)

- Cumulative talk-time budget across multiple calls / both apps (this slice caps per call).
- Server-side call creation with explicit members for stricter join control.
- Ringing/incoming-call push to the expert (they join via their app's session).
