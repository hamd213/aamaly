# Aamaly device acceptance checklist

Run this checklist on the final iOS IPA only. Do not use a temporary IPA or OTA build.

## Two-device cloud sync and restore

Use two signed-in devices on the same test account. Keep a verified backup before testing.

- [ ] Create a uniquely named account on Device A while both devices are online; verify it appears on Device B.
- [ ] Edit the same record on A and B in quick succession. Confirm the record with the later `updatedAt` value remains on both devices after realtime settles.
- [ ] Create different records on both devices before either has received the other's update; confirm both records remain.
- [ ] Delete a record on A, reconnect B after it has been offline, and confirm the deleted record does not return.
- [ ] On A, enable Airplane Mode, create and edit records, close and reopen the app, then reconnect. Confirm the local edits upload.
- [ ] On B, make a separate edit while A is offline. Reconnect A and confirm both devices converge without losing the newer same-record edit.
- [ ] Create a local backup, restore it on the test account/device, and verify record counts, account balances, linked salary/installment entries, custom fields, and settings.
- [ ] Confirm that restoring does not alter records on another account.

## iPhone lock and authentication

- [ ] Enable the app lock and Face ID on a Face ID-capable iPhone.
- [ ] Lock and unlock with Face ID.
- [ ] Use the iOS device passcode fallback from the native authentication prompt.
- [ ] Repeat with Face ID unavailable/temporarily disabled in iOS settings.
- [ ] Confirm a failed/cancelled prompt leaves the app locked and does not clear saved app data.
- [ ] Confirm normal sign-in and sign-out still work.

## Touch interaction and drafts

- [ ] On iPhone, reorder custom sections, navigation modules, and Home cards using the visible up/down controls.
- [ ] Confirm each new order persists after navigating away and relaunching the app.
- [ ] Open a new custom record form, enter values, background/close the app, relaunch, and verify the draft is restored.
- [ ] Save the draft and confirm it appears exactly once; cancel a draft and confirm it is cleared.
- [ ] Repeat with a built-in module form and a salary-plan form.

## Export and startup performance

- [ ] Cold-launch the app and confirm Home appears first.
- [ ] Open a financial module and confirm its lazy-loaded screen renders without a blank/error state.
- [ ] Export an Excel file and PDF on demand; confirm both open/share successfully on iOS.
- [ ] Confirm the initial app screen does not eagerly download the export-only Excel/PDF vendor chunks.

## Evidence to record

For each run, record app build, iOS version, device model, online/offline state, test steps, and screenshots of failures. Do not include passwords, tokens, or full financial account numbers.
