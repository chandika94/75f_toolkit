# 75F Toolkit - Portal Token Bridge (Chrome/Edge Extension)

Optional Manifest V3 browser extension for zero-paste automatic `localStorage['bearer_token']` extraction from open portal tabs into [../tools/recommended_versions.html](../tools/recommended_versions.html).

The bridge checks tokens every 5 seconds while Recommended Versions is visible, and immediately when you return to its tab. Portal login or token renewal updates the inputs without a page refresh. Unchanged tokens do not redraw the inputs. Missing tokens or closed portal tabs do not erase existing inputs.

## Authorized Portal Origins
- **75F Prod**: `https://altius.75f.io`
- **Carrier**: `https://supportui.carrierclimavision.com`
- **Airoverse**: `https://portal.airoverse.com`
- **Staging**: `https://internal-staging.75f.io` (since **1.0.9**; used only when version management is enabled in Recommended Versions)
- **QA**: `https://internal-qa.75f.io` (since **1.0.10**; same condition)

## Setup (Unpacked Extension)
1. Download the package from the **Extension Setup** panel in Recommended Versions ([hosted page](https://chandika94.github.io/75f_toolkit/tools/recommended_versions.html)), or directly: [token_bridge_extension.zip](https://chandika94.github.io/75f_toolkit/token_bridge_extension.zip). Extract it. If you cloned this repository, you can use this folder instead.
2. Open `chrome://extensions` (or `edge://extensions`) and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted `token_bridge_extension` folder (the one containing `manifest.json`).
4. If you open `recommended_versions.html` as a local `file:///` page, click **Details** on **75F Toolkit - Portal Token Bridge** and enable **Allow access to file URLs**. The hosted `https://` page does not need this.
5. Open/sign in to the portals you want (`altius.75f.io`, `supportui.carrierclimavision.com`, `portal.airoverse.com`, `internal-staging.75f.io`, `internal-qa.75f.io`), then open `recommended_versions.html` and click **⚡ Auto-Pull from Open Portals** (or it will auto-pull when enabled).

## Building the Download Package
GitHub Pages serves `token_bridge_extension.zip` from the repository root on `main`. The **Download Extension** button in Recommended Versions links to that file. It must be committed, or the hosted download returns 404.

After changing any file in this folder (including this README and `manifest.json`):
1. Bump `version` in `manifest.json` if the change affects users.
2. From the repository root, rebuild the package:
   ```powershell
   node token_bridge_extension\build_package.js
   ```
3. Run the tests. They fail if the zip does not match the source files:
   ```powershell
   node --test tests\token_bridge_extension.test.js
   ```
4. Commit the source changes **and** the updated `token_bridge_extension.zip` together, then push to `main`.
5. After Pages redeploys (about 1 minute), confirm https://chandika94.github.io/75f_toolkit/token_bridge_extension.zip downloads.

Notes:
- The package contains a top-level `token_bridge_extension/` folder. It leaves out `build_package.js`.
- The build is deterministic. Text files are normalized to LF and entries use fixed timestamps, so the zip only changes when the extension content changes, regardless of `core.autocrlf`.
- `.gitattributes` marks `*.zip` as binary so git never alters it.
- Users who already installed an older version must download the new zip, replace their extracted folder, and click **Reload** on the extension in `chrome://extensions` / `edge://extensions`.

## Edge Troubleshooting
1. Open `edge://extensions`, click **Developer mode**, and enable **Allow access to file URLs** for this extension.
2. Click **Reload** on this extension, then reload the open `recommended_versions.html` tab.
3. Confirm the portal tabs are fully signed in and their URLs use the `https://` origins listed above.
4. The popup performs a direct Edge scan and can push to the Recommended Versions tab without relying on the service worker.
5. The popup shows the installed extension version beside its title, and all five portal cards immediately (scroll the list to see them all). If the version is older than the downloaded package, or cards are missing, replace the extracted folder and click **Reload** on the extensions page. It also reports the failing API call instead of scanning indefinitely.
6. Edge **Sleeping Tabs** can freeze inactive portal tabs. Script injection into a frozen tab may never return. Since **1.0.5**, the extension skips frozen/discarded tabs, reads the active/most recent portal tabs in parallel, and limits each tab read to 3 seconds. If a card shows *sleeping*, click that portal tab once, then click **Refresh**. You can also add the portal sites to **Never put these sites to sleep** in `edge://settings/system`.
7. If a card reports a read error, check the extension's **Site access** for that portal and open any sleeping/discarded portal tabs. Portal tabs and the toolkit must be in the same browser profile. File URL access only controls delivery to the local toolkit page, not portal scanning.
8. If scanning still fails, copy the popup's error text (not tokens). If no cards appear at all, right-click inside the popup, select **Inspect**, and copy the first Console error.

## Regression Tests
Run `node --test tests\token_bridge_extension.test.js` from the repository root to check callback-only APIs, JWT status, scan timeouts, permission errors, and token delivery.
