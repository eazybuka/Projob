# PWA Phase 1 Testing & Deployment Guide

**Last Updated**: October 2, 2026

---

## Quick Start

### 1. Verify Build
```bash
cd apps/user
npm run build
```
✅ Should complete with no errors.

### 2. Start Dev Server
```bash
npm run dev
```
Visit `http://localhost:5173` in your browser.

### 3. Test Install Prompt (Chrome/Edge)
1. Open DevTools > Application > Manifest
2. Verify manifest shows `name: "EazyBuka"`, `short_name: "EazyBuka"`
3. Sign in to app
4. You should see install bottom sheet slide up
5. Click "Install Now" → native install dialog appears
6. Click "Install" → app installs to homescreen/app drawer
7. Open from homescreen → should launch in fullscreen (standalone mode)

### 4. Test Notifications
1. Open DevTools > Console
2. Look for message: `✓ pwa_notification_token_obtained`
3. Or check: `pwa_notification_permission_prompt_shown`

---

## Testing Scenarios

### Scenario A: First Visit Install
**Device**: Chrome on Android or Desktop  
**Steps**:
1. Clear cookies/cache (or use Incognito)
2. Load app
3. Sign in
4. Observe: Install bottom sheet appears immediately
5. Click "Install Now"
6. Verify: Native install dialog opens (says "Install app?")
7. Click "Install"
8. Verify: App closes and returns to homescreen
9. App icon appears on homescreen/app drawer
10. Open app from homescreen → launches fullscreen

**Expected**: Smooth, no errors. App works offline after install.

### Scenario B: Dismiss & 30-Day Reset
**Device**: Any  
**Steps**:
1. Load app (not yet installed)
2. Sign in
3. See install sheet
4. Click "Not Now"
5. Sheet closes
6. Wait 24 hours (or manually clear cookie `pwa-dismiss-until`)
7. Reload page
8. Sheet should NOT appear (dismissed for 30 days)
9. To test immediately: Open DevTools > Application > Cookies, find `pwa-dismiss-until`, delete it
10. Reload → Sheet appears again

**Expected**: Respects dismissal period. Doesn't pester users.

### Scenario C: Notification Permission Flow
**Device**: Any  
**Steps**:
1. Load app (first time)
2. Sign in
3. Look for amber "Enable Notifications?" card at top right
4. Read bullet points about what notifications cover
5. Click "Allow Notifications"
6. Native browser permission prompt appears
7. Click "Allow"
8. Card closes
9. Check DevTools Console → see `pwa_notification_permission_granted`

**If denied**:
1. Prompt closes
2. Won't show again for 24 hours
3. After 3 total denials, stops asking ("Don't ask again" behavior)

**Expected**: Permission request is educational, not aggressive. Respects user choice.

### Scenario D: Foreground Notification
**Device**: Any  
**Prerequisites**: Notification permission granted (Scenario C)  
**Steps**:
1. Keep app open and focused
2. From backend/Cloud Messaging, send notification:
   ```json
   {
     "notification": {
       "title": "Order Confirmed",
       "body": "Your booking #12345 is confirmed"
     },
     "data": {
       "type": "booking_confirmed",
       "actionUrl": "/order/12345"
     }
   }
   ```
3. Observe: Toast appears in top-right with title and body
4. Notification has close (X) button
5. Click close → toast disappears
6. Send another notification
7. Click on notification body → navigates to `/order/12345`

**Expected**: Notification appears, action works, no crashes.

### Scenario E: Update Detection
**Device**: Desktop (easier to control)  
**Steps**:
1. Install app
2. Verify version: Open DevTools Console
3. Change a visible string (e.g., in HomePage component)
4. Run `npm run build` again
5. Deploy to same URL (or just run dev server)
6. In app, switch to another tab for 5 plus seconds, then switch back
7. Blue "Update Available" banner appears at bottom
8. Click "Update Now"
9. Page reloads
10. Verify: New string is visible

**If dismissed**:
1. See "Update Available" banner
2. Click X (dismiss)
3. Banner closes
4. Won't show again for 6 hours
5. After 6 hours, shows again (automatic prompt)

**Expected**: Update flow is smooth. No crashes during reload.

### Scenario F: Offline Indicator
**Device**: Desktop or emulate offline  
**Steps**:
1. Open app
2. Open DevTools > Network tab
3. Check "Offline" checkbox
4. Observe: Red bar appears at top saying "You are offline. Some features are unavailable."
5. Uncheck "Offline"
6. Red bar disappears
7. Try navigating to a page → works (data from cache if precached)

**Expected**: Users see status clearly. App handles offline gracefully.

### Scenario G: iOS Add to Home Screen
**Device**: iPhone or iPad  
**Steps**:
1. Open app in Safari
2. Sign in
3. See bottom sheet with "Add EazyBuka to Home Screen"
4. Instructions say:
   - Tap Share (bottom button)
   - Select "Add to Home Screen"
   - Tap Add
5. Follow instructions
6. Verify: App appears on homescreen with correct icon
7. Tap app → launches fullscreen

**Expected**: Instructions are clear. Users can install PWA on iOS.

---

## Debug and Troubleshooting

### Install Prompt Not Showing

