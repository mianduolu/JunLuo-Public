import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Keyboard } from 'react-native';

import type { AiConnection } from '../ai/types';
import {
  type FallbackDiagnostics,
  type GenerationDiagnostics,
  type SubjectiveMessage,
} from '../ai/subjectiveMessages';
import { inferAnchorKindFromDomain } from '../memory/memoryAnchorContext';
import type { MemoryCandidateReview } from '../memory/memoryCandidateReview';
import {
  MEMORY_ORGANIZER_CONFIG_MESSAGE,
  MEMORY_ORGANIZER_CONFIG_TITLE,
} from '../memory/memoryOrganizerConfigNotice';
import { getMemoryOrganizationFailureNotice } from '../memory/memoryOrganizationFailure';
import { deriveMemoryTitle } from '../memory/memoryStore';
import type { useChatMemoryController } from '../memory/useChatMemoryController';
import { memoryDraftToToolInput } from '../tools';
import { findHeartReplyRound } from './heartCorpus';
import { loadActiveHeartRoundIds, toggleHeartReplyRound } from './heartCorpusStore';
import {
  formatFallbackDiagnostics,
  formatGenerationDiagnostics,
} from './chatReplyText';
import type { useChatSessionsController } from './useChatSessionsController';
import type { useChatToolBridge } from './useChatToolBridge';
import { loadChatSessionMessages } from './chatStorage';
import { canCommitBackupRestoreDataEpoch, captureBackupRestoreDataEpoch } from '../backup/backupRestoreCoordinator';

type ChatMemoryController = ReturnType<typeof useChatMemoryController>;
type ChatSessionsController = ReturnType<typeof useChatSessionsController>;
type ChatToolBridge = ReturnType<typeof useChatToolBridge>;

type UseChatMessageInteractionControllerOptions = {
  memory: {
    controller: ChatMemoryController;
    organizerConnection: AiConnection | null | undefined;
    organizerKey: string;
    organizedThroughId: string | null;
  };
  messages: {
    activeSessionId: string | null;
    commitMessages: ChatSessionsController['commitMessages'];
    messages: SubjectiveMessage[];
    messagesRef: ChatSessionsController['messagesRef'];
    presentedMessages?: SubjectiveMessage[];
    saveMessageContent?: (message: SubjectiveMessage, content: string) => Promise<boolean>;
    deleteMessage: ChatSessionsController['deleteActiveMessage'];
    beginDeletion: (sessionId: string) => () => void;
  };
  page: {
    active: boolean;
    deleteSelectionAvailable?: boolean;
    onError: (message: string | null) => void;
    onOpenAiSettings: () => void;
    onRollbackToMessage: (message: SubjectiveMessage) => void;
    replyBusy: boolean;
  };
  tools: {
    executeChatTool: ChatToolBridge['executeChatTool'];
    showToolResultNotice: ChatToolBridge['showToolResultNotice'];
  };
};

