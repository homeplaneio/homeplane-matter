# homeplane-matter

A **Matter bridge** that exposes homeplane device XRs to voice ecosystems
(Apple Home, Google Home, Amazon Alexa). It is the northbound sibling of
`homeplane-ui`: where that service speaks the Home Assistant WebSocket protocol,
this one speaks Matter.

```
                device XRs (homeplane.io/v1alpha1)
                 status ⇄ spec via Server-Side Apply
                              │
        ┌─────────────────────┼─────────────────────┐
   homeplane-ui          homeplane-matter        (future exporters)
   HA WS protocol        Matter fabric
        │                     │
   dashboard            Apple / Google / Alexa
```

One `MatterBridge` CR = one Matter node with an **Aggregator** endpoint and one
**bridged endpoint** per exposed device. Commissioners pair the whole bridge with
a single QR / manual code (multi-admin: pair into one ecosystem, then open a new
window to add the next).

## How a device is exposed

Selection is driven by the `MatterBridge` custom resource and per-device labels:

```yaml
apiVersion: integrations.homeplane.io/v1alpha1
kind: MatterBridge
metadata: { name: home, namespace: homeplane-system }
spec:
  namespaceSelector:                       # which rooms
    matchExpressions: [{ key: homeplane.io/room, operator: Exists }]
  deviceSelector:                          # which devices in them
    matchLabels: { homeplane.io/voice: "true" }
```

```yaml
apiVersion: homeplane.io/v1alpha1
kind: Light
metadata:
  name: decke
  namespace: wohnzimmer
  labels:      { homeplane.io/voice: "true" }      # opt in
  annotations: { homeplane.io/voice-name: "Deckenlicht" }  # name shown to voice
```

- **Opt out per device** even when the room matches: `homeplane.io/voice: "false"`
  (the `matchLabels` requires exactly `"true"`).
- **Empty `deviceSelector`** exposes every device in the matched rooms.
- The voice name defaults to a humanised `metadata.name` when the annotation is absent.

## Device contract → Matter mapping

| homeplane kind | Matter device type | Notes |
|---|---|---|
| Light (power) | On/Off Light | |
| Light (+brightness) | Dimmable Light | % ↔ level 1..254 |
| Light (+color/CT) | Extended Color Light | RGB ↔ **CIE xy**; CT in **mireds** (2000..9000 K) |
| Switch | On/Off Plug-in Unit | |
| Cover | Window Covering | position **inverted** (0=closed ↔ Matter 10000=closed) |
| Thermostat / WallThermostat | Thermostat (Heating) | heating-only; Auto/Manual/Boost → Heat (see codec) |
| WaterHeater | Thermostat (Heating) | no usable Matter water-heater type; controls `setpointHigh`, Off ↔ Off, Heat ↔ High |
| Contact | Contact Sensor | `open` ↔ `stateValue` (inverted) |
| MotionSensor | Occupancy Sensor (PIR) | observe-only; `motion` ↔ `occupancy.occupied` |
| Button | *(not exposed)* | input device, no voice use |

The scale/inversion-sensitive conversions live in [`src/codec/units.ts`](src/codec/units.ts)
and are unit-tested in [`test/units.test.ts`](test/units.test.ts).
[`test/contract.test.ts`](test/contract.test.ts) pins the contract field names
the codecs mirror to the vendored [`kinds.json`](kinds.json). Re-vendor that
file from homeplane-runtime when the contract changes.

## Control flow

- **Voice → device:** a controller command changes a Matter attribute; the codec
  translates it to a `spec` patch applied via **Server-Side Apply** with field
  manager `homeplane-matter` (co-exists with `homeplane-ui` and Rules).
- **Device → voice:** XR `status` changes are watched via informers and reflected
  onto Matter attributes. A per-endpoint shadow suppresses our own echo so a
  sync does not loop back into a spec patch.

The `MatterBridge` `status` carries the pairing code, QR URL, joined fabrics and
exposed-device count so the frontend can render the pairing flow.

## Develop

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm dev        # runs against your current kubecontext (KUBECONFIG)
```

Config is via env (see [`src/config.ts`](src/config.ts)): `BRIDGE_CR_NAMESPACE`,
`BRIDGE_CR_NAME`, `STORAGE_PATH`, `MATTER_PORT`, `MATTER_PASSCODE`,
`MATTER_DISCRIMINATOR`, `LOG_LEVEL`.

## Deploy

```bash
kubectl apply -f deploy/crd-matterbridge.yaml
kubectl apply -f deploy/rbac.yaml
kubectl apply -f deploy/deployment.yaml
kubectl apply -f deploy/example-matterbridge.yaml
```

The Deployment runs with **hostNetwork** — Matter commissioning and operational
discovery use link-local mDNS (`_matterc._udp` / `_matter._tcp`), so the bridge
must share the node's LAN with the commissioners, the same constraint as the LAN
providers. Fabric credentials persist on a PVC mounted at `/data`; keep
`replicas: 1` with the `Recreate` strategy so two bridges never share storage.

Read the pairing code:

```bash
kubectl -n homeplane-system get matterbridge home \
  -o jsonpath='{.status.commissioning.manualPairingCode}'
```

## Status & caveats

Verified headless: the bridge boots, generates a pairing code, and creates +
syncs one endpoint of every supported kind. Known v1 limitations:

- Thermostat mode round-tripping is lossy (heating-only; Auto/Boost collapse to
  Heat). Setpoint and current temperature are faithful.
- Buttons are not exposed.
- Multi-ecosystem (multi-admin) commissioning window management is minimal
  (`spec.openCommissioningWindow` is modelled but not yet wired to re-open).
