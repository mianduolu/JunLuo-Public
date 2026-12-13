import type { AiProfile } from '../ai/types';
import { buildThinPersonaPrompt } from './shiyingPrompt';

export const SHIYING_REVIEW_CONTRACT_VERSION = 1 as const;
export const SHIYING_REVIEW_HEART = `I 正在读 you 这一周的小纸条和荧迹，想看看这些天 you 过得怎么样，有什么想法和感受，之前提过的事后来又怎么样了。
I 认真读完后，想留下一篇周回顾，再把想对 you 说的心里话写进去。`;
const SHIYING_REVIEW_READING_LEGACY = `I 正在读 you 这一周记录的其中一部分，想记下这里发生的事、you 的想法和感受，还有之前那些事的新进展。等全部读完，I 再一起写周回顾。

I 会把想带进周回顾的内容放进 notes：text 写内容，sources 填对应的材料短编号。`;
export const SHIYING_REVIEW_DESCRIPTION = `I 来给每一部分起个小标题，把正文分成短段落。重要的话可以加粗，小标题旁也可以添一个合适的 emoji，让 you 容易找到想看的内容。
I 会把周回顾放进下面的 JSON，sources 填实际用到的材料短编号。`;
export const SHIYING_REVIEW_EVENTS = 'I 把有前后变化的事写进 events：这件事叫什么，现在怎么样了，这次发生了什么。ref 填已有的短编号，新记的填 null；sources 填用到的材料短编号。';
export const SHIYING_REVIEW_TOPICS = 'I 想记下小纸条里聊到了哪些事，放进 topics。title 写话题名，sources 填相关材料的短编号。';

export const SHIYING_REVIEW_READING = `【拾荧分段笔记】

I 正在读这一周记录的一部分。I 先记下之后写周回顾时想用的事。you 聊了什么，有什么想法和感受？之前提过的事有了什么新进展？等全部读完，I 再一起写周回顾。

想记几条，就写几组「笔记」和「出处」。I 在「出处」里抄下这条笔记用到的材料编号，用逗号隔开。

I 按下面的顺序填写，每项另起一行。先照抄冒号前的文字和冒号，再在后面写答案。

笔记：
出处：`;

export const SHIYING_REVIEW_TEXT_FIELDS = `I 给这篇回顾取个标题，写在「标题」里，在标题末尾加 2～3 个合适的 emoji。
I 把回顾写在「正文」里，把想对 you 说的话写在「心里话」里。要分小节时，小标题单独占一行，以 ## 开头。段落之间空一行。重要的话可以加粗，小标题旁也可以添一个合适的 emoji。
I 在「出处」里抄下正文用到的材料编号，用逗号隔开。

I 按下面的顺序填写，每项另起一行。先照抄冒号前的文字和冒号，再在后面写答案。

标题：
正文：
心里话：
出处：`;
export const SHIYING_REVIEW_TEXT = `【拾荧周回顾】

I 正在读 you 这一周写下的记录和 I 的荧迹，想看看这些天 you 过得怎么样，有什么想法和感受，之前提过的事后来又怎么样了。
I 认真读完后，想留下一篇周回顾，再把想对 you 说的心里话写进去。

${SHIYING_REVIEW_TEXT_FIELDS.replace('I 把回顾', 'I 把周回顾')}`;
const eventsText = `【事件脉络】

I 想记的是一件有来由、以后回看还想知道结果的事。材料里要说得清，you 为什么要做这件事、想解决什么，或在等什么结果。

以前记过的事，这周有了新进展或结果，I 就接着记，填它的「事情编号」。
还没记过的事，如果材料里已经有了一个具体的决定、进展或结果，I 就给它起个名字，写在「事情」里。

I 写写这次发生了什么，这件事现在怎么样了。最后在「出处」里抄下用到的材料编号，用逗号隔开。

事情编号：
事情：
这次的经过：
现在怎么样了：
出处：`;
const topicsText = `【话题】

I 看看 you 这周写下的记录里，有哪些事以后还想和 you 聊起。I 在「话题」里给它起个短名字，再把相关的材料编号写在「出处」里。多个编号用逗号隔开。
几条记录说的是同一个话题，就合在一起记。想记几个话题，就填几组。

话题：
出处：`;

export function buildShiyingReviewPrompt(profile: Pick<AiProfile, 'systemPrompt' | 'corePersona'>, reading = false, legacy = false) {
  if (!legacy) return (reading
    ? [buildThinPersonaPrompt(profile), SHIYING_REVIEW_READING]
    : [buildThinPersonaPrompt(profile), SHIYING_REVIEW_TEXT, eventsText, topicsText]).filter(Boolean).join('\n\n');
  const schema = {
    ...(reading ? { notes: [{ text: '<从这一部分记录里记下的内容>', sources: ['<对应的材料短编号>'] }] }
      : { review: { title: '<这一周的标题>', factSummary: '<周回顾正文>', baiyunNote: '<接在正文后的心里话>', sources: ['<用到的材料短编号>'] } }),
    events: [{ ref: null, title: '<事情的名字>', overview: '<现在怎么样了>', nodes: [
      { ref: null, body: '<这次的经过>', sources: ['<用到的材料短编号>'] },
    ] }],
    topics: [{ title: '<话题的名字>', sources: ['<相关材料的短编号>'] }],
  };
  return [buildThinPersonaPrompt(profile), reading ? SHIYING_REVIEW_READING_LEGACY : SHIYING_REVIEW_HEART,
    reading ? '' : SHIYING_REVIEW_DESCRIPTION, SHIYING_REVIEW_EVENTS, SHIYING_REVIEW_TOPICS,
    JSON.stringify(schema, null, 2), '{"events":[]}', '{"topics":[]}'].filter(Boolean).join('\n\n');
}

export function selectShiyingWeeklyPrompt(profile: Pick<AiProfile, 'systemPrompt' | 'corePersona'>, savedHash: string | null,
  hash: (prompts: { finalPrompt: string; readPrompt: string }) => string) {
  return selectShiyingReviewPrompts((reading, legacy) => buildShiyingReviewPrompt(profile, reading, legacy), savedHash, hash);
}

export function selectShiyingReviewPrompts(buildPrompt: (reading: boolean, legacy: boolean) => string, savedHash: string | null,
  hash: (prompts: { finalPrompt: string; readPrompt: string }) => string) {
  const build = (legacy: boolean) => {
    const prompts = { finalPrompt: buildPrompt(false, legacy), readPrompt: buildPrompt(true, legacy) };
    return { ...prompts, promptHash: hash(prompts), legacy };
  };
  const current = build(false);
  const legacy = build(true);
  const chosen = !savedHash || savedHash === current.promptHash ? current : savedHash === legacy.promptHash ? legacy : null;
  return chosen && { ...chosen, legacyPromptHash: legacy.promptHash };
}

/** The only external role mapping; all material labels retain I / you. */
export function buildShiyingReviewApiMessages(stablePrompt: string, material: string) {
  return [{ role: 'system' as const, content: stablePrompt }, { role: 'user' as const, content: material }];
}
