# Remote CCU Logs Analyzer

The All Entities search box and category selector are top-aligned; the result
count remains below the selector, and the category group wraps on narrow layouts.

Renatus plain searches match **exact tag or populated field names**, case-insensitively.
`schedule` does not match `scheduleStatus` or text in quoted `dis`/`domainName`
values. Use `scheduleStatus` for that marker, `dis=="full display name"` or
`domainName=="equipScheduleStatus"` to search a value explicitly. Boolean queries
use the same exact names. The explicit `==text` / `!=text` modes still include
or exclude substrings in indexed display text. These rules apply to all three
Renatus subviews and their filtered exports.

Tool: [remote_ccu_logs_analyzer.html](../tools/remote_ccu_logs_analyzer.html)

This page analyzes logs collected remotely from a CCU tablet.

## Supported functionality

- **Input**: `.zip`, `.xml`, `.txt`, `.log` or `.json` files.
- **SharedPreferences**: decodes CCU preference files, including writable and history points.
- **Alerts**: shown by severity (info, success, warning, error), with a priority table and the raw data.
- **Stability events**: ANR watchdogs, crash dumps and reboot cycles.
- **Device information**: tablet details, network interfaces, memory, bundle app status and size, and system properties. Numeric-looking tablet serial numbers are displayed as identifiers, preserving leading zeros in text logs.
- **BACnet objects**: BACnet Config identifies the configuration source and, when loaded, the separate entity source used for BACnet objects. It groups tagged objects by room and equipment using `roomRef` and `equipRef`. System profiles with `roomRef` of `@SYSTEM` are grouped by their `ccuRef` and show the CCU name when it can be resolved. The section header counts CCUs represented by system profiles or BACnet CCU devices, BACnet device entities categorized as rooms or equipment, and non-device objects including unassigned objects. These totals cover the complete dataset regardless of the selected device. Each room or CCU header counts the equipment and non-device objects currently displayed there, including objects assigned directly to a room. It also shows each equipment profile's `domainName` and `sourceModelVersion`; identical profile/version pairs are combined. Unresolved references remain visible. View all devices or select one, expand or collapse the displayed hierarchy, scroll back to the panel top, and export the selection to Excel offline. Object tables show all rows without a nested vertical scrollbar. The Renatus Entities category filter also offers BACnet.
- **Energy calculation caches**: `EnergyAsAFirstClassCitizenEvaluation*` equipment caches show their consumption point, linked equipment, calculation method, timestamp, retention period, unit, and available cumulative consumption or current readings. Use the table header filters to narrow results by any column, including raw data. Equipment and site timezone are resolved from the Renatus entity data when available; timestamps fall back to explicitly labeled UTC. Retention values are shown without assuming a time unit.
- **OTA progress**: OTA Cache detects OTA tags in manually collected Android logcat text files and ZIP archives, without requiring a `Renatus*` filename. Streaming uploads show bytes processed, percentage and tracked OTA attempt count. Sequential device and firmware attempts retain separate histories. CM packet requests track **CCU to CM** transfer; `CmToCcuOtaStatus_t` and `CM to Device process` identify **CM to Device** reporting, correlated by logcat thread. Device progress takes precedence when recorded; unidentified packet sources remain explicitly unclassified. Graphs plot separate transfer stages against elapsed log time. Drag across a graph or adjust its start/end sliders to filter a time period; double-click or **Reset Zoom** restores the full range without distorting the chart. Hover or keyboard focus shows one custom tooltip and a timestamp above the crosshair, without a delayed native tooltip. Missing timestamps disable time zoom. Logs are historical evidence rather than live status; packet transfer does not by itself prove firmware installation completed.
- **OTA timing and lifecycle**: Each attempt includes its start, recorded end and total duration, plus separate CCU-to-CM and CM-to-device start/end/duration rows. Stage timing starts at the first recorded stage event and ends at a complete packet count or explicit transfer-completion status; incomplete stages show their observed span instead of a fabricated completion. Firmware alerts with `mTitle='FIRMWARE OTA UPDATE...` are correlated by address, version and alert event time, including delayed persisted records; only non-zero alert IDs are displayed. The original occurrence time is retained when an initially zero-ID alert is later persisted. `ENDED`/`COMPLETED` alerts or an OTA-success reboot establish the overall end, not download completion. Matching `Reboot Alert:` messages with OTA evidence or following completed device transfer are shown with their timestamp and full recorded details. Missing completion, alert IDs and reboot evidence are explicitly reported.
- **Raw OTA alert text**: Use the document icon beside any firmware OTA alert, reboot message or firmware metadata record to inspect and copy its original Android logcat text, including timestamps, process/thread IDs, tags and all printed fields. Firmware alerts use a table matching the OTA timing typography. The alert summary and raw inspector show original, 1-based source line numbers, counting all log lines rather than only OTA evidence. Firmware alert inspection retains both the initial record and subsequent persisted records with non-zero IDs, each with its own source line number.
- **Raw logcat layout**: The inspector shows the source filename and start-to-end line range above a single, monospaced logcat block. Text is unwrapped by default with horizontal scrolling; enable **Wrap text** to wrap long lines. Non-contiguous selected records explicitly indicate omitted intervening lines. Copy retains the original text without line-range labels.
- **Combined OTA timeline and date filters**: **View all OTA progress** plots every attempt together, keeping each attempt's transfer series separate. The full-width chart uses a compact 360px height without stretching its geometry. Hover details use `nodeAddress : otaProgressType : % [Packet current/total]`. The PCN-style **Time Window** includes a sample-density brush: drag either handle to resize, drag the selected window to pan, or drag outside it to select a new range. Release to apply; the readout previews the selected dates during dragging. Handles support arrow keys and Home/End. Date controls include recorded-day buttons, 5m–24h presets, previous/next windows and exact from/to dates and times, alongside plot drag zoom. **All Data**, **Reset Zoom**, or double-click restore the full range. OTA durations of at least one hour display hours, minutes and seconds.
- **OTA summary**: A top-of-view snapshot counts devices by distinct recorded node addresses and lists every attempt's node, device type, firmware version and total OTA duration, without per-transfer progress. Completion evidence and unknown node addresses are explicitly identified; repeated updates to the same node do not inflate the device count.
- **OTA navigation**: Click **Source / attempt** in the summary to jump to that exact attempt. Each attempt's **Top** link returns to the summary to select another attempt.
- **Attempt layout**: Transfer progress appears first in a table ordered **CCU to CM**, then **CM to Device**, with packet counts, timestamps and device status in their corresponding row. Last-recorded progress follows, then timing, alerts and metadata.
- **OTA failures**: Explicit CM error reports/handling, failed validation/download/update messages and persisted failed OTA alerts are retained even when packet transfer never starts. The summary shows failed attempts and their reason; attempt details include error timestamps, source lines and raw logcat inspection. Failed attempts use the first recorded error as their end time and are not counted as completed. Routine timeout checks and timer-stop messages are not failures.
- **Log encodings**: Streaming OTA detection supports UTF-8 and BOM-marked UTF-16 LE/BE Android logcat exports, including ZIP members, while preserving original line numbers and byte-based scan progress.
- **Data source scan status**: OTA scanning has a gap below the upload zone. After successful parsing, the Data Source section automatically collapses and retains processed size, percentage and tracked attempt count in its header only. Click the header to reopen the upload controls.
- **Firmware metadata**: Multiline logcat JSON messages whose `messageType` ends with `_FIRMWARE_METADATA` are displayed as field/value tables, retaining all metadata and top-level fields. Signature bytes are shown in hexadecimal, signed decimal and their recorded representation. Raw inspection includes every original message line and source line number. Invalid or incomplete metadata is reported explicitly rather than silently discarded.
- **USB events**: attach and detach, port open/configure, data transfer (TX/RX), errors and timeouts, and the Control Module link. Filter by device and action, and sort by timestamp.
- **Mtklog folders**: details for each folder, including retention.
- **Copy buttons** for individual values and sections.
- **pointRef and scheduleRef copies** include both reference and entity-ID criteria. For example, `((scheduleRef==\"schedule-id\" or scheduleRef==@schedule-id) or (id==\"schedule-id\" or id==@schedule-id))` finds entities referencing that schedule and the schedule itself. Other reference copies remain unchanged.

