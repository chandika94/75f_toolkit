# Haystack Domain Points Decoder

Tool: [haystack_domain_points_decoder.html](../tools/haystack_domain_points_decoder.html)

This page decodes 75F Haystack Domain Model profiles into a searchable list of points.

## Supported functionality

- **Input**: paste JSON, or load a `.json` file or a `.jar` domain model archive. Pasted JSON can be formatted or cleared.
- **Models Catalog**: browse every model in a `.jar` archive and open one to decode it.
- **Decoded points**: enums, BACnet IDs, tags and conditional dependency rules for each point.
- **Filters**: search, type, category (config/enable, association, sensor, command, tuner, setpoint/writable, status/diagnostic), config type, constraint, kind and equip.
- **Point Details**: a detail view for each point, with a button to copy the point JSON.
- **Exports**:
  - Excel (`.xlsx`) and CSV of the decoded points; Excel also includes a combined sheet of all points when multiple models are loaded
  - Models Catalog (`.xlsx`), with a combined sheet of all points across models and individual model sheets
  - BACnet points for one profile or all profiles (`.xlsx` / CSV)
  - Decoded JSON or formatted JSON, copied to the clipboard
