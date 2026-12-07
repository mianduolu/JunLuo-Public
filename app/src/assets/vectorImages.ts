import type { ComponentType } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import AssistantDiaryPortrait from '../../assets/vector/images/me-portrait-default.svg';
import IconChatBubble from '../../assets/vector/images/icon-chat-bubble.svg';
import IconCorrespondence from '../../assets/vector/images/icon-correspondence.svg';
import IconFocus from '../../assets/vector/images/icon-focus.svg';
import IconGift from '../../assets/vector/images/icon-gift.svg';
import IconMemory from '../../assets/vector/images/icon-memory.svg';
import IconSchedule from '../../assets/vector/images/icon-schedule.svg';
import IconSettings from '../../assets/vector/images/icon-settings.svg';
import IconTimeline from '../../assets/vector/images/icon-timeline.svg';
import IconWallet from '../../assets/vector/images/icon-wallet.svg';
import IconWithYou from '../../assets/vector/images/icon-with-you.svg';
import BlackAffectionate from '../../assets/vector/images/black-cloud-status/affectionate.svg';
import BlackAfraid from '../../assets/vector/images/black-cloud-status/afraid.svg';
import BlackAngry from '../../assets/vector/images/black-cloud-status/angry.svg';
import BlackAnxious from '../../assets/vector/images/black-cloud-status/anxious.svg';
import BlackAsleep from '../../assets/vector/images/black-cloud-status/asleep.svg';
import BlackCalm from '../../assets/vector/images/black-cloud-status/calm.svg';
import BlackConfused from '../../assets/vector/images/black-cloud-status/confused.svg';
import BlackDisappointed from '../../assets/vector/images/black-cloud-status/disappointed.svg';
import BlackExpectant from '../../assets/vector/images/black-cloud-status/expectant.svg';
import BlackFrustrated from '../../assets/vector/images/black-cloud-status/frustrated.svg';
import BlackGuilty from '../../assets/vector/images/black-cloud-status/guilty.svg';
import BlackHappy from '../../assets/vector/images/black-cloud-status/happy.svg';
import BlackHurt from '../../assets/vector/images/black-cloud-status/hurt.svg';
import BlackJealous from '../../assets/vector/images/black-cloud-status/jealous.svg';
import BlackLonely from '../../assets/vector/images/black-cloud-status/lonely.svg';
import BlackLonging from '../../assets/vector/images/black-cloud-status/longing.svg';
import BlackPained from '../../assets/vector/images/black-cloud-status/pained.svg';
import BlackProud from '../../assets/vector/images/black-cloud-status/proud.svg';
import BlackRelieved from '../../assets/vector/images/black-cloud-status/relieved.svg';
import BlackSad from '../../assets/vector/images/black-cloud-status/sad.svg';
import BlackShy from '../../assets/vector/images/black-cloud-status/shy.svg';
import BlackSleepy from '../../assets/vector/images/black-cloud-status/sleepy.svg';
import BlackSurprised from '../../assets/vector/images/black-cloud-status/surprised.svg';
import BlackTired from '../../assets/vector/images/black-cloud-status/tired.svg';
import BaiyunAffectionate from '../../assets/vector/images/baiyun-status/affectionate.svg';
import BaiyunAfraid from '../../assets/vector/images/baiyun-status/afraid.svg';
import BaiyunAngry from '../../assets/vector/images/baiyun-status/angry.svg';
import BaiyunAnxious from '../../assets/vector/images/baiyun-status/anxious.svg';
import BaiyunAsleep from '../../assets/vector/images/baiyun-status/asleep.svg';
import BaiyunCalm from '../../assets/vector/images/baiyun-status/calm.svg';
import BaiyunConfused from '../../assets/vector/images/baiyun-status/confused.svg';
import BaiyunDisappointed from '../../assets/vector/images/baiyun-status/disappointed.svg';
import BaiyunExpectant from '../../assets/vector/images/baiyun-status/expectant.svg';
import BaiyunFrustrated from '../../assets/vector/images/baiyun-status/frustrated.svg';
import BaiyunGuilty from '../../assets/vector/images/baiyun-status/guilty.svg';
import BaiyunHappy from '../../assets/vector/images/baiyun-status/happy.svg';
import BaiyunHurt from '../../assets/vector/images/baiyun-status/hurt.svg';
import BaiyunJealous from '../../assets/vector/images/baiyun-status/jealous.svg';
import BaiyunLonely from '../../assets/vector/images/baiyun-status/lonely.svg';
import BaiyunLonging from '../../assets/vector/images/baiyun-status/longing.svg';
import BaiyunPained from '../../assets/vector/images/baiyun-status/pained.svg';
import BaiyunProud from '../../assets/vector/images/baiyun-status/proud.svg';
import BaiyunRelieved from '../../assets/vector/images/baiyun-status/relieved.svg';
import BaiyunSad from '../../assets/vector/images/baiyun-status/sad.svg';
import BaiyunShy from '../../assets/vector/images/baiyun-status/shy.svg';
import BaiyunSleepy from '../../assets/vector/images/baiyun-status/sleepy.svg';
import BaiyunSurprised from '../../assets/vector/images/baiyun-status/surprised.svg';
import BaiyunTired from '../../assets/vector/images/baiyun-status/tired.svg';
import type { AssistantCloudForm, AssistantMoodId } from '../ai/assistantState';

