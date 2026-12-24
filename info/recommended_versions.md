# Recommended Versions & Artifact Explorer

Tool: [recommended_versions.html](../tools/recommended_versions.html)

This page shows recommended, available and beta software versions across 75F environments.

The refresh icon in **Target Comparison** reloads only the open product component across enabled environments. Other components and CCU bundles remain unchanged; failures are reported in the comparison and notification.

Closing artifact details opened from **Target Comparison** or from a bundle popup returns to that popup, including when using Escape or clicking outside the dialog. Close the first popup itself to dismiss it.

Component versions from `associatedArtifacts` appear directly beneath the parent version, one component per line, without an extra heading. This applies to every artifact with associations in Target Comparison, the version matrix, artifact lists, bundle component views and release-note comparisons. These are the associated versions, not standalone recommendations; missing associations are not inferred.

## Manage Versions: write operations

The **🛠️ Manage Versions** tab works with one environment at a time, chosen in its selector: `https://version-management-api.staging.service.75f.io`, `https://version-management-api.qa.service.75f.io`, or the `prod`, `carrier` and `airoverse` equivalents. The hosts are fixed in code: **Headers & Endpoints** overrides do not apply. Staging and QA data is kept out of the comparison matrix and exports.

- Switching environment clears the loaded data and turns writes off. It is blocked while an action or dialog is open.
- **Enable production** adds 75F Prod, Carrier and Airoverse to the selector. It is off after every page load and is separate from the write switch. Every production write, bulk delete included, needs the environment name typed (for example `75F Prod DELETE 7`). Production uses the same token as the rest of the page. Its API has no sync endpoints or sync fields, so those are left out.
- **Shared production data**: loading an environment here (3 requests), or the reload after a write, also updates that environment in the comparison tabs and exports. In the other direction, a complete comparison fetch (all targets and bundles, with target discovery on) is reused here without a request. A line above the list says where the data came from. Nothing is shared while a region filter or a custom endpoint is set, or when loading fails; a running fetch finishes first. Edits and deletes from the forms still check the latest record before sending.
- **Enable version management** turns the whole feature on or off (saved in the browser). **Allow write operations** unlocks writes and is off again after every page load.
- While data loads, a progress bar shows the percentage of requests finished (Android artifacts, firmware artifacts, bundles), the data received and the elapsed time. The percentage moves per request because the API gives no usable total size.
- **Artifacts / Bundles**: create (`POST`), edit (`PUT`), delete (`DELETE`) and sync (`POST /sync/...`, shown for records flagged to sync).
- **API Console**: every endpoint in the selected environment's `/v3/api-docs` that is not deprecated, including `/version`, `/artifact/lookup` and `/bundle/lookup`.
- **Change Log**: writes sent to any environment since the page was opened, with request and response. It is not saved.
- **Group by target** (Artifacts view): one collapsible group per target in name order, newest update first inside each, with **Expand All** and **Collapse All**. Each group shows its count, recommended version and latest update. The box on a group selects all its matching artifacts and opens it. The choice is saved in the browser.
- **Used By**: each artifact in this tab lists the bundles and artifacts that use it; click a name to open it. Search also matches these names. The artifact details popup shows the full list on every environment whose bundles are loaded. An artifact in use cannot be deleted until those references are removed.
- **Bulk delete**: with writes on, tick rows (or the header box for all rows shown) and choose **Delete Selected**. The dialog lists every record and needs `DELETE <count>` typed. Records are deleted one at a time, artifacts that link to others first, with progress and a **Stop** button. Records changed since loading are skipped; a lost connection, 401 or 403 ends the run. Anything not deleted stays selected. **Also delete the bundles using these artifacts** (off by default) adds those bundles to the list and deletes them before the artifacts.
- Every write shows the exact request first. Deletes and syncs need a typed confirmation.
- Release notes are edited in rendered form, with an **HTML** view for the source. Saving keeps the format the notes were stored in (plain or JSON-encoded HTML), and unedited notes are sent back unchanged. Scripts, event handlers and embedded styles are removed from edited notes.
- `PUT` replaces the whole record. The edit forms load the latest record, send every field, and stop if someone else updated it in the meantime. The API Console does not have this protection.
- Records flagged for Carrier or Airoverse are also deleted there by a delete, and written there by a sync.
- Each environment has its own token, and writes need an admin user. Paste it, or sign in at `https://internal-staging.75f.io` or `https://internal-qa.75f.io` (production: the usual portals) and let the Portal Token Bridge (1.0.10 or later) fill it while the feature is enabled.

## Supported functionality

- **Environments**: 75F Prod, Carrier and Airoverse.
- **Bearer tokens**:
  - Shows decoded JWT claims, the raw claims and a live expiry countdown in your local timezone.
  - **Auto-Pull from Portals**: reads `bearer_token` from open portal tabs through the [Portal Token Bridge extension](../token_bridge_extension/README.md) ([download](../token_bridge_extension.zip)). Tokens update without a page reload when you log in.
  - A setup guide and a copyable `bearer_token` snippet are available for manual entry.
- **APIs**:
  - `GET /artifact?type=ANDROID` and `?type=FIRMWARE` for all 37 OpenAPI targets: with bundles, 3 requests per environment. If one of the two fails, only its targets are fetched again with `GET /artifact?target=...`, one request per target, and the environment card says so. 401 and 403 are not retried, because every single request would fail the same way.
  - `GET /bundle` for CCU bundles, including the `ccuArtifact`, `cmArtifact`, `bacArtifact`, `homeArtifact` and `remoteArtifact` details
- **Headers & Endpoints**: set the source header (INTERNAL, CCU, FACILISIGHT) and the number of concurrent requests for the one-by-one fallback, or reset to the default endpoints.
- **Version matrix**: compare `RECOMMENDED`, `AVAILABLE`, `LATEST_BETA` and `DEPRECATED` versions side by side. Filters:
  - Artifact type: Android or firmware
  - Environment and status
  - Mismatches only, or newer available than recommended
  - Targets with artifacts only, or all targets
- **Release notes**: shown with unsafe HTML removed. The Recommended CCU Bundle
  Comparison shows a release-notes icon beside **Bundle Name & Status** and each
  bundle component name. The version matrix also has an icon beside every target.
  Clicking an icon opens the selected bundle, bundled component, or standalone
  recommended artifact notes for all three environments side by side in one popup
  sized to 95% of the viewport width and height. Wide release-note tables scroll
  horizontally within their environment panel rather than wrapping table cells.
  Horizontal scrolling follows the same pixel offset in the other panels, clamped
  to each panel's available range; panels without overflow remain stationary.
  the three panels also scroll horizontally on narrow screens. Missing notes, missing recommended
  bundles and fetch failures remain explicit; Notes / JSON still opens full details.
- **Exports**: Matrix CSV, Bundles CSV, All Artifacts CSV, Excel (`.xlsx`) and JSON. A summary can be copied.
  Excel stores numeric sizes as numbers while retaining versions, identifiers and timestamps as text.
  Excel's number-stored-as-text warning is suppressed for the version and identifier columns.
