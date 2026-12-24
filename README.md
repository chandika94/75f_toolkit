# 75F Toolkit

Standalone HTML tools for analyzing 75F systems, decoding Haystack domain data, comparing recommended software artifacts, and inspecting timezone configurations.

## Tools

Tool pages live in [tools/](tools/). Each tool has a README in [info/](info/) that lists its supported features.

1. **[Haystack Domain Points Decoder](tools/haystack_domain_points_decoder.html)** - Decode 75F Haystack Domain Model JSON profiles into searchable points, enums, BACnet IDs, tags, and conditional dependency rules. ([details](info/haystack_domain_points_decoder.md))
2. **[Haystack Domain Models Comparison](tools/haystack_domain_models_comparison.html)** - Run side-by-side delta comparisons of 75F Domain Model `.jar` archives and `.json` files with deep point, BACnet, and tag diffs plus Excel/CSV export. ([details](info/haystack_domain_models_comparison.md))
3. **[CCU Logs Analyzer](tools/remote_ccu_logs_analyzer.html)** - Enterprise decoder for remote CCU SharedPreferences, alerts, ANR watchdogs, crash dumps, and reboot cycles. ([details](info/remote_ccu_logs_analyzer.md))
4. **[SmartNode Regular Update Decoder](tools/smartnode_regular_update_decoder.html)** - Interactive little-endian hex parser for `CmToCcuOverUsbSnRegularUpdateMessage_t` and `SnToCmOverAirSnRegularUpdateMessage_t` payloads. ([details](info/smartnode_regular_update_decoder.md))
5. **[PCN, CN & MSS Decoder](tools/pcn_settings_decoder.html)** - CCU log & payload decoder for Protocol Converter Node (PCN), Connect Node (CN) and MyStat Split (MSS). Supports shared PCN/MSS settings (`71→109`), Regular Update (`110`/`122`/`112`), Write Registers (`114`/`123`/`116`), and Diagnostics (`72→118`), plus all 13 Connect Node Modbus operations: sensor bus, universal inputs, relay/analog outputs, mapping configurations, diagnostics, sequence reads/writes, test, reboot and sequence error lines. Separates PCN and MSS message counts using logged device identities and explicit MyStat Split address markers, including late evidence; unidentified shared-format messages are listed separately. The standalone HTML accepts plain logs and browser-local streaming ZIP or `.7z` uploads without a server or additional files, including multiple nested logs, integrity checks and member-level source tracking. The uploaded filename remains visible after parsing. Keeps PCN-connected Modbus slaves separate from Connect Node traffic even when slave IDs overlap; logged `CONNECTNODE` records establish Connect Node addresses, while PCN server lists alone do not establish device type. Shows observed equipment models and source model versions, with association evidence and unlinked records kept explicit. Tracks sequence/firmware OTA, errors, reboots, app uptime and equipment deletion/re-pairing, with independent sequence-versus-diagnostic polling coverage. Includes request/response correlation, CRC-16 checks, register maps, charts, lifecycle filters and exports. ([details](info/pcn_settings_decoder.md))
6. **[Timezone Comparison & UTC Offset Analyzer](tools/timezone_comparison.html)** - Compare Baseline vs. Target timezone lists, resolve global city/state/country timezones, browse supported runtime IANA & regional catalogs, and inspect standard/DST UTC offsets, transition schedules, live local clocks, `time.now` references, and Excel/CSV exports. ([details](info/timezone_comparison.md))
7. **[Recommended Versions & Artifact Explorer](tools/recommended_versions.html)** - Decode bearer JWT claims and live expiry countdowns in local timezone, query `GET /artifact` (all 37 OpenAPI targets) and `GET /bundle` (CCU bundles with hydrated `ccuArtifact`, `cmArtifact`, `bacArtifact`, `homeArtifact`, and `remoteArtifact`) across **75F Prod**, **Carrier**, and **Airoverse**, compare `RECOMMENDED` / `AVAILABLE` / `LATEST_BETA` versions side-by-side, inspect sanitized release notes, export CSV/Excel/JSON reports, create, edit, delete and sync artifacts and bundles on **staging** and **QA** behind an off-by-default write switch, and optionally auto-extract portal `bearer_token` values via [token_bridge_extension/](token_bridge_extension/README.md) (download: [token_bridge_extension.zip](token_bridge_extension.zip)). ([details](info/recommended_versions.md))
8. **[PI Loop Simulator](tools/pi_loop_simulator.html)** - Interactive simulator and cross-repository parity analyzer for 75F PI control loops across **CCU** (`GenericPIController`, `ControlLoop`, `SystemPILoopController`), **CM4** (`picontrol_loop.c`), and **SmartNode / Commonv1** (`sn_profile_generic_pi.c`, `sn_profile_vav.c`, `sn_profile_dynamic_airflow_balancing.c`, `sn_profile_lighting_control.c`), featuring closed-loop plant simulation, open-loop waveforms, interactive stepping, CCU/node log replay, relay hysteresis, and side-by-side comparison. ([details](info/pi_loop_simulator.md))
9. **[JSON Data Explorer](tools/json_data_explorer.html)** - Browse large JSON datasets as paginated tables with nested-object columns, global and per-column filtering, sorting, and filtered Excel/CSV exports. ([details](info/json_data_explorer.md))
10. **[CCU Logs Comparison](tools/ccu_logs_comparison.html)** - Compare BACnet configuration and exposed objects across two remote CCU ZIP logs locally. ([details](info/ccu_logs_comparison.md))
11. **[OTA Logs Analyzer](tools/ota_logs_analyzer.html)** - Analyze CCU Android logcat, CM, device, and sensor firmware evidence in a combined local timeline, with local ZIP/7z and text log uploads. ([details](info/ota_logs_analyzer.md))

