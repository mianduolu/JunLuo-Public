import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { runBackupRestoreDataEpochCommit, captureBackupRestoreDataEpoch, canCommitBackupRestoreDataEpoch } from '../backup/backupRestoreCoordinator';

export const CHAT_COMPOSER_DRAFT_KEY = 'junluo.chat.composerDraft.v1';
export const CHAT_COMPOSER_DRAFT_WRITE_DELAY_MS = 300;
let writeQueue: Promise<unknown> = Promise.resolve();
let writeRevision = 0;

function saveDraft(text: string, epoch: number | null) {
  const revision = ++writeRevision;
  const write = writeQueue.then(() => revision !== writeRevision ? undefined : runBackupRestoreDataEpochCommit(epoch, () => text.length
    ? AsyncStorage.setItem(CHAT_COMPOSER_DRAFT_KEY, text)
    : AsyncStorage.removeItem(CHAT_COMPOSER_DRAFT_KEY)));
  writeQueue = write.catch(() => undefined);
  return write;
}

type SentDraft = { text: string; revision: number; dataEpoch: number | null };

export function useChatComposerDraft(onStorageError: (message: string) => void, active = true) {
  const draftRef = useRef('');
  const revisionRef = useRef(0);
  const [draftResetVersion, setDraftResetVersion] = useState(0);
  const onErrorRef = useRef(onStorageError);
  const mountedRef = useRef(true);
  const pendingRef = useRef<{ text: string; epoch: number | null } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  onErrorRef.current = onStorageError;

  const persist = useCallback((text: string, epoch: number | null) => {
    return saveDraft(text, epoch).catch(() => {
      if (mountedRef.current) onErrorRef.current('输入草稿未能保存到本机，请暂时保留文字并稍后再试。');
    });
  }, []);

  const flushDraft = useCallback(() => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
    const pending = pendingRef.current;
    pendingRef.current = null;
    return pending ? persist(pending.text, pending.epoch) : Promise.resolve();
  }, [persist]);

  useEffect(() => {
    mountedRef.current = true;
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') void flushDraft();
    });
    return () => {
      void flushDraft();
      mountedRef.current = false;
      subscription.remove();
    };
  }, [flushDraft]);

  useEffect(() => { if (!active) void flushDraft(); }, [active, flushDraft]);

  useEffect(() => {
    let cancelled = false;
    const revision = revisionRef.current;
    const dataEpoch = captureBackupRestoreDataEpoch();
    void writeQueue.then(() => AsyncStorage.getItem(CHAT_COMPOSER_DRAFT_KEY)).then(text => {
      if (cancelled || !canCommitBackupRestoreDataEpoch(dataEpoch) || revisionRef.current !== revision || text === null) return;
      draftRef.current = text;
      setDraftResetVersion(current => current + 1);
    }).catch(() => {
      if (!cancelled) onErrorRef.current('输入草稿暂时无法读取，请稍后重新打开聊天。');
    });
    return () => { cancelled = true; };
  }, []);

  const updateDraft = useCallback((text: string) => {
    revisionRef.current += 1;
    draftRef.current = text;
    pendingRef.current = { text, epoch: captureBackupRestoreDataEpoch() };
    if (!text.length) void flushDraft();
    else if (timerRef.current === null) {
      timerRef.current = setTimeout(() => { void flushDraft(); }, CHAT_COMPOSER_DRAFT_WRITE_DELAY_MS);
    }
  }, [flushDraft]);

  const clearDraft = useCallback((preserveStored = false): SentDraft => {
    const text = draftRef.current;
    const epoch = captureBackupRestoreDataEpoch();
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
    pendingRef.current = null;
    revisionRef.current += 1;
    draftRef.current = '';
    setDraftResetVersion(current => current + 1);
    void persist(preserveStored ? text : '', epoch);
    return { text, revision: revisionRef.current, dataEpoch: epoch };
  }, [persist]);

  const finishSend = useCallback((sent: SentDraft | null, saved: boolean) => {
    if (!sent || !canCommitBackupRestoreDataEpoch(sent.dataEpoch) || revisionRef.current !== sent.revision) return;
    if (saved) clearDraft();
    else {
      draftRef.current = sent.text;
      setDraftResetVersion(current => current + 1);
    }
  }, [clearDraft]);

  return { draftRef, draftResetVersion, updateDraft, clearDraft, finishSend, flushDraft };
}
