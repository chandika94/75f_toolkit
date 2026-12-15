# Recommended Versions & Artifact Explorer

Tool: [recommended_versions.html](../tools/recommended_versions.html)

This page shows recommended, available and beta software versions across 75F environments.

The refresh icon in **Target Comparison** reloads only the open product component across enabled environments. Other components and CCU bundles remain unchanged; failures are reported in the comparison and notification.

Closing artifact notes opened from **Target Comparison** returns to that comparison, including when using Escape or clicking outside the dialog. Close the comparison itself to dismiss it.

Component versions from `associatedArtifacts` appear directly beneath the parent version, one component per line, without an extra heading. This applies to every artifact with associations in Target Comparison, the version matrix, artifact lists, bundle component views and release-note comparisons. These are the associated versions, not standalone recommendations; missing associations are not inferred.

## Supported functionality

- **Environments**: 75F Prod, Carrier and Airoverse.
- **Bearer tokens**:
  - Shows decoded JWT claims, the raw claims and a live expiry countdown in your local timezone.
  - **Auto-Pull from Portals**: reads `bearer_token` from open portal tabs through the [Portal Token Bridge extension](../token_bridge_extension/README.md) ([download](../token_bridge_extension.zip)). Tokens update without a page reload when you log in.
  - A setup guide and a copyable `bearer_token` snippet are available for manual entry.
- **APIs**:
  - `GET /artifact` for all 37 OpenAPI targets
  - `GET /bundle` for CCU bundles, including the `ccuArtifact`, `cmArtifact`, `bacArtifact`, `homeArtifact` and `remoteArtifact` details
- **Headers & Endpoints**: set the source header (INTERNAL, CCU, FACILISIGHT) and the number of concurrent requests, or reset to the default endpoints.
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
