# CCU Logs Comparison

The All Entities search box and category selector are top-aligned with matching
control heights; the result count remains below the selector. Narrow layouts
wrap the category group without shifting the search control.

Renatus plain searches match **exact tag or populated field names**, case-insensitively.
`schedule` does not match `scheduleStatus`, a quoted display name, domain name,
or comparison delta text. Use `scheduleStatus` for that marker,
`dis=="full display name"` or `domainName=="equipScheduleStatus"` for explicit
value comparisons. Boolean queries use exact names; explicit `==text` / `!=text`
retain indexed-text substring matching. Main and subview search and exports
use these same rules.

Tool: [ccu_logs_comparison.html](../tools/ccu_logs_comparison.html)

Comparison covers **14 of the Remote CCU Logs Analyzer's 25 component screens**:
CCU System Info, CCU Preferences, USB Events, Renatus Messages, Renatus Entities &
Writable Arrays, BACnet Config, Reboot Cycles, Predefined Alerts, Dev Settings,
CCU Sequences, System Settings, Backfill Cache, Sanity Report and HyperStat Fan Mode.
This is comparison coverage, not complete feature/UI parity. BACnet Config,
Renatus Entities and CCU System Info reuse analyzer layouts for inline views;
other supported components compare decoded fields. Energy (EaaS), Crash Dumps,
ANR Watchdogs, USB Devices, OTA Cache, Sequence Cache, Bundle OTA, Remote Status,
WebView Prefs, Replace Status and Replacing CCU Info remain unsupported.

A floating Top button appears after scrolling down 300 pixels and returns to the top of the page. Reduced-motion preferences are respected.

Renatus current values wrap within their column. Delta before/after values use matching font sizes. When priority arrays change, the delta lists actual priority-level changes without duplicating derived activePriority changes.

Renatus enum telemetry and priority values use the analyzer's `indexNumber (enumValue)` format. Before/after deltas use the corresponding archive's enum labels; Excel uses the same formatting. Raw values remain unchanged for matching and comparison.

Enum definition deltas show only added, removed, or changed entries, matched by explicit `label=index` indices or by position for plain lists. Unchanged entries are hidden in the inline Delta / Differences column and its Excel export.

Enum value lookup uses explicit indices in `label=index` definitions, including sparse or reordered lists; only plain label lists use zero-based positions.

Explicit `==text` / `!=text` Renatus subview searches include visible Delta / Differences keys and both previous and current values, including enum labels. For example, use `==bacnetId` to find records with BACnet ID differences. Plain `bacnetId` instead requires that populated field. Subview filters and Excel export retain the same matching records.

Click an entity ID or reference copy button to copy an analyzer-style filter expression for searching. Reference buttons temporarily show a checkmark and a toast displays the copied expression; clipboard failures are reported. Main and subview search accept copied expressions; use `id==@entity-id` for a standalone ID.

Copying `pointRef` or `scheduleRef` includes both reference and entity-ID criteria. For example, `((scheduleRef==\"schedule-id\" or scheduleRef==@schedule-id) or (id==\"schedule-id\" or id==@schedule-id))` finds entities referencing that schedule and the schedule itself. Other reference copies remain unchanged.

Renatus search supports exact field criteria such as `ccuRef==@controller` or `ccuRef!="controller"`, including copied parenthesized expressions joined with `or`. Quoted and `@`-prefixed reference IDs are equivalent. A leading `==text` includes matching search text; `!=text` excludes it. Plain text matches exact tags or populated field names only. Main and subview search use the same rules; exports respect the resulting selection.

Tag expressions such as `(diag and equip)` require both exact entity tags, case-insensitively. `or` is also supported, with `and` evaluated first. These expressions match tags only, not names or references, in both analyzer and comparison.

Matching markers and searched reference fields are highlighted. Matching tags appear beside the entity name when the Tags column is unavailable. Main and subview search highlights refresh with filtering and pagination.

Both tools support nested parentheses in tag expressions. `mode and (conditioning or fan)` requires the `mode` tag plus either `conditioning` or `fan`, equivalent to `((mode and conditioning) or (mode and fan))`. Matching tags remain highlighted.

Use `not` to exclude tags or grouped tag criteria. `(version and writable and not diag)` matches entities with both `version` and `writable` but without `diag`. Precedence is `not`, then `and`, then `or`; parentheses override precedence.

