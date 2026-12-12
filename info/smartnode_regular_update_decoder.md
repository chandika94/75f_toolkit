# SmartNode Regular Update Decoder

Tool: [smartnode_regular_update_decoder.html](../tools/smartnode_regular_update_decoder.html)

This page decodes SmartNode regular update payloads. Payloads are little-endian.

## Supported functionality

- **Message types**: auto-detected, or chosen manually:
  - USB message (57 bytes): `CmToCcuOverUsbSnRegularUpdateMessage_t`
  - OTA message (54 bytes): `SnToCmOverAirSnRegularUpdateMessage_t`
- **Hex input**: format the hex, or copy the cleaned hex.
- **Field categories**: network, temperatures, actuator and damper, inputs and UNI, hardware and flags, sensors, and Edge AO/relay status.
- **Exports**: copy or download JSON, download Excel, or copy the table.
- **Reference**: packet structures with their little-endian byte layout.
