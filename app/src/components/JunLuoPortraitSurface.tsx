import {
  Image,
  Platform,
  StyleSheet,
  View,
  requireNativeComponent,
  type ImageSourcePropType,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

type Props = {
  active?: boolean;
  source: ImageSourcePropType;
  style?: StyleProp<ViewStyle>;
};

type NativeProps = {
  active?: boolean;
  sourceName?: string;
  style?: StyleProp<ViewStyle>;
};

const NativePortraitSurface = Platform.OS === 'android'
  ? requireNativeComponent<NativeProps>('JunLuoPortraitSurface')
  : undefined;

export function JunLuoPortraitSurface({ active = true, source, style }: Props) {
  // A hidden Home stays mounted; its on-top Surface must not stay with it.
  if (!active) return null;
  const sourceName = Image.resolveAssetSource(source)?.uri;

  if (!NativePortraitSurface || !sourceName) {
    return (
      <View pointerEvents="none" style={style}>
        <Image source={source} resizeMode="contain" style={StyleSheet.absoluteFill} />
      </View>
    );
  }

  // Convert Expo's dev asset URL to the path the Android decoder recognizes
  // so it can open the matching PNG directly from the installed APK.
  const nativeSourceName = __DEV__
    ? sourceName.replace(
      /^(https?:\/\/[^/?#]+)\/assets\/\?unstable_path=\.%2Fassets%2Fimages%2F(baiyun-status|black-cloud-status)\/([a-z]+\.png)(?=\?|$)/,
      '$1/assets/assets/images/$2/$3',
    )
    : sourceName;

  return (
    <View pointerEvents="none" style={style}>
      <NativePortraitSurface active={active} sourceName={nativeSourceName} style={StyleSheet.absoluteFill} />
    </View>
  );
}