Compare BACnet configuration, exposed BACnet objects and selected diagnostic histories in two remote CCU ZIP archives locally in the browser. A is the baseline and B the target. Green means added, red removed, amber modified, and neutral unchanged.

The page embeds the Remote CCU Logs Analyzer parser. When the analyzer parser changes, run `node scripts\build_ccu_comparison_parser.js` and check with `node scripts\build_ccu_comparison_parser.js --check`.

Search parsing and matching are maintained in `scripts\ccu_entity_search.js`. The same generator embeds this shared source into the analyzer and comparison, preserving standalone offline pages. A bare reference key such as `roomRef` selects entities with a populated reference, not text merely mentioning that key. Reference presence can also be combined with tags, such as `point and roomRef`.

The tool follows the analyzer's primary preferences and entity companion selection rules. Configuration is compared recursively by path, with arrays matched by index. Exposed objects are matched first by unique entity ID, then by unambiguous exact room, equipment and point display names. Room, equipment and point names are compared as fields so renames and moves are highlighted when an ID remains stable. Duplicate or conflicting IDs and ambiguous fallback names are reported and excluded from the affected matching. When names are missing, unmatched object additions and removals are suppressed to avoid false changes. Object comparisons also cover BACnet ID and type, modification metadata, domain and model version, range, increment, group and unit. BACnet summary cards count distinct records (points and devices) and configuration fields separately; Renatus Entities counts distinct entities. Other component counts represent comparison rows. Counts cover the full component independent of filters.

The upload panel collapses once both logs are loaded and can be reopened. Filter by section, multiple configuration paths or object fields, status and search text. The field picker is searchable; select **All fields** to clear the field selection, click outside or press Escape to close it. Field selections remain active when switching sections. Excel export works offline and includes the currently filtered rows, plus a details sheet listing input filenames, selected fields, filters and warnings. The export button shows progress and temporarily prevents duplicate downloads. Status and affected values use the same green (added), red (removed), amber (modified), and neutral (unchanged) colors as the comparison.

The component tabs follow the analyzer's section names and ordering. The diff table and export are scoped to the selected component; BACnet includes configuration and exposed objects. Tabs without comparison support explicitly report that limitation.

If either source section is missing, that section is not compared and a warning is shown. If an ID changes along with its name or hierarchy, the object may appear as removed and added. ZIP extraction needs browser support for `DecompressionStream` with raw deflate.

Renatus messages match explicit source IDs first. Remaining messages, USB events and reboot cycles match decoded timestamps, not analyzer-generated row numbers. Entities and alerts match unique source IDs, with writable priority arrays compared as whole values. Ambiguous identities are excluded and unmatched records without identities suppress additions and removals. Other arrays are compared as whole values, so ordering matters.

The inline mode displays decoded fields in grouped cards with before/after highlights. CCU System Info includes tablet, network, memory, bundle app, and categorized property sections. With no filters active, Network, Memory and Bundle Apps use the Remote CCU Logs Analyzer renderers and show B values with compact A annotations; when filters are active, those sections switch to a focused layout containing only matching comparison fields. RX and TX are distinct traffic directions. Changed traffic sizes and memory metrics expose raw byte values on hover or focus, while diff mode and export retain the individual rows. Network interfaces are matched by name; apps by the analyzer's normalized name; permissions by name; and processes by name and PID. Duplicate or missing identities are excluded with a warning, and missing identities suppress uncertain additions and removals. Diff mode displays a comparison table. Both modes use the selected component and active filters; changing modes resets the status filter. Some analyzer sections remain unsupported.

The BACnet inline view reuses the analyzer's configuration profile and parameter breakdown and displays matched objects in room and equipment tables. Compact annotations show previous values alongside B values, and records are marked added, removed, or unchanged as appropriate. Status filters use the overall record status for BACnet objects and the field status for configuration. A matched record is modified if any field is changed, added, or removed; an added or removed record counts once. Inline mode retains surrounding fields for context. Differences-only mode omits unchanged fields of changed records. Field, section and search filters still operate on comparison rows; row counts and export reflect those filtered rows. The equipment selector affects only the on-screen hierarchy.

Room, CCU and equipment headers count the displayed compared records by status, including device records and points. Counts respond to the main filters; the equipment selector only hides groups and does not change their counts. Existing object counts count points, excluding device records.

