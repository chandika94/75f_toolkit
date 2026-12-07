# PCN & Connect Modbus Decoder

Tool: [pcn_settings_decoder.html](../pcn_settings_decoder.html)

This page decodes CCU logs and single payloads for PCN (including its configured Connect Modules and external equipment) and Connect Node Modbus traffic. It runs entirely in the browser.

## Supported functionality

- **PCN messages**
  - `71 → 109` CM_TO_DEVICE_OVER_AIR_PCN_SETTINGS (wrapped protobuf) and raw `109` PCN_Settings_t
  - Regular Update: `110`, `122` (register-type settings) and `112` (CM → CCU readback)
  - Write Registers: `114`, `123` (register-type settings) and `116`
  - Diagnostics: `72 → 118` and raw `118` PCN_ConnectDiagnosticMessage_t
- **Connect Modbus operations** (all 13 `ConnectModbusOps`): sensor bus, universal input mapped values, relay/analog output mapped values, universal input/analog out/relay mapping configs, diagnostic info, sequence register info, test operation, Connect Node write, module reboot and sequence error lines.
- **Input modes**: auto-detect (logs and single payloads), explicit message types, raw Modbus register words (16-bit / 32-bit float), and Connect Modbus RTU request/response.
- **Large log files** are parsed by a streaming worker. Pasted text uses the same parser.
- **Register views**: auto-combine 32-bit floats, combine every 2 registers, or 16-bit per register. Endianness can be auto-detected or set to BADC, ABCD, DCBA or CDAB.
- **Point labels**: float points show both registers, such as `R40000–40001`. Points recreated with new IDs but the same name are merged into one series, and every merged point ID is listed.
- **Snapshots, register map, charts and filters** for read (110/122/112), write (114/123/116) and diagnostic data, with previous/next navigation and a hex + offset view.
- **Shared chart time window**: all six graphs use the same selected range. Choose all log data, the last 5/15/30 minutes or 1/6/12/24 hours, or apply custom start/end times. Presets end at the selected device's latest sample; previous/next moves by one window. Reset restores all data. Chart summaries and telemetry CSV exports include only samples within the selected range, with inclusive boundaries. Times follow the log clock without browser timezone conversion (yearless logs currently use 2026); untimestamped payloads retain the decoder's synthetic timeline.
- **Exports**: JSON, Excel workbook (`.xlsx`) and register CSV. Active hex or a signed byte array can be copied.
- **Struct Reference**: field layouts for every supported message and Connect operation.
- **Connect settings/register view**: transactions are listed separately from PCN settings revisions, with read-response, request-only, acknowledgement or validation-warning status. The register table separates unsigned 16-bit wire words from decoded values and uses word-slot ranges for multi-register fields. Long Connect hex values wrap in the register and inspector tables; the inspector retains its abbreviated preview and full hex on hover. Read Input and Holding registers are separate spaces, even at the same numeric address. Connect layouts are operation-specific and always big-endian; PCN pairing/endianness controls do not apply. Invalid or unmatched responses remain visible in Message Inspector but are excluded from the mapped table. The default transaction is the latest validated response; write values are explicitly requested values, never confirmed readbacks.

### Connect log and payload decoding

The device selector separates **PCN RF devices / connected Modbus slaves** from **Connect Modbus slaves (Connect Nodes)** using logged configuration evidence, not slave numbers. A complete `CONNECTNODE` record containing `connectAddress` and `group` associates a Connect Node address with its RTU slave ID. For example, `connectAddress=3202, group=2` displays **Connect Node 3202 (slave 2)**; the decoder never derives an address by adding an offset to a slave number.

PCN settings and register configurations list Modbus slaves under their parent PCN node. These can be Connect Modules or external equipment; the settings and register lists do not encode that distinction, so the decoder does not infer a type from a slave ID. Slave 100 represents the PCN native device, not an additional Connect Module. The same slave ID can exist on both routes: PCN slave 2 under node 3201 remains separate from Connect Node 3202 / RTU slave 2. Device buttons show the union of slaves seen in logged configuration packets, not necessarily the current configuration.

