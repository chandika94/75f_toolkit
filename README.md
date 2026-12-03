# 75F Toolkit

Standalone HTML tools for analyzing 75F systems, decoding Haystack domain data, and inspecting timezone configurations.

## Tools

1. **[Haystack Domain Points Decoder](haystack_domain_points_decoder.html)** - Decode 75F Haystack Domain Model JSON profiles into searchable points, enums, BACnet IDs, tags, and conditional dependency rules.
2. **[Haystack Domain Models Comparison](haystack_domain_models_comparison.html)** - Run side-by-side delta comparisons of 75F Domain Model `.jar` archives and `.json` files with deep point, BACnet, and tag diffs plus Excel/CSV export.
3. **[Remote CCU Logs Analyzer](remote_ccu_logs_analyzer.html)** - Enterprise decoder for remote CCU SharedPreferences, alerts, ANR watchdogs, crash dumps, and reboot cycles.
4. **[SmartNode Regular Update Decoder](smartnode_regular_update_decoder.html)** - Interactive little-endian hex parser for `CmToCcuOverUsbSnRegularUpdateMessage_t` and `SnToCmOverAirSnRegularUpdateMessage_t` payloads.
5. **[Timezone Comparison & UTC Offset Analyzer](timezone_comparison.html)** - Compare Baseline vs. Target timezone lists, resolve global city/state/country timezones, browse supported runtime IANA & regional catalogs, and inspect standard/DST UTC offsets, transition schedules, live local clocks, `time.now` references, and Excel/CSV exports.