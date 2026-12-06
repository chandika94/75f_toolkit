# 75F Toolkit

Standalone HTML tools for analyzing 75F systems, decoding Haystack domain data, comparing recommended software artifacts, and inspecting timezone configurations.

## Tools

1. **[Haystack Domain Points Decoder](haystack_domain_points_decoder.html)** - Decode 75F Haystack Domain Model JSON profiles into searchable points, enums, BACnet IDs, tags, and conditional dependency rules.
2. **[Haystack Domain Models Comparison](haystack_domain_models_comparison.html)** - Run side-by-side delta comparisons of 75F Domain Model `.jar` archives and `.json` files with deep point, BACnet, and tag diffs plus Excel/CSV export.
3. **[Remote CCU Logs Analyzer](remote_ccu_logs_analyzer.html)** - Enterprise decoder for remote CCU SharedPreferences, alerts, ANR watchdogs, crash dumps, and reboot cycles.
4. **[SmartNode Regular Update Decoder](smartnode_regular_update_decoder.html)** - Interactive little-endian hex parser for `CmToCcuOverUsbSnRegularUpdateMessage_t` and `SnToCmOverAirSnRegularUpdateMessage_t` payloads.
5. **[PCN Settings & Modbus Decoder](pcn_settings_decoder.html)** - Multi-message `CCU_SERIAL` log & payload decoder for `PCN_Settings_t` (`71→109`), Regular Update (`110`/`122`/`112`), Write Registers (`114`/`123`/`116`), and Diagnostics (`72→118`) with Modbus CRC-16 verification and register correlation.
6. **[Timezone Comparison & UTC Offset Analyzer](timezone_comparison.html)** - Compare Baseline vs. Target timezone lists, resolve global city/state/country timezones, browse supported runtime IANA & regional catalogs, and inspect standard/DST UTC offsets, transition schedules, live local clocks, `time.now` references, and Excel/CSV exports.
7. **[Recommended Versions & Artifact Explorer](recommended_versions.html)** - Decode bearer JWT claims and live expiry countdowns in local timezone, query `GET /artifact` (all 37 OpenAPI targets) and `GET /bundle` (CCU bundles with hydrated `ccuArtifact`, `cmArtifact`, `bacArtifact`, `homeArtifact`, and `remoteArtifact`) across **75F Prod**, **Carrier**, and **Airoverse**, compare `RECOMMENDED` / `AVAILABLE` / `LATEST_BETA` versions side-by-side, inspect sanitized release notes, export CSV/Excel/JSON reports, and optionally auto-extract portal `bearer_token` values via [token_bridge_extension/](token_bridge_extension/README.md) (download: [token_bridge_extension.zip](token_bridge_extension.zip)).