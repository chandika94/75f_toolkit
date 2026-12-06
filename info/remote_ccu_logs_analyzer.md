# Remote CCU Logs Analyzer

Tool: [remote_ccu_logs_analyzer.html](../remote_ccu_logs_analyzer.html)

This page analyzes logs collected remotely from a CCU tablet.

## Supported functionality

- **Input**: `.zip`, `.xml`, `.txt`, `.log` or `.json` files.
- **SharedPreferences**: decodes CCU preference files, including writable and history points.
- **Alerts**: shown by severity (info, success, warning, error), with a priority table and the raw data.
- **Stability events**: ANR watchdogs, crash dumps and reboot cycles.
- **Device information**: tablet details, network interfaces, memory, bundle app status and size, and system properties.
- **USB events**: attach and detach, port open/configure, data transfer (TX/RX), errors and timeouts, and the Control Module link. Filter by device and action, and sort by timestamp.
- **Mtklog folders**: details for each folder, including retention.
- **Copy buttons** for individual values and sections.
