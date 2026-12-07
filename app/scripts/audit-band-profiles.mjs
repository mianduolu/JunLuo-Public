#!/usr/bin/env node
/*
 * Static + simulated verification for wearable device profiles.
 *
 * It loads the TypeScript modules through a synchronous transpile hook so the
 * exact production tables and probe logic are exercised without a device.
 * No BLE connection is opened here; real-hardware coverage is tracked in
 * src/bodySignal/BAND_SUPPORT.md.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const scriptDir = dirname(fileURLToPath(import.meta.url));

require.extensions['.ts'] = (module, filename) => {
  const source = readFileSync(filename, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: filename,
  }).outputText;
  module._compile(output, filename);
};

const {
  BAND_DEVICE_DESCRIPTORS,
  getBandDeviceDescriptor,
  matchBandDeviceByName,
  resolveBandDeviceDescriptor,
  resolveBandDeviceDescriptorForProfile,
} = require('../src/bodySignal/deviceProfiles.ts');
const { rankColmiScanCandidate } = require('../src/bodySignal/colmi/colmiDeviceFilter.ts');
const { probeBodySignalCapabilities } = require('../src/bodySignal/device/bodySignalCapabilityProbe.ts');

const FEE0 = '0000fee0-0000-1000-8000-00805f9b34fb';
const ACTIVITY_CONTROL = '00000004-0000-3512-2118-0009af100700';
const ACTIVITY_DATA = '00000005-0000-3512-2118-0009af100700';
const BATTERY_CHARACTERISTIC = '00000006-0000-3512-2118-0009af100700';
const HR_SERVICE = '0000180d-0000-1000-8000-00805f9b34fb';
const HR_MEASUREMENT = '00002a37-0000-1000-8000-00805f9b34fb';
const HUAMI_WRITE = '00000016-0000-3512-2118-0009af100700';
const HUAMI_READ = '00000017-0000-3512-2118-0009af100700';
const FE95 = '0000fe95-0000-1000-8000-00805f9b34fb';
const FE95_READ = '00000051-0000-1000-8000-00805f9b34fb';
const FE95_WRITE = '00000052-0000-1000-8000-00805f9b34fb';
const FE95_ACTIVITY = '00000053-0000-1000-8000-00805f9b34fb';

const readable = (uuid, overrides = {}) => ({
  isReadable: true,
  serviceUUID: FEE0,
  uuid,
  ...overrides,
});
const notifiable = (uuid, overrides = {}) => readable(uuid, { isNotifiable: true, ...overrides });
const writable = (uuid, overrides = {}) => readable(uuid, { isWritableWithResponse: true, ...overrides });

function miBand6Services({ withActivity = true, withBattery = true } = {}) {
  const fee0 = [
    writable(HUAMI_WRITE, { serviceUUID: FEE0 }),
    notifiable(HUAMI_READ, { isWritableWithResponse: true, serviceUUID: FEE0 }),
  ];
  if (withActivity) {
    fee0.push(notifiable(ACTIVITY_CONTROL, { isWritableWithResponse: true, serviceUUID: FEE0 }));
    fee0.push(notifiable(ACTIVITY_DATA, { serviceUUID: FEE0 }));
  }
  if (withBattery) fee0.push(readable(BATTERY_CHARACTERISTIC, { serviceUUID: FEE0 }));
  return [
    { characteristics: fee0, uuid: FEE0 },
    { characteristics: [notifiable(HR_MEASUREMENT, { serviceUUID: HR_SERVICE })], uuid: HR_SERVICE },
  ];
}

function fe95Services({ withStandardHeartRate = true } = {}) {
  const services = [{
    characteristics: [
      notifiable(FE95_READ, { serviceUUID: FE95 }),
      writable(FE95_WRITE, { serviceUUID: FE95 }),
      notifiable(FE95_ACTIVITY, { serviceUUID: FE95 }),
    ],
    uuid: FE95,
  }];
  if (withStandardHeartRate) {
    services.push({
      characteristics: [notifiable(HR_MEASUREMENT, { serviceUUID: HR_SERVICE })],
      uuid: HR_SERVICE,
    });
  }
  return services;
}

let checks = 0;
const check = (label, fn) => { fn(); checks += 1; return label; };

// 1. Advertising-name profiles -------------------------------------------------
check('Mi Band 6 names keep working', () => {
  for (const name of ['Mi Smart Band 6', 'Xiaomi Smart Band 6', 'Mi Band 6', '  mi smart band 6  ']) {
    assert.equal(matchBandDeviceByName(name)?.id, 'mi_band_6', name);
  }
});

check('8 Pro and 9 Pro suffix names resolve to the Pro profile', () => {
  assert.equal(matchBandDeviceByName('Xiaomi Smart Band 8 Pro 1A2F')?.id, 'xiaomi_smart_band_8_pro');
  assert.equal(matchBandDeviceByName('xiaomi smart band 8 pro')?.id, 'xiaomi_smart_band_8_pro');
  assert.equal(matchBandDeviceByName('Xiaomi Smart Band 9 Pro ABCD')?.id, 'xiaomi_smart_band_9_pro');
  assert.equal(matchBandDeviceByName('Xiaomi Smart Band 8 1A2F')?.id, 'xiaomi_smart_band_8');
  assert.equal(matchBandDeviceByName('Xiaomi Smart Band 9 1A2F')?.id, 'xiaomi_smart_band_9');
});

check('unknown and look-alike names are not claimed', () => {
  assert.equal(matchBandDeviceByName('Xiaomi Smart Band 8 Pro Max 1A2F'), undefined);
  assert.equal(matchBandDeviceByName('Xiaomi Smart Band 8 Ultra'), undefined);
  assert.equal(matchBandDeviceByName('Not a band'), undefined);
  assert.equal(matchBandDeviceByName(null, undefined), undefined);
});

check('scan ranking marks 8 Pro as a strong supported candidate', () => {
  const ranked = rankColmiScanCandidate({ localName: 'Xiaomi Smart Band 8 Pro 1A2F' });
  assert.equal(ranked.isMatch, true);
  assert.equal(ranked.confidence, 'strong');
  assert.equal(ranked.modelId, 'xiaomi_smart_band_8_pro');
  assert.equal(ranked.score, 100);
  assert.equal(rankColmiScanCandidate('R06_AB12').confidence, 'strong');
  assert.equal(rankColmiScanCandidate('ESP32-BLE').isMatch, false);
});

// 2. Service fingerprints ------------------------------------------------------
check('service-only identification never guesses a Pro model', () => {
  const fe95 = resolveBandDeviceDescriptor({ serviceUUIDs: [FE95] });
  assert.equal(fe95?.descriptor.id, 'xiaomi_fei95_generic');
  assert.equal(fe95?.matchedBy, 'service');

  const huami = resolveBandDeviceDescriptor({ serviceUUIDs: [FEE0, HUAMI_WRITE, HUAMI_READ] });
  assert.equal(huami?.descriptor.id, 'mi_band_6');
  assert.equal(huami?.matchedBy, 'service');
});

check('advertising name wins over the transport fingerprint', () => {
  const byName = resolveBandDeviceDescriptor({
    name: 'Xiaomi Smart Band 8 Pro 1A2F',
    serviceUUIDs: [FEE0, HUAMI_WRITE, HUAMI_READ],
  });
  assert.equal(byName?.descriptor.id, 'xiaomi_smart_band_8_pro');
  assert.equal(byName?.matchedBy, 'name');
});

check('persisted profile lookup recovers the model from its display name', () => {
  assert.equal(
    resolveBandDeviceDescriptorForProfile({ displayName: 'Xiaomi Smart Band 8 Pro 1A2F', family: 'xiaomi_fei95' })?.id,
    'xiaomi_smart_band_8_pro',
  );
  assert.equal(
    resolveBandDeviceDescriptorForProfile({ displayName: 'Mi Smart Band 6', family: 'mi_band_6' })?.id,
    'mi_band_6',
  );
});

// 3. Capability probe regressions ---------------------------------------------
check('Mi Band 6 probe keeps verified activity, battery and continuous HR', () => {
  const result = probeBodySignalCapabilities({
    deviceModel: 'mi_band_6',
    deviceName: 'Mi Smart Band 6',
    services: miBand6Services(),
  });
  assert.equal(result.family, 'mi_band_6');
  assert.equal(result.capabilities.heartRate, 'continuous');
  assert.equal(result.capabilities.activity, true);
  assert.equal(result.capabilities.battery, true);
  assert.equal(result.capabilities.sleep, false);
  assert(result.verifiedCapabilityIds.includes('authentication'));
  assert(result.verifiedCapabilityIds.includes('continuous_heart_rate_control'));
  assert(result.verifiedWritePurposes.includes('start_continuous'));
  assert(result.verifiedWritePurposes.includes('mi_band_6_activity_history'));
});

check('8 Pro probe is identified-only even when 180D is exposed', () => {
  const result = probeBodySignalCapabilities({
    deviceModel: 'xiaomi_smart_band_8_pro',
    deviceName: 'Xiaomi Smart Band 8 Pro 1A2F',
    services: fe95Services({ withStandardHeartRate: true }),
  });
  assert.equal(result.family, 'xiaomi_fei95');
  assert.equal(result.capabilities.heartRate, 'continuous');
  assert.equal(result.capabilities.activity, false);
  assert.equal(result.capabilities.battery, false);
  assert.equal(result.capabilities.sleep, false);
  assert.equal(result.capabilities.spo2, false);
  assert.deepEqual(result.verifiedCapabilityIds, []);
  assert.deepEqual(result.verifiedWritePurposes, []);
});

check('8 Pro without 180D exposes no heart rate and no writes', () => {
  const result = probeBodySignalCapabilities({
    deviceModel: 'xiaomi_smart_band_8_pro',
    deviceName: 'Xiaomi Smart Band 8 Pro 1A2F',
    services: fe95Services({ withStandardHeartRate: false }),
  });
  assert.equal(result.family, 'xiaomi_fei95');
  assert.equal(result.capabilities.heartRate, 'none');
  assert.deepEqual(result.verifiedCapabilityIds, []);
  assert.deepEqual(result.verifiedWritePurposes, []);
});

check('standard GATT fallback behaviour is unchanged', () => {
  const result = probeBodySignalCapabilities({
    services: [{ characteristics: [notifiable(HR_MEASUREMENT, { serviceUUID: HR_SERVICE })], uuid: HR_SERVICE }],
  });
  assert.equal(result.family, 'standard_gatt');
  assert.equal(result.capabilities.heartRate, 'continuous');
  assert.equal(result.capabilities.activity, false);
  assert.equal(result.capabilities.battery, false);
});

check('Mi Band 6 probe still refuses unverified sleep/spo2/stress/HRV writes', () => {
  const result = probeBodySignalCapabilities({
    deviceModel: 'mi_band_6',
    deviceName: 'Mi Smart Band 6',
    services: miBand6Services(),
  });
  assert.equal(result.capabilities.spo2, false);
  assert.equal(result.capabilities.stress, false);
  assert.equal(result.capabilities.hrv, false);
  assert(!result.verifiedWritePurposes.some((purpose) => /spo2|stress|hrv/.test(purpose)));
});

check('name-matched Mi Band 6 without Huami auth gets no private-channel writes', () => {
  const result = probeBodySignalCapabilities({
    deviceName: 'Mi Smart Band 6',
    services: [{ characteristics: [notifiable(HR_MEASUREMENT, { serviceUUID: HR_SERVICE })], uuid: HR_SERVICE }],
  });
  assert.equal(result.family, 'mi_band_6');
  assert.equal(result.capabilities.heartRate, 'continuous');
  assert.equal(result.capabilities.activity, false);
  assert.equal(result.capabilities.battery, false);
  assert.deepEqual(result.verifiedWritePurposes, []);
});

// 4. Profile contract ----------------------------------------------------------
check('profile table exposes honest capability gates', () => {
  const mi6 = getBandDeviceDescriptor('mi_band_6');
  assert.equal(mi6?.ui.showActivity, true);
  assert.equal(mi6?.ui.showSleep, true);
  assert.equal(mi6?.supportStatus, 'verified');

  for (const id of ['xiaomi_smart_band_8_pro', 'xiaomi_smart_band_8', 'xiaomi_smart_band_9_pro', 'xiaomi_smart_band_9', 'xiaomi_fei95_generic']) {
    const descriptor = getBandDeviceDescriptor(id);
    assert(descriptor, id);
    assert.equal(descriptor.transport, 'xiaomi_fei95_protobuf', id);
    assert.equal(descriptor.supportStatus, 'identified_only', id);
    assert.equal(descriptor.ui.showActivity, false, id);
    assert.equal(descriptor.ui.showSleep, false, id);
    assert.equal(descriptor.capabilities.battery, 'unsupported', id);
    assert.equal(descriptor.capabilities.sleep, 'unsupported', id);
  }
  assert.equal(new Set(BAND_DEVICE_DESCRIPTORS.map((item) => item.id)).size, BAND_DEVICE_DESCRIPTORS.length);
  assert.equal(BAND_DEVICE_DESCRIPTORS.filter((item) => item.id === 'xiaomi_smart_band_8_pro').length, 1);
});

check('connection layer branches before Huami auth and blocks legacy writes', () => {
  const source = readFileSync(resolve(scriptDir, '../src/bodySignal/colmi/colmiConnection.ts'), 'utf8');
  assert(source.includes("bandModel?.family === 'xiaomi_fei95'"));
  assert(source.includes("bandModel?.transport === 'xiaomi_fei95_protobuf'"));
  assert(source.includes('subscribeColmiStandardHeartRate()'));
  const fe95Branch = source.slice(source.indexOf("bandModel?.family === 'xiaomi_fei95'"));
  assert(fe95Branch.indexOf('authenticateMiBand6AndSubscribeHeartRate') === -1
    || fe95Branch.indexOf('authenticateMiBand6AndSubscribeHeartRate') > fe95Branch.indexOf('return;'));
});

console.log(`PASS band profiles: ${checks} groups, ${BAND_DEVICE_DESCRIPTORS.length} descriptors, simulated services only.`);
