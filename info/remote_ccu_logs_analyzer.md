# Remote CCU Logs Analyzer

Tool: [remote_ccu_logs_analyzer.html](../remote_ccu_logs_analyzer.html)

This page analyzes logs collected remotely from a CCU tablet.

## Supported functionality

- **Input**: `.zip`, `.xml`, `.txt`, `.log` or `.json` files.
- **SharedPreferences**: decodes CCU preference files, including writable and history points.
- **Alerts**: shown by severity (info, success, warning, error), with a priority table and the raw data.
- **Stability events**: ANR watchdogs, crash dumps and reboot cycles.
- **Device information**: tablet details, network interfaces, memory, bundle app status and size, and system properties. Numeric-looking tablet serial numbers are displayed as identifiers, preserving leading zeros in text logs.
- **BACnet objects**: BACnet Config groups tagged objects by room and equipment using `roomRef` and `equipRef`. System profiles with `roomRef` of `@SYSTEM` are grouped by their `ccuRef` and show the CCU name when it can be resolved. The section header counts CCUs represented by system profiles or BACnet CCU devices, BACnet device entities categorized as rooms or equipment, and non-device objects including unassigned objects. These totals cover the complete dataset regardless of the selected device. Each room or CCU header counts the equipment and non-device objects currently displayed there, including objects assigned directly to a room. It also shows each equipment profile's `domainName` and `sourceModelVersion`; identical profile/version pairs are combined. Unresolved references remain visible. View all devices or select one, expand or collapse the displayed hierarchy, scroll back to the panel top, and export the selection to Excel offline. Object tables show all rows without a nested vertical scrollbar. The Renatus Entities category filter also offers BACnet.
- **USB events**: attach and detach, port open/configure, data transfer (TX/RX), errors and timeouts, and the Control Module link. Filter by device and action, and sort by timestamp.
- **Mtklog folders**: details for each folder, including retention.
- **Copy buttons** for individual values and sections.