`CCU_SERIAL_CONNECT` requests and responses are always direct ConnectModbus traffic, not PCN RF packets. A `CONNECT_NODE_WRITE` can nevertheless target a point configured on a PCN Connect Module. When the log explicitly links that point through its equipment and module device to a PCN device, the decoder matches the preceding point write by thread, time, slave ID, register and float value. It then displays the transaction under that PCN as, for example, **PCN 3203 Connect Module 108 (direct write)**. The transaction remains separate from PCN RF messages and shows the direct-channel and acknowledgement caveat; the label identifies the intended target, not a confirmed PCN delivery.

A matching slave ID alone is not enough to associate a direct transaction with a PCN module. If neither a complete point reference chain nor an unambiguous `CONNECTNODE` address is logged, the transaction remains under **Unclassified ConnectModbus traffic**. Conflicting identities also remain unclassified. Identity details and resolved Connect Node addresses are included in the inspector, register views and exports. PCN log packets are not auto-classified as RTU merely because their bytes happen to pass a Modbus CRC check.

In **Connect Transactions**, open **Message types** to select one or multiple operation types, or choose **Changed only** to find transactions with changed values. All types are selected initially; **All message types** restores the full list. The count shows matching / total transactions and how many matching transactions changed. If the active transaction is hidden by a filter, the first matching transaction is selected so its register values are displayed. When no transactions match, the previously selected values remain visible with an explanatory notice. Filters reset when changing devices or loading new data. Unidentified/invalid responses remain available in Message Inspector, without fictitious register addresses or repeated unknown-slot rows in the mapped table.

For every Connect operation with mapped register values, the timeline and selected register table highlight changes from the preceding valid value-bearing message for the same slave, operation, function and direction. Comparisons follow log packet order, even when requests and responses are interleaved. Each changed row shows the previous and current value; the timeline shows up to six changes and the register table shows all of them. A raw-byte change that decodes to the same value is labeled separately. The first valid message has no baseline, and only matching register ranges and types are compared; newly observed or absent registers are counted without assuming a previous value. Invalid or unmapped packets do not establish a baseline. Read comparisons use responses, while write comparisons use **requested** values, not confirmed readbacks; acknowledgements without a captured write request contain no values to compare. Selected-register CSV/Excel and session JSON exports include the change details.

Load/paste CCU logs containing `CCU_SERIAL_CONNECT: sendRequestAndLockComm <OPERATION> <hex>` and `handleModbusResponse : <hex>`. Connect slaves are shown separately from PCN RF nodes. The streaming worker and paste parser share the same Connect scanner. Responses are matched by slave/function within the CCU's 1000 ms transaction timeout.

Logcat often drops `sendRequestAndLockComm` lines. When that happens, the response's operation comes from the CCU's own follow-up line, `CommLock unlock :ConnectModbusSerialComm <ordinal>` or `<OPERATION> response received`. This also corrects a response that time-pairing attached to the wrong request. If those lines are missing too, a unique function code and register count identifies the operation (FC03 is only used for sequence reads).

Fixed-range operations then use their CCU register range. Sequence reads use the preceding `Point Info` lines or the previous logged sequence request, whichever fits the response size. These packets show **operationSource: Inferred** with the source used, and a size that does not fit the inferred range is flagged. Responses that cannot be identified stay raw and unmapped.

For standalone RTU hex/arrays, choose **Connect Modbus RTU Request** or **Response** (valid RTU frames also auto-detect). Response-only payloads do not contain start addresses, so register labels require request logs. Float32 values use big-endian pairs; sensor/relay/mapping registers are not automatically combined. Temperature/humidity sensor-bus readings are divided by 10; pressure stays raw because its scaling depends on the configured association. Write payloads are requested values, not confirmed readbacks. CRC, frame-size, acknowledgement and Modbus exception errors remain visible and are excluded from value charts. The in-page Struct Reference lists all operation ranges and diagnostic layouts.

CRC checks validate the supplied/logged RTU bytes. The CCU's `handleModbusResponse` log re-serializes parsed responses with a regenerated CRC, so that log cannot establish whether the original incoming serial CRC was valid.

Sensor-bus temperature/humidity display preserves the fractional result of `/ 10`; field details also show the raw register and the CCU handler's integer-truncated result. Sequence point IDs are resolved from `Point Info` request logs, and display names are used when matching point-description logs are available.

Decoder regression checks: `node --test tests\pcn_settings_decoder.test.js`.
