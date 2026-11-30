# DragonSense Dev

DragonSense is a local companion app for the PERG. **Workouts** holds reusable interval plans. **Sessions** holds imported recordings and saved live captures. **Live** connects to the Freenove on a native development build.

## Set up Expo Dev Client

This branch builds **DragonSense Dev** with Expo Dev Client and native Bluetooth.
It installs alongside the standalone DragonSense release and keeps its own
workouts and recordings.

From `mobile/`, use Node 22 LTS (22.18+) or Node 24 LTS (24.3+). Connect
your phone by USB. For iPhone, enable Developer Mode and select an Xcode signing
team if prompted. For Android, enable USB debugging and use a machine with the
Android SDK installed.

```sh
npm ci
npm run ios:dev
# For Android, run npm run android:dev
```

The first command installs dependencies. The device command builds and installs
DragonSense Dev, then starts Metro. For later sessions using the installed
build, run `npm start` and open the development QR code with DragonSense Dev.
Use the same network for your phone and Metro. Rebuild after changing a native
dependency or plugin configuration.

## Expo Go on iOS and Android

From `mobile/`, using Node 22 LTS (22.18+) or Node 24 LTS (24.3+):

```sh
npm ci
npm run start:go
```

Use Expo Go for this project's SDK. Connect the phone and Mac to the same network and scan the QR code, or press **i** for an iOS Simulator or **a** for a running Android emulator. On a physical iPhone, use the same Expo account in Expo Go and Expo CLI.

- In **Workouts**, tap **New workout** and name the plan. Edit each piece's target and rest, then tap **Save workout**. Time and rest accept `m:ss` or whole seconds. Distance uses whole metres. The monitor skips the last piece's rest.
- In **Sessions**, tap **Import CSV** and choose a real `perg_telemetry.csv` or a DragonSense capture CSV. Metrics come from the last valid telemetry row. If you have the matching `foot_force.csv`, attach it in the session details. Force starts at the latest simultaneous four-pad sample on or before the last telemetry row. Use the force review controls to inspect earlier readings. The held last-stroke peak needs a recorded peak message.
- **Export CSV** shares the original telemetry or capture CSV as `text/csv`. An attached foot-force file has its own export. Choose **Save to Files** on iOS or an available system destination on Android.
- **View analysis demo** opens a labeled synthetic workout with sample reference and coaching results.

## Post-workout foot sensor analysis

In **Sessions**, select **Import sensor session** and open a synchronized DragonSense sensor JSON. The results show active-workout foot force distribution, catch and leg engagement metrics, and flywheel RPM and foot force on a shared timeline. Select either plot to inspect the same instant on both traces. Use **Earlier**, **Later**, and the zoom controls to navigate the session, or open **Show average stroke** when complete force traces are available.

For an archived USB recording, import `perg_telemetry.csv` and attach the matching `perg_data.csv` (Hall ADC) and `foot_force.csv` (calibrated loads). The app uses the logger's original Hall thresholds and combines the two pads per side for the traces. The archived format and current phone BLE capture lack the per-sample force validity and active interval metadata required for full analysis.

### Sensor session JSON

Use schema `dragonsense-sensors-v1`. Align each device's offset and clock drift upstream. Timestamps are elapsed microseconds on one monotonic clock. Use the sorted fields below. The app saves and exports the original input, including the raw sensor readings and calibration versions.

| Field | Contents |
| --- | --- |
| `schema`, `clock`, `sessionId` | `"dragonsense-sensors-v1"`, `"session-us"`, and a unique recording ID. Optional `recordedAt` is an ISO timestamp with a timezone for finding earlier saved workouts. |
| `active` | Non-overlapping `{startUs, endUs}` intervals. Gaps between intervals are rest. |
| `hallPulsesUs` | One edge timestamp per validated magnet pulse, eight per revolution. Use `null` for missing timestamps or `hallBreaksUs` for known clock gaps. |
| `hallAdc`, `hallThreshold` | Alternative to pulse timestamps. Provide ordered `{timestamp_us, adc_raw}` samples and calibrated `{rise, rearm}` thresholds with `rearm < rise`. |
| `feet.left`, `feet.right` | Each has `calibration` (`version`, `noiseN`, `adcRange`) and ordered `samples` (`timestamp_us`, `adc_raw`, optional `force_N`, and `status` of `valid`, `clipped`, `missing`, or `invalid`). Supply explicit sensor health from the recorder. |
| `context` | Paddling side (`paddlingSide`, left or right), `athleteId`, `equipmentId`, `footPlacementId`, `drag`, `strokeRateSpm` and `effortId` where available. |
| `settings` | Optional overrides for time windows, RPM/force thresholds, and coverage in [types.ts](src/analysis/types.ts). |
| `reference`, `prior` | Optional approved reference and established previous workout counts. See [types.ts](src/analysis/types.ts) for the versioned metadata, feature ranges and engagement direction. The app can also find an earlier comparable sensor session by `recordedAt`. |

To compute force on import, supply per-sensor `zeroMv`, `supplyMv`, `resistanceOhms`, `minConductanceUs`, `slopeLbfPerUs` and `interceptLbf`, plus either a measured `voltage_mv` on each valid sample or a calibrated `voltageTable` of `[adc, millivolts]` knots. The conversion uses the FlexiForce divider circuit and converts the calibrated pounds-force to newtons.

Use coach-labelled video and synchronized paddle force, when available, to verify estimated catch times and validate feedback rules on held-out recordings before supplying a coaching reference. Foot force reports local contact load.

## Connect to the PERG

Use the Freenove phone-relay firmware with the sensor logger connected. With the monitor powered on, **Send to Perg** scans for the monitor or reuses the live connection. Once the monitor confirms the upload, tap **START**. A monitor with older phone-relay firmware also needs **WORKOUT OFF** to arm the plan before starting. Keep DragonSense open during the workout. It records from START through STOP, including the automatic stop at the final target, then saves a CSV and opens the paddling and foot-load summary in Sessions. To clear a stored plan, use **Clear Perg workout**. A running session must be stopped on the monitor before sending or clearing a plan.

In **Live**, tap **Connect to Freenove**, wait for readings, and tap **Start manual capture**. Press each pad to check its on-screen position against the monitor. Row a few strokes to check the held peak and drive messages. Tap **Stop and save** to write the CSV and add it to Sessions. A failed write keeps the capture in memory for **Retry saving capture**.

Capture files are timestamped and stored in the app's Documents folder. `time_us` is elapsed phone receipt time in microseconds. Capture rows use the types `stats`, `drive`, and `foot_peak`. The header uses seconds for `elapsed_s` and for the per-500 m split in `pace_s`, metres for `distance_m`, watts for `watts`, strokes per minute for `stroke_rate_spm`, and pounds-force for the load fields ending in `_lb`. Empty cells mark fields absent from a message. Measured zeros are recorded as `0`.

## Development checks

```sh
npm test
npm run typecheck
```

For a device check, connect in **Live**, press a foot pad to verify readings, then send a short workout and confirm the finished session saves a CSV and opens its summary. Keep real PERG recordings local.