BACnet Excel exports reconstruct matched records from the filtered selection, with one row per device or point, hierarchy columns, record status and colored affected cells. Selected object fields restrict both inline table and Excel columns; point names and hierarchy identity remain for context. Modified cells contain B followed by A on a new line. The hierarchy export honors the equipment selector and exports objects only; the main BACnet export includes configuration in a separate sheet. Components other than BACnet and Renatus Entities retain parameter-level exports.

Renatus Entities & Writable Arrays uses the analyzer directory, category metrics, All Entities, Points & History, and 17-Level Writable Priority Arrays views. Search, category/classification filters, writable-column filters, sorting, and pagination remain available. Status counts and filters classify each entity once; raw serialized source lines are excluded from differences. Tags and Unit columns are omitted to make room for a wider Delta / Differences column. Each changed field appears on its own line using the original key name (including nested paths), with current and previous values together. Priority arrays enumerate changes by level and retain the 17-level inspector. Selected fields restrict columns and deltas while keeping entity identity and actions. Excel exports the selected subview and its filtered records across pages, including the Delta / Differences column.

## Renatus search query reference

These queries work in the **main comparison search** with Renatus Entities selected and in **All Entities**, **Points & History**, and **17-Level Writable Priority Arrays**. Search is case-insensitive and combines with status, selected-field, category, classification, and column filters.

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
| Delta key | `==sourceModelVersion` | Explicitly finds visible Delta / Differences key names. |
| Delta value | `==previous-version` | Explicitly finds previous or current values in visible deltas, including formatted enum labels. |

Tag expressions support nested parentheses, with precedence **not**, then **and**, then **or**. Tags match exactly and case-insensitively. Reference keys ending in `Ref` can be used as presence conditions inside these expressions. Matching tags and reference fields are highlighted; when Tags is hidden, matched markers appear beside the entity name.

Field comparisons inspect the displayed entity's current fields (B for matched/added entities, A for removed entities). They do not compare against both archives. Explicit `==text` / `!=text` delta search includes both previous and current values. Excel export respects main and subview searches across all matching pages.

Tag, reference-presence, and field-comparison criteria can be combined with `and`, `or`, `not`, and nested parentheses. For example, `roomRef and roomRef!=SYSTEM` excludes both system references and entities without a room reference. Unsupported or malformed expressions fall back to exact tag/field-name matching. Other comparison components retain their existing plain-text searches; this query syntax applies to Renatus Entities.

References display their full keys: `siteRef`, `organizationRef`, `ccuRef`, `gatewayRef`, `floorRef`, `roomRef`, `equipRef`, `deviceRef`, `pointRef`, `scheduleRef`, `pointDefinitionRef`, `specialScheduleRef`, and `vacationRef`. Search `equipRef` for reference presence; searching `equip` does not select or highlight the reference label merely because it contains that word.
Multiple `specialScheduleRef` and `vacationRef` values are shown and copied individually.

In the inline All Entities view, schedule and vacation rows use the combined width
of Current Value, Unit and References for their details. References remain visible
and copyable below the details, and field selection still controls their visibility.
When present, `organization` and `reason` appear on separate lines with the details.
Point schedules show their nested point definitions as separate schedule blocks;
point-definition fields and references can be selected in the comparison filter.
Special schedules show each date in their range with its time window, setpoints and
limits, with one modification timestamp on the last displayed date. Very long ranges are capped at
3,660 displayed days with an explicit notice.
Schedule and vacation values use heating before cooling and preserve source
precision; incomplete fields are labeled instead of estimated.
The copy icon in entity and priority-array inspection dialogs copies the original
entity source or the priority array JSON, respectively.

Marker lists are combined with marker-valued entity fields, even when `tags` or `_markers` contains only a partial list. Boolean operands also match populated key/value tags: `profile and equip` requires a `profile` key (for example, `profile:"HYPERSTATSPLIT_CPU"`) and the `equip` marker, not an `equipRef`. Matching keys missing from the visible Tags column appear as highlighted key/value badges beside the entity name. Single-key searches such as `profile` use the same highlighting.

The writable table's **Winning Value** column has a separate numeric/text filter supporting `>`, `>=`, `<`, `<=`, `=`, `!=`, and `<>` (for example `>0` or `<=72`). These numeric operators are not general search-box syntax.

Search parsing and matching are maintained in `scripts\ccu_entity_search.js`. Run `node scripts\build_ccu_comparison_parser.js` after changing it; the generator embeds the same source into both standalone HTML tools. Verify freshness with `node scripts\build_ccu_comparison_parser.js --check`.
