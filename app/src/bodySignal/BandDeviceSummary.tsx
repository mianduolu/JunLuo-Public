import { StyleSheet, View } from 'react-native';

import { AppText as Text } from '../components/AppText';
import { colors } from '../theme/colors';
import type { BodySignalDeviceProfile } from './device/bodySignalDeviceTypes';
import {
  bandCapabilityLabel,
  getBandDeviceDescriptor,
  matchBandDeviceByName,
  resolveBandDeviceDescriptorForProfile,
  type BandCapabilityAvailability,
  type BandDeviceCapabilities,
  type BandDeviceDescriptor,
  type BandDeviceModelInfo,
} from './deviceProfiles';

type Props = {
  connected: boolean;
  connectedModel?: BandDeviceModelInfo;
  connectedName?: string;
  profile?: BodySignalDeviceProfile;
};

function descriptorFor(props: Props): BandDeviceDescriptor | undefined {
  if (props.connectedModel) return getBandDeviceDescriptor(props.connectedModel.id);
  if (props.profile) return resolveBandDeviceDescriptorForProfile(props.profile);
  return matchBandDeviceByName(props.connectedName, props.connectedName);
}

function capabilityRows(capabilities: BandDeviceCapabilities): Array<[string, BandCapabilityAvailability]> {
  return [
    ['心率', capabilities.heartRate],
    ['活动', capabilities.activity],
    ['睡眠', capabilities.sleep],
    ['电量', capabilities.battery],
  ];
}

function capabilityTone(value: BandCapabilityAvailability): object {
  return value === 'verified' || value === 'read_only_unverified' ? styles.valueOn : styles.valueOff;
}

function supportStatusText(descriptor: BandDeviceDescriptor, connected: boolean): string {
  if (descriptor.supportStatus === 'verified') return connected ? '已连接 · 真机验证支持' : '上次连接 · 真机验证支持';
  if (descriptor.supportStatus === 'identified_only') return connected ? '已连接 · 仅识别，协议暂未支持' : '上次连接 · 仅识别，协议暂未支持';
  return connected ? '已连接' : '上次连接';
}

export function BandDeviceSummary(props: Props) {
  const descriptor = descriptorFor(props);
  const displayName = props.connectedName ?? props.profile?.displayName;
  if (!descriptor) return null;

  const modelName = descriptor.modelName;
  const note = descriptor.supportNote;

  return (
    <View style={styles.card} testID="band-device-summary">
      <View style={styles.headerRow}>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>当前设备</Text>
          <Text style={styles.title}>{modelName}</Text>
          {displayName && displayName !== modelName ? <Text style={styles.note}>{displayName}</Text> : null}
        </View>
        <Text style={styles.status}>{supportStatusText(descriptor, props.connected)}</Text>
      </View>
      <Text style={styles.note}>{note}</Text>
      <View style={styles.capabilities}>
        {capabilityRows(descriptor.capabilities).map(([label, value]) => (
          <View key={label} style={styles.capability}>
            <Text style={styles.capabilityLabel}>{label}</Text>
            <Text style={[styles.capabilityValue, capabilityTone(value)]}>{bandCapabilityLabel(value)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.nightCard,
    borderColor: colors.nightBorder,
    borderWidth: 1,
    borderRadius: 18,
    gap: 10,
    padding: 16,
  },
  headerRow: { alignItems: 'flex-start', flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' },
  headerCopy: { flex: 1, gap: 4, minWidth: 150 },
  eyebrow: { color: colors.nightTextMuted, fontSize: 12, letterSpacing: 1 },
  title: { color: colors.surfaceStrong, fontSize: 18, fontWeight: '700', lineHeight: 25 },
  status: { color: colors.nightTextMuted, fontSize: 13, lineHeight: 21, flexShrink: 1 },
  note: { color: colors.nightTextMuted, fontSize: 13, lineHeight: 21, flexShrink: 1 },
  capabilities: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  capability: { backgroundColor: colors.nightCard, borderRadius: 8, gap: 2, minWidth: 108, paddingHorizontal: 10, paddingVertical: 8 },
  capabilityLabel: { color: colors.nightTextMuted, fontSize: 12, lineHeight: 18 },
  capabilityValue: { fontSize: 13, lineHeight: 20 },
  valueOn: { color: colors.success },
  valueOff: { color: colors.nightTextMuted },
});