## Renatus search query reference

These queries work in **All Entities**, **Points & History**, and **17-Level Writable Priority Arrays**. Search is case-insensitive and combines with the view's category, classification, and column filters.

| Use case | Example | Result |
|---|---|---|
| Plain tag/field | `temperature` | Requires that exact tag or populated field name. Ignores quoted values and key substrings: `schedule` does not match `scheduleStatus`. |
| Include text | `==temperature` | Includes entities whose searchable text contains `temperature`; this is not exact-text equality. |
| Exclude text | `!=temperature` | Excludes entities whose searchable text contains `temperature`. |
| ID text search | `==entity-id` | Explicitly finds the ID in searchable text; use `id==@entity-id` for exact identity. |
| Exact entity ID | `id==@entity-id` | Matches that exact entity ID. |
| Reference presence | `roomRef` | Requires a populated room reference; a name merely mentioning `roomRef` does not match. |
| Other populated keys | `bacnetId` | Matches entities with that exact populated key, including numeric zero. |
| Reference equality | `roomRef==@room-id` or `roomRef=="room-id"` | Matches that exact reference; quoted and `@`-prefixed IDs are equivalent. |
| Reference inequality | `ccuRef!=@controller-id` | Excludes that reference; entities without the reference also match. |
| Other field equality | `bacnetId==123` | Matches the field's exact value, rather than a substring. |
| Other field inequality | `bacnetId!=123` | Excludes that field value, including entities with a different or missing value. |
| Copied expression | `(id=="entity-id" or id==@entity-id)` | Accepts the expression copied by the ID button, including escaped quotes. |
| Copied reference expression | `(ccuRef!="controller-id" or ccuRef!=@controller-id)` | Excludes that controller in either equivalent ID form. |
| Alternative field criteria | `roomRef==@room-a or roomRef==@room-b` | Matches either field criterion. |
| Both tags | `(diag and equip)` | Requires both exact tags, not matching words in names or references. |
| Either tag | `(conditioning or fan)` | Requires either exact tag. |
| Grouped tags | `mode and (conditioning or fan)` | Requires `mode` and either `conditioning` or `fan`. |
| Equivalent expanded grouping | `((mode and conditioning) or (mode and fan))` | Matches the same entities as the preceding example. |
| Exclude a tag | `(version and writable and not diag)` | Requires `version` and `writable`, excluding entities tagged `diag`. |
| Exclude a group | `version and not (diag or fan)` | Requires `version` and neither `diag` nor `fan`. |
| Reference presence with tags | `point and roomRef` | Requires the `point` tag and a populated room reference. |
| Negated reference presence | `point and not roomRef` | Requires the `point` tag and no populated room reference. |
| Presence with value exclusion | `roomRef and roomRef!=SYSTEM` | Requires a populated room reference and excludes `SYSTEM`, including `@SYSTEM`. |
| Tags with field comparison | `point and roomRef==@room-id` | Requires the point tag and that exact room reference. |

