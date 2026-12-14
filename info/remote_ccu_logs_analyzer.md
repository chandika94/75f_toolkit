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