**Check**:
1. Manifest is valid: DevTools > Application > Manifest (no red errors)
2. Dismiss cookie expired: DevTools > Application > Cookies, check `pwa-dismiss-until`
3. Browser supports PWA: Chrome, Edge, Samsung, Opera (not Firefox, Safari)
4. HTTPS (if deployed; localhost is fine for dev)
5. Check console for errors: `console.error('Install prompt error:', error)`

**Fix**:
- Clear cookies for localhost
- Hard refresh (Ctrl+Shift+R)
- Check browser console for stack traces

### Notification Permission Not Asking

**Check**:
1. Permission was not already granted (DevTools > Application > Manifest > Permissions)
2. Not permanently dismissed: DevTools > LocalStorage > `pwa-permission-dismissed-permanently`
3. Not in backoff period: DevTools > LocalStorage > `pwa-last-permission-attempt`

**Fix**:
- Clear localStorage
- Hard refresh
- Or wait 24 plus hours

### Notification Not Appearing

**Check**:
1. FCM token obtained: Console > `pwa_notification_token_obtained` log
2. Message sent via Firebase Cloud Messaging (not just backend queue)
3. App is open and in foreground (background messages go to SW)
4. Correct Firebase project being used

**Fix**:
- Verify VAPID key in `.env.local`: `VITE_FIREBASE_VAPID_KEY`
- Check Firebase Console > Cloud Messaging > test send a message
- Check service worker registration: DevTools > Application > Service Workers (should be "activated and running")

### Update Prompt Not Showing

**Check**:
1. Service worker cache key changed (so new SW is detected)
2. Navigate to different tab and back (triggers SW check)
3. Not in dismiss period (6 hours): LocalStorage > `pwa-update-dismissed-until`

**Fix**:
- Clear service workers: DevTools > Application > Service Workers > Unregister
- Hard refresh
- In dev: restart `npm run dev`

---

## Production Deployment

### Pre-Deployment Checklist
- [ ] All PWA components render without errors
- [ ] Install prompt appears on first visit after auth
- [ ] Notification permission card shows
- [ ] Notifications can be sent and received
- [ ] Update detection works (test by deploying twice)
- [ ] Offline indicator shows when network drops
- [ ] Analytics events logged to Firebase

### Environment Variables Required
```bash
# .env.local (dev) or deployment platform env vars
VITE_FIREBASE_VAPID_KEY=<your-vapid-key-here>
```

Get VAPID key from:
1. Firebase Console > Project Settings > Cloud Messaging tab
2. Copy "Server public key" under "Web push certificates"
3. Add to deployment platform (Vercel, Netlify, etc.)

### Gradual Rollout Strategy

**Week 1: 10% of users**
- Monitor: Install rate, notification permission grant rate, errors
- Check: Service worker update success, offline usage patterns
- Metrics: Analytics dashboard in Firebase

**Week 2: 50% of users**
- Expand rollout
- Monitor cache hit rates, update adoption
- Review user feedback

**Week 3 to 4: 100% of users**
- Full production rollout
- Continue monitoring

### Rollback Plan

If critical issues:
1. Remove `<PwaOverlayManager />` from `App.tsx`
2. Redeploy (PWA features disabled but app still works)
3. Users keep installed app (just no new install prompts or notifications)
4. Service worker continues serving cached assets

---

## Monitoring and Metrics

### Key Events to Track
```javascript
// Firebase Analytics automatically logs these PWA events:
pwa_install_prompt_shown        // User saw install prompt
pwa_install_accepted            // User clicked Install
pwa_install_success             // App installed successfully
pwa_notification_permission_granted
pwa_foreground_notification_received
pwa_update_available
pwa_update_applied
```

### Grafana Dashboard Setup (Optional)
1. Connect Firebase Analytics to BigQuery
2. Create Grafana datasource pointing to BigQuery
3. Dashboard queries:
   - `Install rate = COUNT(pwa_install_success) / COUNT(pwa_install_prompt_shown)`
   - `Permission grant rate = COUNT(pwa_notification_permission_granted) / COUNT(pwa_notification_permission_prompt_shown)`
   - `Update adoption = COUNT(pwa_update_applied) / COUNT(pwa_update_available)`

---

## Common Questions

**Q: Can I disable PWA for testing?**  
A: Yes, comment out `<PwaOverlayManager />` in App.tsx temporarily.

**Q: Does PWA work on older browsers?**  
A: Prompts only appear on supported browsers. Others see app normally with no PWA UI.

**Q: Do installed apps update automatically?**  
A: No, user must click "Update Now" or wait 6 hours for automatic re-prompt. Service worker updates to new cache on next load.

**Q: Can I customize the install sheet colors?**  
A: Yes, edit `apps/user/src/components/pwa/install-prompt-sheet.tsx`. Colors inherit from Tailwind theme.

**Q: What if user denies notification permission?**  
A: App continues to work. Notifications won't appear in foreground, but users can still use booking or ordering features.

---

## Success Criteria

PWA Phase 1 is successful when:
- ✅ Install prompt appears to 80 plus percent of users (Chrome or Edge)
- ✅ 40 plus percent of users grant notification permission
- ✅ 0 percent service worker errors in production
- ✅ Updates deploy without breaking app functionality
- ✅ Offline indicator shows correctly when network drops
- ✅ All analytics events log to Firebase

---

**Next Phase**: After Phase 1 validation, proceed to Phase 2 (offline first caching).
