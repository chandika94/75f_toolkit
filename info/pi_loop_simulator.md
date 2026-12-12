# 75F PI Loop Simulator

Tool: [pi_loop_simulator.html](../tools/pi_loop_simulator.html)

Interactive browser-based Proportional-Integral (PI) loop simulator and cross-repository parity analyzer covering the 75F control loop implementations across **CCU**, **CM4**, **Commonv1**, and **SmartNode**.

## Supported PI Loop Engines

1. **CCU (`ccu` repo)**
   - `GenericPIController.java` (`PlcProfile`, `DabProfile`, `ValvePIController`, `DualDuctProfile`)
   - `ControlLoop.java` (`VavProfile`, `BypassDamperProfile`, `DabAdvancedAhu`, `VavAdvancedAhu`, `StatLoopController`, `DcwbAlgoHandler`)
   - `SystemPILoopController.java` (`DabSystemController`, `VavSystemController`)
2. **CM4 (`cm4` repo)**
   - `picontrol_loop.c` (`PiControlLoop_updateOp` used by `advProfile_SAT.c` and `advProfile_DSP.c` at 1s ticks in `central_plant_manager.c`)
3. **Commonv1 & SmartNode (`commonv1` / `smart-node` repos)**
   - `sn_profile_generic_pi.c` (`GenericPIProfile_calculatePiLoopOp` for Generic PI / PLC at 30s and Bypass Damper at 10s when `runPILoopOnNode = 1` or standalone)
   - `sn_profile_vav.c` (`VAVProfile_calculateHeatingCoolingPiLoopOp` and `VAVProfile_calculateCFMLoopOp` at 1s ticks)
   - `sn_profile_dynamic_airflow_balancing.c` + `sn_profile_common.c` (DAB midpoint-balanced damper loop)
   - `sn_profile_lighting_control.c` (analog lighting dynamic lux PI loop)

## Quick Workflow

1. **Pick a 75F Use Case Preset** (Cooling Zone, Heating / CCU PLC, Bypass Pressure, VAV TrueCFM, CM4 AdvAHU SAT, DAB Midpoint Damper, System DAB/VAV PI, or SmartNode Lighting).
2. **Choose a Test Mode**:
   - **Interactive Sandbox (Default)**: Adjust Target (Setpoint) and Sensor Reading (PV) sliders and click **Run 1 / 5 / 20 Cycles** to watch `Error → P (Now) + I (Memory) → Final Output %` update step by step with plain-English explanations.
   - **Room / Duct Auto-Sim**: Simulate closed-loop response with selectable Fast / Medium / Slow plant speed and optional target changes.
   - **Test Waveforms**: Sudden step, gradual ramp, sine wave, pulse/windup recovery, or zero-crossing square wave.
   - **Paste CCU / Node Logs**: Parse CCU `PlcProfile` logs (`processVariable: ..., targetValue: ...`), SmartNode logs (`target = ... measured = ...`), or CSV rows (`sp, pv`).
3. **Optional Comparison & Advanced Settings**: Overlay a second engine (e.g., CCU vs. SmartNode or CM4) and expand **Advanced & Firmware Settings** for cycle period, integer scaling, polarity, midpoint, relay hysteresis, and firmware quirks. Open **PI Guide & Code Matrix** in the header for a beginner primer and cross-repo comparison table.

## Regression Tests

```powershell
node --test tests\pi_loop_simulator.test.js
```