## Search Highlighting

Searches and text filters highlight matching portions of displayed results
throughout the toolkit, including column-filter matches and inspection dialogs
opened from those results. Highlights update after sorting, paging or expanding
details and disappear when the query is cleared. Existing filter semantics and
copied/exported data are unchanged. The shared implementation lives in
`scripts/toolkit_search_highlights.js` and is embedded in standalone tools by
`scripts/build_toolkit_updates.js`.

## 75F Theme

All tools and guides open in light mode until you pick another with **Theme**;
the choice is saved in the browser and shared by all of them. Both modes use the
75F palette. Neutrals come from
the "Light/Dark Mode" Figma file (Color Pallet), and the primary orange, alert
and semantic colors from the 75F Component Kit 2024. Type is Lato, bundled in
`scripts/fonts/` under the SIL Open Font License so the tools stay offline.
The theme lives in `scripts/toolkit_theme.css`: it maps every tool's own color
tokens onto the kit palette and restyles shared components (navigation, buttons,
badges, inputs, tables). `scripts/build_toolkit_updates.js` embeds it, with the
fonts inlined, in every `tools/` page after the page's own styles. Tools expose
their mode as `data-theme="light|dark"` on `<html>` or `<body>`.

## User Guides

Every tool has a **📘 User Guide** button in its navigation bar that opens the
tool's step-by-step guide, with screenshots, in a new tab so it can be followed
side by side with the tool. All guides are listed in
[guides/index.html](guides/index.html).

Guides live in [guides/](guides/) as `guides/<tool file>.html`, share
`guides/guide.css` and `guides/guide.js` (theme synced with the tools), and keep
screenshots in `guides/images/<tool>/`. Screenshots use synthetic data only,
with separate dark and `-light.webp` captures that follow the selected theme.
Click a screenshot to zoom to its original size without leaving the guide;
the pointer becomes a zoom-out icon, and clicking the image again returns to the
guide. The close button, Escape, and clicking outside the image also dismiss it.
Tools and guides share the same sticky navigation size and styling. Points Decoder,
Models Comparison, CCU Logs Analyzer, and Recommended Versions appear first. Tablets
(up to 1024px) show the first two, and phones (up to 600px) show only the selected
screen; the **•••** menu lists the rest. Hover over **•••** to open it, or over the
selected screen when it comes from the menu. Click, tap and keyboard always work on
**•••**.
The right-aligned controls are **User Guide / Release Notes / Theme** in tools and
**75F Tools / Release Notes / Theme** in guides. The contents sidebar stays below
the navigation while scrolling.
The guide link is relative (`../guides/<tool file>.html`), so it works when the
repository folder is opened from disk or deployed as a static site (for example
Azure Static Web Apps). A single tool HTML shared on its own still works, but
its guide link needs the repository layout: `tools/`, `guides/` and `scripts/`
are sibling folders. Previously bookmarked root HTML URLs must be updated to
`tools/<tool file>.html`.

## Install as an App

On Windows, double-click **[start_toolkit.bat](start_toolkit.bat)** to start
Python 3 on `http://127.0.0.1:8000` and open CCU Logs Comparison. The launcher
finishes after startup; keep the separate Python server window open while using
the toolkit, and close it to stop. It works regardless of the directory it is
launched from.

If servers are already running, the launcher lists every Python web server on
the computer, plus anything else on ports 8000-8020, with its port, content, PID
and start time. It asks whether to stop each Python server; the default is to keep
it. Other programs are listed but never stopped. Then:

- If you kept a running toolkit server, it is opened instead of starting another.
- Otherwise the toolkit starts on the first free port from 8000 to 8020. If you
  stopped a toolkit server, the launcher first asks whether to start it again.

Browsers store settings, remembered tokens and the installed app per port, so
those saved on port 8000 do not appear when the toolkit runs on another port.

For production hosting, follow the **[Static Web Apps deployment guide](guides/deployment.md)**,
including the dependency checklist, build order and Azure workflow example.

All tools and guides share one installable 75F Toolkit app. The app opens the
Points Decoder initially; use its navigation to reach the other tools.
Deploy the **whole repository** over HTTPS, or serve it on localhost; opening an
HTML file directly from disk still supports standalone tool use but cannot install
a PWA. **Install App** opens the browser's install prompt when available and
otherwise explains the browser-specific installation options. On iPhone/iPad, open the page in Safari and choose
**Share > Add to Home Screen**. Installation availability depends on the browser.
When the toolkit detects an installation, it hides the button across the suite.
Detection uses browser install events and local storage; browsers without reliable
installation/uninstallation detection may show a stale state until they offer the
install prompt again or site storage is cleared. Previously installed individual
tool apps remain separate; uninstall them and install the shared toolkit app.

The shared service worker caches all tool pages, guides and local screenshot
assets after the first successful online setup. Local analysis then works offline;
live artifact/portal APIs still require connectivity. While online, the worker
checks each page with the server, so an update shows on the next visit even on
hosts that let browsers reuse pages for a while, such as GitHub Pages. Uploaded logs, bearer tokens
and API responses are never cached by the service worker. The extension popup
remains an extension UI, not a separate installable web app.

PWA sources and generated manifests/icons live in [pwa/](pwa/); the generated
`sw.js` stays at the repository root so it can cover both tools and guides under
any static-site subpath. After changing HTML, shared assets or PWA sources,
regenerate release bundles first, then PWA assets, and include generated files:

```powershell
node scripts\build_toolkit_updates.js
node scripts\build_pwa.js
node scripts\build_toolkit_updates.js --check
node scripts\build_pwa.js --check
```

## Shared Release Notifications

Every tool and guide has a **Release Notes** button in its navigation bar. The window shows
release timestamps, affected tool titles and change details, newest first,
with the **Select Tool** dropdown, the update count right after it and the
**Mark all as seen** action on one row above the scrollable history (the count
wraps below on narrow screens). The dropdown keeps **All toolkit tools** first,
then follows the navigation order, including tools in the **•••** menu. Hover over a tool title
for its HTML filename. Timestamps are displayed in the browser's local timezone;
hover over a timestamp for its original ISO value and offset.

The history is maintained in [toolkit_updates.json](toolkit_updates.json), not
inferred from file modification times or automatically recorded file edits.
Historical entries use their Git commit timestamps, and every commit that changes
a tool HTML file must have a matching entry (its short hash as `id`) listing only
the pages whose content changed. Shared navigation-link updates are not tracked;
the regression tests enforce both rules. The notification-label rename in
`baa77f6` is intentionally omitted from the visible history. For each new release,
add an entry with a unique, stable `id`, an ISO `timestamp` including its timezone
(for example `2026-12-08T21:04:33+05:30`), a `title`, affected tool HTML filenames
in `files`, and a nonempty `changes` list. Keep existing IDs stable so previously
seen updates do not reappear as new.

After editing release notes, an HTML page's title,
[the shared window](scripts/toolkit_updates.js), or the shared navigation
([layout](scripts/toolkit_navigation.js) / [styles](scripts/toolkit_navigation.css)),
or [the shared theme](scripts/toolkit_theme.css),
regenerate the embedded copies
and include the updated HTML files:

```powershell
node scripts\build_toolkit_updates.js
node scripts\build_toolkit_updates.js --check
```

The generator validates entries, updates tool and guide navigation, embeds the
same window and history directly in all `tools/` HTML pages, and generates
`guides/toolkit_updates.js` for the guides. Do not edit the generated blocks manually.
Each HTML file still works on its own from disk, with no companion files,
server or release-note network requests. A previously shared copy contains
only the history bundled in that copy; distribute the regenerated HTML to
deliver newer notes.

Seen status is stored only in browser local storage. Hosted pages on the same
origin share it, including across open tabs. Browsers may isolate storage
between `file://` pages or block it; the window reports storage failures and
still displays the release history.

## Tests

Regression tests are in [tests/](tests/). Run them all from the repository root:

```powershell
node --test tests\
```
