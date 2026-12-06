# 75F Toolkit - Portal Token Bridge (Chrome/Edge Extension)

Optional Manifest V3 browser extension for zero-paste automatic `localStorage['bearer_token']` extraction from open portal tabs into [../recommended_versions.html](../recommended_versions.html).

The bridge checks tokens every 5 seconds while Recommended Versions is visible, and immediately when you return to its tab. Portal login or token renewal updates the inputs without a page refresh. Unchanged tokens do not redraw the inputs. Missing tokens or closed portal tabs do not erase existing inputs.

## Authorized Portal Origins
- **75F Prod**: `https://altius.75f.io`
- **Carrier**: `https://supportui.carrierclimavision.com`
- **Airoverse**: `https://portal.airoverse.com`

## Setup (Unpacked Extension)
1. Open `chrome://extensions` (or `edge://extensions`) and enable **Developer mode**.
2. Click **Load unpacked** and select this `token_bridge_extension/` folder.
3. Click **Details** on **75F Toolkit - Portal Token Bridge** and enable **Allow access to file URLs** (required by Chromium for `file:///.../recommended_versions.html` tabs).
4. Open/sign in to the portals you want (`altius.75f.io`, `supportui.carrierclimavision.com`, `portal.airoverse.com`), then open `recommended_versions.html` and click **⚡ Auto-Pull from Open Portals** (or it will auto-pull when enabled).

## Edge Troubleshooting
1. Open `edge://extensions`, click **Developer mode**, and enable **Allow access to file URLs** for this extension.
2. Click **Reload** on this extension, then reload the open `recommended_versions.html` tab.
3. Confirm the portal tabs are fully signed in and their URLs use the `https://` origins listed above.
4. The popup performs a direct Edge scan and can push to the Recommended Versions tab without relying on the service worker.
5. The popup shows all three portal cards immediately and reports the failing API call instead of scanning indefinitely.
6. Edge **Sleeping Tabs** can freeze inactive portal tabs. Script injection into a frozen tab may never return. Since **1.0.5**, the extension skips frozen/discarded tabs, reads the active/most recent portal tabs in parallel, and limits each tab read to 3 seconds. If a card shows *sleeping*, click that portal tab once, then click **Refresh**. You can also add the portal sites to **Never put these sites to sleep** in `edge://settings/system`.
7. If a card reports a read error, check the extension's **Site access** for that portal and open any sleeping/discarded portal tabs. Portal tabs and the toolkit must be in the same browser profile. File URL access only controls delivery to the local toolkit page, not portal scanning.
8. If scanning still fails, copy the popup's error text (not tokens). If no cards appear at all, right-click inside the popup, select **Inspect**, and copy the first Console error.

## Regression Tests
Run `node --test token_bridge_extension\bridge.test.js` from the repository root to check callback-only APIs, JWT status, scan timeouts, permission errors, and token delivery.