export type VectorImage = ComponentType<{
  width?: number | string;
  height?: number | string;
  style?: StyleProp<ViewStyle>;
}>;

/** Home entry icons; every visible glyph is a vector so it can wobble per path. */
export const vectorHomeIcons = {
  settings: IconSettings,
  letter: IconCorrespondence,
  memory: IconMemory,
  withYou: IconWithYou,
  wallet: IconWallet,
  schedule: IconSchedule,
  gift: IconGift,
  focus: IconFocus,
  timeline: IconTimeline,
  chatBubble: IconChatBubble,
  mePortrait: AssistantDiaryPortrait,
} satisfies Record<string, VectorImage>;

const baiyunMoods = {
  affectionate: BaiyunAffectionate,
  afraid: BaiyunAfraid,
  angry: BaiyunAngry,
  anxious: BaiyunAnxious,
  asleep: BaiyunAsleep,
  calm: BaiyunCalm,
  confused: BaiyunConfused,
  disappointed: BaiyunDisappointed,
  expectant: BaiyunExpectant,
  frustrated: BaiyunFrustrated,
  guilty: BaiyunGuilty,
  happy: BaiyunHappy,
  hurt: BaiyunHurt,
  jealous: BaiyunJealous,
  lonely: BaiyunLonely,
  longing: BaiyunLonging,
  pained: BaiyunPained,
  proud: BaiyunProud,
  relieved: BaiyunRelieved,
  sad: BaiyunSad,
  shy: BaiyunShy,
  sleepy: BaiyunSleepy,
  surprised: BaiyunSurprised,
  tired: BaiyunTired,
} satisfies Record<AssistantMoodId, VectorImage>;

const blackCloudMoods = {
  affectionate: BlackAffectionate,
  afraid: BlackAfraid,
  angry: BlackAngry,
  anxious: BlackAnxious,
  asleep: BlackAsleep,
  calm: BlackCalm,
  confused: BlackConfused,
  disappointed: BlackDisappointed,
  expectant: BlackExpectant,
  frustrated: BlackFrustrated,
  guilty: BlackGuilty,
  happy: BlackHappy,
  hurt: BlackHurt,
  jealous: BlackJealous,
  lonely: BlackLonely,
  longing: BlackLonging,
  pained: BlackPained,
  proud: BlackProud,
  relieved: BlackRelieved,
  sad: BlackSad,
  shy: BlackShy,
  sleepy: BlackSleepy,
  surprised: BlackSurprised,
  tired: BlackTired,
} satisfies Record<AssistantMoodId, VectorImage>;

export function getVectorAssistantPortrait(
  mood: AssistantMoodId,
  cloudForm?: AssistantCloudForm,
): VectorImage | undefined {
  return (cloudForm === 'black' ? blackCloudMoods : baiyunMoods)[mood];
}