Tag expressions support nested parentheses, with precedence **not**, then **and**, then **or**. Tags match exactly and case-insensitively. Reference keys ending in `Ref` can be used as presence conditions inside these expressions. Matching tags and reference fields are highlighted; views without a visible Tags column show matched markers beside the entity name.

Tag, reference-presence, and field-comparison criteria can be combined with `and`, `or`, `not`, and nested parentheses. For example, `roomRef and roomRef!=SYSTEM` excludes both system references and entities without a room reference. Unsupported or malformed expressions fall back to exact tag/field-name matching, not substring matching.

References display their full keys: `siteRef`, `organizationRef`, `ccuRef`, `gatewayRef`, `floorRef`, `roomRef`, `equipRef`, `deviceRef`, `pointRef`, `scheduleRef`, `pointDefinitionRef`, `specialScheduleRef`, and `vacationRef`. Search `equipRef` for reference presence; searching `equip` does not select or highlight the reference label merely because it contains that word.
Views show the source file and section where available; pasted content is labeled
as such. A sanity report extracted from preferences identifies its parent section.
The data-source header shows the uploaded filename and size, including the ZIP
archive name and compressed size.
Multiple `specialScheduleRef` and `vacationRef` values are shown and copied individually.

In the All Entities view, schedule and vacation rows combine the Current Value, Unit
and References columns into a wider area for schedule details. References remain
visible and copyable below the details; other entity rows retain their usual columns.
When present, `organization` and `reason` appear on separate lines with the details.
Point schedules display each nested point definition with its query, defaults, unit,
tags, daily values and schedule group, separated by solid lines.
Special schedules show each date in their range with its time window, setpoints and
limits, with one modification timestamp on the last displayed date. Very long ranges are capped at
3,660 displayed days with an explicit notice.
Schedule and vacation values use heating before cooling and preserve source
precision; incomplete fields are labeled instead of estimated.
The copy icon in an inspection dialog copies its data; for entities it copies the
original source, and for priority arrays it copies the array as JSON.

Marker lists are combined with marker-valued entity fields, even when `tags` or `_markers` contains only a partial list. Boolean operands also match populated key/value tags: `profile and equip` requires a `profile` key (for example, `profile:"HYPERSTATSPLIT_CPU"`) and the `equip` marker, not an `equipRef`. Matching keys missing from the visible Tags column appear as highlighted key/value badges beside the entity name. Single-key searches such as `profile` use the same highlighting.

The writable table's **Winning Value** column has a separate numeric/text filter supporting `>`, `>=`, `<`, `<=`, `=`, `!=`, and `<>` (for example `>0` or `<=72`). These numeric operators are not general search-box syntax.

Search parsing and matching are maintained in `scripts\ccu_entity_search.js`. Run `node scripts\build_ccu_comparison_parser.js` after changing it; the generator embeds the same source into both standalone HTML tools. Verify freshness with `node scripts\build_ccu_comparison_parser.js --check`.
