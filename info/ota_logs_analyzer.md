# OTA Logs Analyzer

Upload CCU Android logcat, CM, device and sensor logs (text, `.hex` text
captures, or ZIP/7z archives of them). Everything is processed locally in the
browser.

The page answers three questions:

1. **How many OTAs were triggered**: one per firmware metadata trigger in a
   device/CM/sensor log, or per CCU OTA process in the Android logcat.
2. **Did the new image actually load**: after all packets are transferred,
   the tool follows the device through image verification, the reboot, the
   bootloader's checks (system image invalid, SPI image signature check,
   copy, primary or fallback load) and the application banner. Each OTA is
   marked *Applied*, *Not applied* (for example, the new image was rejected
   and the fallback loaded), *Interrupted*, *Waiting/unverified* or *Already
   on device*. Sensor OTAs (such as VeroSense) track the download to the
   device, the device forwarding the image to the sensor, and the sensor's
   reported firmware version.
3. **How many times devices rebooted**: bootloader starts (or application
   banners, or deduplicated reboot messages when no boot output exists), with
   reset cause, the version that came up, and whether the reboot followed or
   interrupted an OTA.

Results are shown as summary cards, a one-line story per OTA, an activity
timeline (OTA bars, reboot marks, version changes), a percent-complete
progress chart (shared time window, drag-to-zoom, hover readout), an OTA table
with step-by-step details, a log viewer that shows each step's lines with the
surrounding log (whole boot blocks for reboots, every corrupt packet),
a reboot table and a running-version history. The raw timeline lists lines
matching fw, firmware, packet, pkt, metadata, meta_data, meta data and 75F.
It is indexed in local browser storage and deleted on a new analysis or when
the page closes.

Logged times are not converted between time zones; confirm that files belong
to the same device and that their clocks agree before comparing them.

Regenerate the embedded runtime after changing `remote_ccu_logs_analyzer.html`
parsers or any `scripts/ota_*.js` file with
`node scripts\build_ota_android_parser.js`.
