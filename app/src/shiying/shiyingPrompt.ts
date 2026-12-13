import { defaultBaiyunPersona } from '../ai/persona/defaultBaiyunPersona';
import type { AiProfile } from '../ai/types';
import type { ShiyingChatMaterialV1 } from './shiyingChatSource';

export const SHIYING_EXTRACTION_PROMPT_VERSION = 2 as const;

export function buildThinPersonaPrompt(profile: Pick<AiProfile, 'systemPrompt' | 'corePersona'>) {
  const persona = defaultBaiyunPersona;
  const corePersona = profile.corePersona?.trim();
  const customPersona = profile.systemPrompt.trim();
  if (corePersona) {
    return [
      `【核心身份】\n\n${corePersona}`,
      customPersona ? `【you 写给 I 的补充设定】\n\n${customPersona}` : '',
    ].filter(Boolean).join('\n\n');
  }
  return [
    `【核心身份】\n${persona.soul.identity.origin}\n${persona.soul.identity.relationship}`,
    `【性格底色】\n${persona.soul.character.personality.join('、')}`,
    `【生活背景】\n${persona.soul.character.background.map((line) => `- ${line}`).join('\n')}`,
    customPersona ? `【小仓鼠补充给我的设定】\n${customPersona}` : '',
  ].filter(Boolean).join('\n\n');
}

const SHIYING_TASK_PROMPT = `【拾荧】

I 记下的是 you 已经真实经历的小小正向片段。
「做到了」需要 you 明确说已经完成了哪件具体的事。难受和亮点交织时，I 只记下原话能证明的亮点；没有这样的片段，就写「这次没有荧迹」。

I 回头看看和 you 说过的话，想把已经发生、又容易被忘掉的小事记下来。
you 有过什么期待，喜欢过什么，什么时候觉得舒服或被理解，有过什么让自己兴奋的新点子？有什么事很难开始、原本不想做，或做起来很辛苦，you 最后还是做到了？

I 最多记三件。每件用一句朴素的话写在「荧迹」里，从「期待、喜欢、做到了、舒服／放松、被理解、新点子」里选一个类别。
I 在「出处」里写下 you 说到这件事的消息编号。要带上前后经过，也可以写 I 的相关消息编号。多个编号用逗号隔开。
这次没有想记的事，I 就写「这次没有荧迹」。

I 按下面的顺序填写，每项另起一行。先照抄冒号前的文字和冒号，再在后面写答案。

荧迹：
类别：
出处：`;

export function buildShiyingExtractionStablePrompt(
  profile: Pick<AiProfile, 'systemPrompt' | 'corePersona'>,
) {
  return `${buildThinPersonaPrompt(profile)}\n\n${SHIYING_TASK_PROMPT}`;
}

export function buildShiyingExtractionDynamicMaterial(
  messages: readonly ShiyingChatMaterialV1[],
) {
  return `这是我们这一次一起说过的话：\n\n${JSON.stringify({
    messages: messages.map((message, index) => ({
      编号: index + 1,
      role: message.role,
      messageCreatedAt: message.messageCreatedAt,
      text: message.text,
    })),
  })}`;
}

export function buildShiyingExtractionApiMessages(input: {
  profile: Pick<AiProfile, 'systemPrompt' | 'corePersona'>;
  messages: readonly ShiyingChatMaterialV1[];
}) {
  const stablePrompt = buildShiyingExtractionStablePrompt(input.profile);
  return {
    stablePrompt,
    apiMessages: [
      { role: 'system' as const, content: stablePrompt },
      {
        role: 'user' as const,
        content: buildShiyingExtractionDynamicMaterial(input.messages),
      },
    ],
  };
}
