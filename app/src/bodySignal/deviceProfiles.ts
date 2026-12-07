import {
  BLUETOOTH_HEART_RATE_SERVICE_UUID,
  HUAMI_2021_CHUNKED_READ_CHARACTERISTIC_UUID,
  HUAMI_2021_CHUNKED_WRITE_CHARACTERISTIC_UUID,
  normalizeColmiUuid,
} from './colmi/colmiBleConstants';
import { MI_BAND_6_ACTIVITY_SERVICE } from './colmi/miBand6ActivityProtocol';
import type { BodySignalDeviceFamily } from './device/bodySignalDeviceTypes';

/**
 * Static device profiles for the body-signal wearable connector.
 *
 * A profile describes what the app knows about a model before it connects:
 * advertising-name patterns, the transport fingerprint that identifies it after
 * service discovery, and which capabilities the current code can actually
 * expose. It deliberately does not contain unverified protocol packets.
 */

export const XIAOMI_FE95_SERVICE_UUID = '0000fe95-0000-1000-8000-00805f9b34fb';
export const XIAOMI_FE95_COMMAND_READ_UUID = '00000051-0000-1000-8000-00805f9b34fb';
export const XIAOMI_FE95_COMMAND_WRITE_UUID = '00000052-0000-1000-8000-00805f9b34fb';
export const XIAOMI_FE95_ACTIVITY_DATA_UUID = '00000053-0000-1000-8000-00805f9b34fb';
export const XIAOMI_FE95_DATA_UPLOAD_UUID = '00000055-0000-1000-8000-00805f9b34fb';

export type BandDeviceModelId =
  | 'mi_band_6'
  | 'xiaomi_smart_band_8'
  | 'xiaomi_smart_band_8_pro'
  | 'xiaomi_smart_band_9'
  | 'xiaomi_smart_band_9_pro'
  | 'xiaomi_fei95_generic';

export type BandDeviceTransport =
  | 'huami_2021_gatt'
  | 'xiaomi_fei95_protobuf'
  | 'smarthealth_r99'
  | 'standard_gatt'
  | 'unknown';

export type BandDeviceSupportStatus = 'verified' | 'identified_only' | 'unknown';

export type BandCapabilityAvailability =
  | 'verified'
  | 'read_only_unverified'
  | 'identified_only'
  | 'unsupported'
  | 'unknown';

export type BandDeviceCapabilities = {
  activity: BandCapabilityAvailability;
  battery: BandCapabilityAvailability;
  heartRate: BandCapabilityAvailability;
  hrv: BandCapabilityAvailability;
  sleep: BandCapabilityAvailability;
  spo2: BandCapabilityAvailability;
  stress: BandCapabilityAvailability;
  workout: BandCapabilityAvailability;
};

export type BandDeviceDescriptor = {
  capabilities: BandDeviceCapabilities;
  /** Advertising names observed for this model. */
  namePatterns: readonly RegExp[];
  family: BodySignalDeviceFamily;
  id: BandDeviceModelId;
  /** A stable, user-facing model name independent of the advertising suffix. */
  modelName: string;
  /** True when the service fingerprint alone is enough to pick this profile. */
  serviceFingerprint?: readonly string[];
  supportNote: string;
  supportStatus: BandDeviceSupportStatus;
  transport: BandDeviceTransport;
  /** UI sections that may be rendered for this model without over-claiming. */
  ui: {
    showActivity: boolean;
    showSleep: boolean;
  };
};

/** Plain-data subset safe to place in connection state and reports. */
export type BandDeviceModelInfo = {
  capabilities: BandDeviceCapabilities;
  family: BodySignalDeviceFamily;
  id: BandDeviceModelId;
  modelName: string;
  supportNote: string;
  supportStatus: BandDeviceSupportStatus;
  transport: BandDeviceTransport;
};

const UNSUPPORTED_CAPABILITIES: BandDeviceCapabilities = {
  activity: 'unsupported',
  battery: 'unsupported',
  heartRate: 'unsupported',
  hrv: 'unsupported',
  sleep: 'unsupported',
  spo2: 'unsupported',
  stress: 'unsupported',
  workout: 'unsupported',
};