export function useChatMessageInteractionController({
  memory,
  messages,
  page,
  tools,
}: UseChatMessageInteractionControllerOptions) {
  const {
    clearSessionMemoryState,
    currentStateCandidates,
    currentStateResolveCandidates,
    memoryCandidates,
    organizing,
    setMemoryCandidates,
    setMemoryNotice,
  } = memory.controller;
  const [editingMessage, setEditingMessage] = useState<SubjectiveMessage | null>(null);
  const [editingMessageText, setEditingMessageText] = useState('');
  const [editingMessageSaving, setEditingMessageSaving] = useState(false);
  const [editingMessageError, setEditingMessageError] = useState('');
  const pendingMessageEditsRef = useRef(new Set<string>());
  const editDraftRef = useRef<{
    message: SubjectiveMessage;
    text: string;
    sessionId: string | null;
    epoch: ReturnType<typeof captureBackupRestoreDataEpoch>;
    key: string;
  } | null>(null);
  const [replyingToMessage, setReplyingToMessage] = useState<SubjectiveMessage | null>(null);
  const [pendingOrganizationMessages, setPendingOrganizationMessages] = useState<SubjectiveMessage[] | null>(null);
  const [pendingOrganizationMode, setPendingOrganizationMode] = useState<'new' | 'selected'>('new');
  const [memorySelectionOpen, setMemorySelectionOpen] = useState(false);
  const [selectedMemoryMessageIds, setSelectedMemoryMessageIds] = useState<string[]>([]);
  const [deleteSelection, setDeleteSelection] = useState<{ ids: string[]; sessionId: string; epoch: number | null } | null>(null);
  const [likedStyleReferenceIds, setLikedStyleReferenceIds] = useState<string[]>([]);
  const memoryNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const interactionOptionsRef = useRef({ messages, page, deleteSelection });
  interactionOptionsRef.current = { messages, page, deleteSelection };
  const deletionPendingRef = useRef(new Set<string>());
  const interactionMountedRef = useRef(false);
  useEffect(() => {
    interactionMountedRef.current = true;
    return () => {
      interactionMountedRef.current = false;
      editDraftRef.current = null;
    };
  }, []);

  const closeEditingMessage = () => {
    editDraftRef.current = null;
    setEditingMessage(null);
    setEditingMessageText('');
    setEditingMessageSaving(false);
    setEditingMessageError('');
  };
  useEffect(() => {
    closeEditingMessage();
    setDeleteSelection(null);
  }, [messages.activeSessionId, page.active]);

  const deleteSelectionOpen = deleteSelection !== null;
  useEffect(() => {
    if (page.deleteSelectionAvailable === false) { setDeleteSelection(null); return; }
    if (!page.active || !deleteSelectionOpen) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!deletionPendingRef.current.size) setDeleteSelection(null);
      return true;
    });
    return () => subscription.remove();
  }, [page.active, page.deleteSelectionAvailable, deleteSelectionOpen]);

  const showShortMemoryNotice = (notice: string) => {
    setMemoryNotice(notice);
    if (memoryNoticeTimerRef.current) clearTimeout(memoryNoticeTimerRef.current);
    memoryNoticeTimerRef.current = setTimeout(() => setMemoryNotice(null), 2600);
  };

  const resetSelectionState = () => {
    setMemorySelectionOpen(false);
    setSelectedMemoryMessageIds([]);
  };

  const resetConversationInteraction = () => {
    setReplyingToMessage(null);
    resetSelectionState();
    setDeleteSelection(null);
  };

  useEffect(() => () => {
    if (memoryNoticeTimerRef.current) clearTimeout(memoryNoticeTimerRef.current);
  }, []);

  useEffect(() => {
    if (!page.active) return undefined;
    let active = true;
    void loadActiveHeartRoundIds().then((ids) => {
      if (!active) return;
      setLikedStyleReferenceIds(ids);
    });
    return () => {
      active = false;
    };
  }, [page.active]);

  useEffect(() => {
    clearSessionMemoryState();
    resetSelectionState();
  }, [messages.activeSessionId]);

  const showMemoryOrganizerConfigAlert = () => {
    Alert.alert(MEMORY_ORGANIZER_CONFIG_TITLE, MEMORY_ORGANIZER_CONFIG_MESSAGE, [
      { text: '稍后再说', style: 'cancel' },
      { text: '去配置 AI', onPress: page.onOpenAiSettings },
    ]);
  };

  const handleOrganizeMemories = () => {
    if (organizing || page.replyBusy) return;
    if (!memory.organizerConnection || !memory.organizerKey.trim()) {
      showMemoryOrganizerConfigAlert();
      return;
    }

    const organizedThroughId = memory.organizedThroughId;
    const organizedIndex = organizedThroughId
      ? messages.messages.findIndex((message) => message.id === organizedThroughId)
      : -1;
    const newMessages = messages.messages.slice(organizedIndex + 1);
    // An empty chat range can still have an eligible letter waiting in the existing ledger.

    Keyboard.dismiss();
    page.onError(null);
    setPendingOrganizationMode('new');
    setPendingOrganizationMessages(newMessages);
  };

  const openSelectedMemoryOrganizer = () => {
    if (!messages.messages.length || organizing || page.replyBusy || deleteSelectionOpen) return;
    if (!memory.organizerConnection || !memory.organizerKey.trim()) {
      showMemoryOrganizerConfigAlert();
      return;
    }
    Keyboard.dismiss();
    page.onError(null);
    setSelectedMemoryMessageIds([]);
    setMemorySelectionOpen(true);
  };

  const toggleSelectedMemoryMessage = (messageId: string) => {
    setSelectedMemoryMessageIds((current) =>
      current.includes(messageId)
        ? current.filter((id) => id !== messageId)
        : [...current, messageId],
    );
  };

  const confirmSelectedMemoryMessages = () => {
    const selected = (messages.presentedMessages ?? messages.messages).filter((message) => selectedMemoryMessageIds.includes(message.id));
    if (!selected.length) {
      page.onError('先勾选想整理进记忆的消息。');
      return;
    }
    setMemorySelectionOpen(false);
    setSelectedMemoryMessageIds([]);
    setPendingOrganizationMode('selected');
    setPendingOrganizationMessages(selected);
  };

  const confirmOrganizeMemories = async () => {
    const newMessages = pendingOrganizationMessages;
    if (!newMessages || organizing || !memory.organizerConnection || !memory.organizerKey.trim()) return;

    setPendingOrganizationMessages(null);
    page.onError(null);
    const legacyCursorMessage = pendingOrganizationMode === 'new' && memory.organizedThroughId
      ? messages.messages.find((message) => message.id === memory.organizedThroughId) ?? null
      : null;
    const result = await memory.controller.organizeMessages(
      newMessages,
      pendingOrganizationMode,
      legacyCursorMessage
        ? { createdAt: legacyCursorMessage.createdAt, id: legacyCursorMessage.id }
        : null,
    );
    if (result.status === 'done' && !result.generated) {
      page.onError('这次材料暂时没有提炼出需要保存的记忆。');
    } else if (result.status === 'failed') {
      page.onError(getMemoryOrganizationFailureNotice(result.failure));
    }
    setPendingOrganizationMode('new');
    setSelectedMemoryMessageIds([]);
  };

  const closeOrganizationModal = () => {
    setPendingOrganizationMessages(null);
    setPendingOrganizationMode('new');
  };

  const saveCandidate = async (candidate: MemoryCandidateReview, index: number) => {
    await memory.controller.saveCandidate(candidate, index);
  };

  const updateMemoryCandidate = (reviewId: string, patch: Partial<MemoryCandidateReview>) => {
    setMemoryCandidates((current) => current.map((candidate) => (
      candidate.reviewId === reviewId ? { ...candidate, ...patch } : candidate
    )));
  };

  const adjustMemoryCandidateImportance = (reviewId: string, delta: number) => {
    setMemoryCandidates((current) => current.map((candidate) => (
      candidate.reviewId === reviewId
        ? { ...candidate, importance: Math.max(1, Math.min(10, candidate.importance + delta)) }
        : candidate
    )));
  };

  const toggleMemoryCandidateAnchor = (reviewId: string) => {
    setMemoryCandidates((current) => current.map((candidate) => {
      if (candidate.reviewId !== reviewId) return candidate;
      const nextAnchor = !candidate.anchor;
      return {
        ...candidate,
        anchor: nextAnchor,
        anchorKind: nextAnchor
          ? candidate.anchorKind ?? inferAnchorKindFromDomain(candidate.domain)
          : undefined,
      };
    }));
  };

  const toggleMemoryCandidatePinned = (reviewId: string) => {
    setMemoryCandidates((current) => current.map((candidate) => (
      candidate.reviewId === reviewId ? { ...candidate, pinned: !candidate.pinned } : candidate
    )));
  };

  const discardMemoryCandidate = (reviewId: string) => {
    return memory.controller.discardCandidate(reviewId);
  };

  const saveCurrentStateCandidate = async (reviewId: string) => {
    const candidate = currentStateCandidates.find((item) => item.reviewId === reviewId);
    if (candidate) await memory.controller.saveCurrentStateCandidate(candidate);
  };

  const saveCurrentStateResolveCandidate = async (reviewId: string) => {
    const candidate = currentStateResolveCandidates.find((item) => item.reviewId === reviewId);
    if (candidate) await memory.controller.saveCurrentStateResolveCandidate(candidate);
  };

  const rememberMessage = (message: SubjectiveMessage) => {
    Alert.alert('收进记忆本？', '这条消息会作为一页可编辑的记忆保存下来。', [
      { text: '取消', style: 'cancel' },
      {
        text: '保存',
        onPress: async () => {
          const result = await tools.executeChatTool('memory.create', {
            ...memoryDraftToToolInput({
            title: deriveMemoryTitle(message.content),
            content: message.content,
            domain: '其他',
            tags: [],
            recallCues: [],
            importance: 5,
            valence: 0.5,
            arousal: 0.3,
            pinned: false,
            anchor: false,
            type: 'dynamic',
            resolved: false,
            digested: false,
            protected: false,
            sourceType: 'message',
            sourceStartAt: message.createdAt,
            sourceEndAt: message.createdAt,
            }),
            continuationAi: memory.organizerConnection && memory.organizerKey.trim()
              ? { apiKey: memory.organizerKey, connection: memory.organizerConnection }
              : undefined,
          }, message.id, { requestedBy: 'manual' });
          tools.showToolResultNotice(result, `已经收进记忆本啦：${deriveMemoryTitle(message.content)}`);
        },
      },
    ]);
  };

  const beginEditingMessage = (message: SubjectiveMessage) => {
    const current = interactionOptionsRef.current;
    if (!current.page.active || current.messages.activeSessionId !== messages.activeSessionId) return;
    const key = JSON.stringify([messages.activeSessionId, message.id]);
    if (deletionPendingRef.current.has(key)) {
      current.page.onError('这条消息正在删除，请稍等。');
      return;
    }
    editDraftRef.current = {
      message, text: message.content, sessionId: messages.activeSessionId,
      epoch: captureBackupRestoreDataEpoch(), key,
    };
    setEditingMessage(message);
    setEditingMessageText(message.content);
    setEditingMessageSaving(pendingMessageEditsRef.current.has(key));
    setEditingMessageError('');
  };

  const copyMessage = async (message: SubjectiveMessage) => {
    await Clipboard.setStringAsync(message.content);
    showShortMemoryNotice('已经复制到剪贴板啦。');
  };

  const showFallbackDiagnostics = (diagnostics: FallbackDiagnostics) => {
    Alert.alert('兜底原因', formatFallbackDiagnostics(diagnostics), [{ text: '知道啦' }]);
  };

  const showGenerationDiagnostics = (diagnostics: GenerationDiagnostics) => {
    Alert.alert('生成原因', formatGenerationDiagnostics(diagnostics), [{ text: '知道啦' }]);
  };

  const getAssistantReplyRound = (anchor: SubjectiveMessage) => {
    return findHeartReplyRound(messages.presentedMessages ?? messages.messagesRef.current, anchor.id);
  };

  const toggleAssistantReplyRoundHeart = async (message: SubjectiveMessage) => {
    try {
      const epoch = captureBackupRestoreDataEpoch();
      const stored = messages.activeSessionId ? await loadChatSessionMessages(messages.activeSessionId) : [];
      if (!canCommitBackupRestoreDataEpoch(epoch)) return;
      const round = findHeartReplyRound(stored, message.id);
      if (!round) return;
      const result = await toggleHeartReplyRound({
        round,
        sessionId: messages.activeSessionId,
      });
      setLikedStyleReferenceIds(result.activeIds);
      showShortMemoryNotice(
        result.liked
          ? '爱心亮起来啦，这轮放进爱心语料了。'
          : '爱心收回来啦，这轮离开爱心语料了。',
      );
    } catch {
      page.onError('爱心状态保存失败，请稍后再试。');
    }
  };

  const openDeleteSelection = (message: SubjectiveMessage) => {
    const current = interactionOptionsRef.current;
    const sessionId = current.messages.activeSessionId;
    const epoch = captureBackupRestoreDataEpoch();
    if (message.voiceCallRecord || !sessionId || !current.page.active || current.page.deleteSelectionAvailable === false || deletionPendingRef.current.size
      || !canCommitBackupRestoreDataEpoch(epoch)) return;
    Keyboard.dismiss();
    resetSelectionState();
    setDeleteSelection({ ids: [message.id], sessionId, epoch });
  };

  const toggleSelectedDeleteMessage = (message: SubjectiveMessage) => {
    if (message.voiceCallRecord || interactionOptionsRef.current.page.deleteSelectionAvailable === false || deletionPendingRef.current.size) return;
    setDeleteSelection(current => current && ({ ...current, ids: current.ids.includes(message.id)
      ? current.ids.filter(id => id !== message.id) : [...current.ids, message.id] }));
  };

  const askDeleteMessages = (messageIds: readonly string[], selection?: NonNullable<typeof deleteSelection>) => {
    const sessionId = selection?.sessionId ?? messages.activeSessionId;
    const epoch = selection ? selection.epoch : captureBackupRestoreDataEpoch();
    const keys = messageIds.map(id => JSON.stringify([sessionId, id]));
    const selected = new Set(messageIds);
    const currentOptions = () => {
      const current = interactionOptionsRef.current;
      return interactionMountedRef.current && current.page.active && current.messages.activeSessionId === sessionId
        && canCommitBackupRestoreDataEpoch(epoch)
        && (!selection || current.page.deleteSelectionAvailable !== false && current.deleteSelection === selection) ? current : null;
    };
    if (!messageIds.length || !sessionId || !currentOptions() || deletionPendingRef.current.size) return;
    const editingSelected = () => keys.some(key => pendingMessageEditsRef.current.has(key));
    if (editingSelected()) { page.onError('请等这条消息保存结束后再删除。'); return; }
    if (page.replyBusy) { page.onError('请等这一轮回复结束后再删除。'); return; }
    Alert.alert(selection ? `删除选中的 ${messageIds.length} 条消息？` : '删除这一条消息？',
      selection ? '只删除勾选的消息。其他消息和已整理的长期记忆会保留。' : '前后的消息和已整理的长期记忆会保留。', [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: async () => {
        const current = currentOptions();
        if (!current || deletionPendingRef.current.size) return;
        if (editingSelected()) { current.page.onError('请等这条消息保存结束后再删除。'); return; }
        if (current.page.replyBusy) { current.page.onError('请等这一轮回复结束后再删除。'); return; }
        keys.forEach(key => deletionPendingRef.current.add(key));
        const finishDeletion = current.messages.beginDeletion(sessionId);
        try {
          const result = await current.messages.deleteMessage(selection ? messageIds : messageIds[0], finishDeletion);
          const latest = currentOptions();
          if (!latest) return;
          if (!result) { latest.page.onError(selection ? '所选消息未删除，请刷新后重试。' : '这条消息未删除，请刷新后重试。'); return; }
          if (editDraftRef.current && keys.includes(editDraftRef.current.key)) closeEditingMessage();
          setReplyingToMessage(value => value && selected.has(value.id) ? null : value);
          setSelectedMemoryMessageIds(ids => ids.filter(id => !selected.has(id)));
          if (selection) setDeleteSelection(null);
          clearSessionMemoryState();
          latest.page.onError(result === 'withdrawal_failed' ? '消息已删除，后续作息处理未完成。' : null);
        } catch {
          currentOptions()?.page.onError(selection ? '所选消息删除失败，请核对后重试。' : '这条消息删除失败，请核对后重试。');
        } finally {
          finishDeletion();
          keys.forEach(key => deletionPendingRef.current.delete(key));
        }
      } },
    ]);
  };

  const handleMessageLongPress = (message: SubjectiveMessage) => {
    if (deleteSelectionOpen) return;
    const deleteAction = { text: '删除这一条', style: 'destructive' as const, onPress: () => askDeleteMessages([message.id]) };
    const multiDeleteAction = { text: '多选删除', onPress: () => openDeleteSelection(message) };
    if (message.role === 'I') {
      const moreActions = [
        multiDeleteAction,
        ...(message.fallbackDiagnostics
          ? [{ text: '查看兜底原因', onPress: () => showFallbackDiagnostics(message.fallbackDiagnostics!) }]
          : []),
        ...(message.generationDiagnostics
          ? [{ text: '查看生成原因', onPress: () => showGenerationDiagnostics(message.generationDiagnostics!) }]
          : []),
        { text: '编辑这句话', onPress: () => beginEditingMessage(message) },
        { text: '复制', onPress: () => void copyMessage(message) },
        { text: '收进记忆本', onPress: () => rememberMessage(message) },
        deleteAction,
      ];
      const moreLabel = '更多';
      const showMoreActions = (start = 0) => Alert.alert('更多操作', undefined, [
        ...moreActions.slice(start, start + 2),
        ...(start + 2 < moreActions.length
          ? [{ text: moreLabel, onPress: () => showMoreActions(start + 2) }]
          : []),
      ], { cancelable: true });
      Alert.alert(
        '白云小姐的这句话',
        undefined,
        [
          { text: '复制', onPress: () => void copyMessage(message) },
          {
            text: moreLabel,
            onPress: () => showMoreActions(),
          },
          { text: '回溯到这里', style: 'destructive', onPress: () => page.onRollbackToMessage(message) },
        ],
        { cancelable: true },
      );
      return;
    }

    Alert.alert('小仓鼠的这句话', undefined, [
      { text: '复制', onPress: () => void copyMessage(message) },
      {
        text: '更多',
        onPress: () => Alert.alert('更多操作', undefined, [
          { text: '收进记忆本', onPress: () => rememberMessage(message) },
          multiDeleteAction,
          { text: '回溯到这里', style: 'destructive', onPress: () => page.onRollbackToMessage(message) },
        ]),
      },
      deleteAction,
    ]);
  };

  const saveEditedMessage = async () => {
    const draft = editDraftRef.current;
    const content = draft?.text.trim();
    if (!draft || !content) return;
    const current = () => interactionMountedRef.current && editDraftRef.current === draft
      && interactionOptionsRef.current.page.active
      && interactionOptionsRef.current.messages.activeSessionId === draft.sessionId
      && canCommitBackupRestoreDataEpoch(draft.epoch);
    if (!current()) { closeEditingMessage(); return; }
    if (pendingMessageEditsRef.current.has(draft.key) || deletionPendingRef.current.has(draft.key)) return;
    if (content === draft.message.content.trim()) {
      closeEditingMessage();
      Keyboard.dismiss();
      return;
    }
    pendingMessageEditsRef.current.add(draft.key);
    setEditingMessageSaving(true);
    setEditingMessageError('');
    try {
      const latestMessages = interactionOptionsRef.current.messages;
      if (latestMessages.saveMessageContent) {
        if (!await latestMessages.saveMessageContent(draft.message, content)) {
          if (current()) setEditingMessageError('这次修改还没有保存，请重试。');
          return;
        }
      } else {
        latestMessages.commitMessages(latestMessages.messagesRef.current.map((message) =>
          message.id === draft.message.id ? { ...message, content } : message,
        ));
      }
      if (!current()) return;
      closeEditingMessage();
      Keyboard.dismiss();
    } catch {
      if (current()) setEditingMessageError('消息修改保存失败，请重试。');
    } finally {
      pendingMessageEditsRef.current.delete(draft.key);
      if (interactionMountedRef.current && editDraftRef.current?.key === draft.key) setEditingMessageSaving(false);
    }
  };

  const beginReplyToMessage = (message: SubjectiveMessage) => {
    if (memorySelectionOpen || deleteSelectionOpen) return;
    setReplyingToMessage(message);
  };

  const closeMemorySelection = () => {
    setMemorySelectionOpen(false);
    setSelectedMemoryMessageIds([]);
  };
  const clearReplyingToMessage = () => setReplyingToMessage(null);

  return {
    actions: {
      adjustMemoryCandidateImportance,
      beginReplyToMessage,
      clearReplyingToMessage,
      closeEditingMessage,
      closeDeleteSelection: () => { if (!deletionPendingRef.current.size) setDeleteSelection(null); },
      closeMemorySelection,
      closeOrganizationModal,
      confirmOrganizeMemories,
      confirmSelectedMemoryMessages,
      confirmDeleteSelection: () => { if (deleteSelection) askDeleteMessages(deleteSelection.ids, deleteSelection); },
      discardMemoryCandidate,
      getAssistantReplyRound,
      handleMessageLongPress,
      handleOrganizeMemories,
      openSelectedMemoryOrganizer,
      resetConversationInteraction,
      saveCandidate,
      saveCurrentStateCandidate,
      saveCurrentStateResolveCandidate,
      saveEditedMessage,
      toggleMemoryCandidateAnchor,
      toggleMemoryCandidatePinned,
      toggleAssistantReplyRoundHeart,
      toggleSelectedMemoryMessage,
      toggleSelectedDeleteMessage,
      updateEditingMessageText: (text: string) => {
        const draft = editDraftRef.current;
        if (!draft || pendingMessageEditsRef.current.has(draft.key)) return;
        draft.text = text;
        setEditingMessageText(text);
        setEditingMessageError('');
      },
      updateMemoryCandidate,
    },
    showShortMemoryNotice,
    state: {
      editingMessage,
      editingMessageText,
      editingMessageSaving,
      editingMessageError,
      selectedDeleteMessageIds: deleteSelection?.ids ?? null,
      likedStyleReferenceIds,
      memorySelectionOpen,
      pendingOrganizationMessages,
      pendingOrganizationMode,
      replyingToMessage,
      selectedMemoryMessageIds,
    },
  };
}
