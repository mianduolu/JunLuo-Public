// Vector artwork is imported through react-native-svg-transformer, so every
// .svg file resolves to a React component that accepts the usual Svg props.
declare module '*.svg' {
  import type { FC } from 'react';
  import type { SvgProps } from 'react-native-svg';

  const content: FC<SvgProps>;
  export default content;
}