const MI_BAND_6: BandDeviceDescriptor = {
  capabilities: {
    activity: 'verified',
    battery: 'verified',
    heartRate: 'verified',
    hrv: 'unsupported',
    sleep: 'read_only_unverified',
    spo2: 'unsupported',
    stress: 'unsupported',
    workout: 'unsupported',
  },
  family: 'mi_band_6',
  id: 'mi_band_6',
  namePatterns: [
    /^Mi Smart Band 6$/i,
    /^Xiaomi Smart Band 6$/i,
    /^Mi Band 6$/i,
  ],
  modelName: '小米手环 6',
  supportNote: '心率、电量和活动历史已用真机验证；睡眠按只读时长保存，血氧、压力与 HRV 未开放。',
  supportStatus: 'verified',
  transport: 'huami_2021_gatt',
  ui: { showActivity: true, showSleep: true },
};

/**
 * Xiaomi Smart Band 8/9 generation. These devices speak the Xiaomi FE95
 * protobuf transport (encrypted handshake, AES-CCM) instead of the Huami 2021
 * chunked transport used by Mi Band 6.
 *
 * The app can recognise them and, when the firmware exposes the standard
 * 180D/2A37 service, subscribe to heart-rate notifications. Activity, sleep,
 * battery and the Xiaomi encrypted session itself are not implemented.
 */
function xiaomiFei95Descriptor(input: {
  id: BandDeviceModelId;
  modelName: string;
  namePattern: RegExp;
}): BandDeviceDescriptor {
  return {
    capabilities: {
      ...UNSUPPORTED_CAPABILITIES,
      heartRate: 'read_only_unverified',
    },
    family: 'xiaomi_fei95',
    id: input.id,
    namePatterns: [input.namePattern],
    modelName: input.modelName,
    supportNote: '已按广播名识别；当前版本不实现小米 FE95 加密协议。若固件开放标准 180D 心率通知，可只读接收心率；活动、睡眠、电量与血氧暂未支持。',
    supportStatus: 'identified_only',
    transport: 'xiaomi_fei95_protobuf',
    ui: { showActivity: false, showSleep: false },
  };
}

const XIAOMI_SMART_BAND_8_PRO = xiaomiFei95Descriptor({
  id: 'xiaomi_smart_band_8_pro',
  modelName: '小米手环 8 Pro',
  namePattern: /^Xiaomi Smart Band 8 Pro(?: [A-Z0-9]{4})?$/i,
});

const XIAOMI_SMART_BAND_8 = xiaomiFei95Descriptor({
  id: 'xiaomi_smart_band_8',
  modelName: '小米手环 8',
  namePattern: /^Xiaomi Smart Band 8(?: [A-Z0-9]{4})?$/i,
});

const XIAOMI_SMART_BAND_9_PRO = xiaomiFei95Descriptor({
  id: 'xiaomi_smart_band_9_pro',
  modelName: '小米手环 9 Pro',
  namePattern: /^Xiaomi Smart Band 9 Pro(?: [A-Z0-9]{4})?$/i,
});

const XIAOMI_SMART_BAND_9 = xiaomiFei95Descriptor({
  id: 'xiaomi_smart_band_9',
  modelName: '小米手环 9',
  namePattern: /^Xiaomi Smart Band 9(?: [A-Z0-9]{4})?$/i,
});

const XIAOMI_FEI95_GENERIC: BandDeviceDescriptor = {
  capabilities: { ...UNSUPPORTED_CAPABILITIES, heartRate: 'read_only_unverified' },
  family: 'xiaomi_fei95',
  id: 'xiaomi_fei95_generic',
  namePatterns: [],
  modelName: '小米穿戴设备（FE95）',
  serviceFingerprint: [XIAOMI_FE95_SERVICE_UUID],
  supportNote: '发现了小米 FE95 服务，但没有匹配到已知型号名称。只按标准心率通道只读处理，其余能力未支持。',
  supportStatus: 'identified_only',
  transport: 'xiaomi_fei95_protobuf',
  ui: { showActivity: false, showSleep: false },
};

/** Ordered most-specific first so "8 Pro" is not swallowed by "8". */
export const BAND_DEVICE_DESCRIPTORS: readonly BandDeviceDescriptor[] = [
  MI_BAND_6,
  XIAOMI_SMART_BAND_8_PRO,
  XIAOMI_SMART_BAND_9_PRO,
  XIAOMI_SMART_BAND_8,
  XIAOMI_SMART_BAND_9,
  XIAOMI_FEI95_GENERIC,
];

