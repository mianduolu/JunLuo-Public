import { enqueueWalletChatNotice } from '../../../expense/walletNavigation';

/** 小金库操作后把结果轻轻放进聊天抽屉。 */
export function queueWalletPageNotice(text: string) {
  enqueueWalletChatNotice(text);
}