const DESCRIPTORS_BY_ID = new Map(BAND_DEVICE_DESCRIPTORS.map((descriptor) => [descriptor.id, descriptor]));

export function getBandDeviceDescriptor(id?: BandDeviceModelId): BandDeviceDescriptor | undefined {
  return id ? DESCRIPTORS_BY_ID.get(id) : undefined;
}

export function toBandDeviceModelInfo(descriptor: BandDeviceDescriptor): BandDeviceModelInfo {
  return {
    capabilities: { ...descriptor.capabilities },
    family: descriptor.family,
    id: descriptor.id,
    modelName: descriptor.modelName,
    supportNote: descriptor.supportNote,
    supportStatus: descriptor.supportStatus,
    transport: descriptor.transport,
  };
}

function normalizedNames(value?: string | null): string {
  return (value ?? '').trim().replace(/\s+/g, ' ');
}

export function matchBandDeviceByName(
  name?: string | null,
  localName?: string | null,
): BandDeviceDescriptor | undefined {
  const names = [normalizedNames(name), normalizedNames(localName)].filter(Boolean);
  if (!names.length) return undefined;
  for (const descriptor of BAND_DEVICE_DESCRIPTORS) {
    if (!descriptor.namePatterns.length) continue;
    if (descriptor.namePatterns.some((pattern) => names.some((value) => pattern.test(value)))) {
      return descriptor;
    }
  }
  return undefined;
}

export function hasXiaomiFei95Service(serviceUUIDs: readonly string[]): boolean {
  const target = normalizeColmiUuid(XIAOMI_FE95_SERVICE_UUID);
  return serviceUUIDs.some((uuid) => normalizeColmiUuid(uuid) === target);
}

export function hasHuami2021TransportFingerprint(serviceUUIDs: readonly string[]): boolean {
  const normalized = serviceUUIDs.map(normalizeColmiUuid);
  return normalized.includes(normalizeColmiUuid(HUAMI_2021_CHUNKED_WRITE_CHARACTERISTIC_UUID))
    && normalized.includes(normalizeColmiUuid(HUAMI_2021_CHUNKED_READ_CHARACTERISTIC_UUID))
    && normalized.includes(normalizeColmiUuid(MI_BAND_6_ACTIVITY_SERVICE));
}

export type BandDeviceResolution =
  | { descriptor: BandDeviceDescriptor; matchedBy: 'name' | 'service' }
  | undefined;

/**
 * Resolve a model from the strongest available evidence: advertising name
 * first, then the transport fingerprint. A bare FE95 service is only treated as
 * the generic Xiaomi profile, never as a specific Pro model.
 */
export function resolveBandDeviceDescriptor(input: {
  localName?: string | null;
  name?: string | null;
  serviceUUIDs?: readonly string[];
}): BandDeviceResolution {
  const byName = matchBandDeviceByName(input.name, input.localName);
  if (byName) return { descriptor: byName, matchedBy: 'name' };

  const serviceUUIDs = input.serviceUUIDs ?? [];
  if (!serviceUUIDs.length) return undefined;

  if (hasHuami2021TransportFingerprint(serviceUUIDs)) {
    return { descriptor: MI_BAND_6, matchedBy: 'service' };
  }
  if (hasXiaomiFei95Service(serviceUUIDs)) {
    return { descriptor: XIAOMI_FEI95_GENERIC, matchedBy: 'service' };
  }
  return undefined;
}

export function resolveBandDeviceDescriptorForProfile(profile: {
  displayName: string;
  family: BodySignalDeviceFamily;
}): BandDeviceDescriptor | undefined {
  if (profile.family === 'mi_band_6') return MI_BAND_6;
  if (profile.family === 'xiaomi_fei95') return matchBandDeviceByName(profile.displayName)
    ?? XIAOMI_FEI95_GENERIC;
  return undefined;
}

export function bandCapabilityLabel(value: BandCapabilityAvailability): string {
  switch (value) {
    case 'verified': return '可用（真机验证）';
    case 'read_only_unverified': return '只读（未真机验证）';
    case 'identified_only': return '仅识别';
    case 'unsupported': return '未支持';
    default: return '未知';
  }
}

export const BAND_PROFILE_STANDARD_HEART_RATE_SERVICE = BLUETOOTH_HEART_RATE_SERVICE_UUID;
