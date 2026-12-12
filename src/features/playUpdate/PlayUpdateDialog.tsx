import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { usePathname } from 'expo-router';
import { NativeModule, requireOptionalNativeModule } from 'expo-modules-core';
import { AppDialog } from '@/src/components/ui/AppDialog';
import { createPlayUpdateSession, type PlayUpdatePrompt, type PlayUpdateState } from './session';

type InstallEvent = { state: PlayUpdateState | 'failed' };
type Preparation = number | 'failed' | 'unchanged' | 'deferred';
type UpdateResult = 'accepted' | 'cancelled' | 'failed' | 'unchanged' | 'deferred' | 'openedStore' | 'started';
declare class NativePlayUpdates extends NativeModule<{ installStateChanged: (event: InstallEvent) => void }> {
  getState(): Promise<PlayUpdateState>;
  prepareUpdate(installing: boolean): Promise<Preparation>;
  performUpdate(token: number, openStore: boolean): Promise<UpdateResult>;
}

const playUpdates = Platform.OS === 'android'
  ? requireOptionalNativeModule<NativePlayUpdates>('PushOfficePlayUpdates')
  : null;
const launchSession = createPlayUpdateSession();

export const PlayUpdateHomeReady = createContext(false);

const updateCopy = {
  available: {
    title: '업데이트가 있어요',
    message: 'Google Play에서 새 버전을 받을 수\n있어요.',
    confirm: '업데이트',
  },
  store: {
    title: '업데이트가 있어요',
    message: 'Google Play에서 새 버전을 받을 수 있어요.',
    confirm: 'Google Play에서 열기',
  },
  ready: {
    title: '업데이트 준비 완료',
    message: '재시작하면 새 버전이 설치돼요.',
    confirm: '재시작 후 설치',
  },
  retryUpdate: {
    title: '업데이트를 시작하지 못했어요',
    message: '연결을 확인한 후 다시 시도해 주세요.',
    confirm: '다시 시도',
  },
  retryInstall: {
    title: '업데이트를 설치하지 못했어요',
    message: '설치를 다시 시도해 주세요.',
    confirm: '다시 시도',
  },
} satisfies Record<PlayUpdatePrompt, { title: string; message: string; confirm: string }>;

export function PlayUpdateDialog({ blocked }: { blocked: boolean }) {
  const homeReady = useContext(PlayUpdateHomeReady);
  const pathname = usePathname();
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [snapshot, setSnapshot] = useState<PlayUpdateState | null>(null);
  const [prompt, setPrompt] = useState<PlayUpdatePrompt | null>(null);
  const [working, setWorking] = useState(false);
  const refresh = useRef<(() => void) | null>(null);
  const requested = useRef(false);
  const actionPending = useRef(false);
  const safeAtClick = useRef(false);
  const safe = homeReady && active && pathname === '/' && !blocked;
  useLayoutEffect(() => {
    safeAtClick.current = safe;
    return () => {
      safeAtClick.current = false;
      launchSession.cancelConfirmation();
    };
  }, [safe]);

  useEffect(() => {
    if (!playUpdates) return;
    let revision = 0;
    let mounted = true;
    const stateChanged = (state: PlayUpdateState) => {
      if (state === 'downloading') requested.current = true;
      setSnapshot(state);
    };
    refresh.current = () => {
      const read = ++revision;
      setSnapshot(null);
      void playUpdates.getState()
        .catch((): PlayUpdateState => 'none')
        .then((state) => {
          if (mounted && read === revision) stateChanged(state);
        });
    };
    const install = playUpdates.addListener('installStateChanged', ({ state }) => {
      revision++;
      if (state === 'failed') {
        if (requested.current) launchSession.fail('update');
        requested.current = false;
        refresh.current?.();
      } else {
        if (state === 'none') requested.current = false;
        stateChanged(state);
      }
    });
    const resume = AppState.addEventListener('change', (state) => {
      setActive(state === 'active');
      if (state === 'active') refresh.current?.();
      else launchSession.cancelConfirmation();
    });
    refresh.current();
    return () => {
      mounted = false;
      refresh.current = null;
      install.remove();
      resume.remove();
    };
  }, []);

  useEffect(() => {
    if (!safe) {
      setPrompt(launchSession.update(snapshot ?? 'none', false));
      return;
    }
    if (working || snapshot === null) return;
    const frame = requestAnimationFrame(() => {
      if (safeAtClick.current && AppState.currentState === 'active') {
        setPrompt(launchSession.update(snapshot, true));
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [safe, snapshot, working]);

  const dismiss = () => {
    launchSession.dismiss();
    setPrompt(null);
  };
  const confirm = async () => {
    if (!playUpdates || actionPending.current) return;
    const isSafe = () => safeAtClick.current && AppState.currentState === 'active';
    const attempt = launchSession.beginConfirmation(isSafe());
    if (!attempt) return;

    actionPending.current = true;
    setWorking(true);
    try {
      const preparation = await playUpdates.prepareUpdate(attempt.action === 'install').catch(() => 'failed' as const);
      const action = launchSession.finishConfirmation(attempt, isSafe());
      if (!action) return;
      setPrompt(null);
      requested.current = action === 'update';
      const result = typeof preparation === 'number'
        ? await playUpdates.performUpdate(preparation, action === 'store').catch(() => 'failed' as const)
        : preparation;
      if (result !== 'accepted') requested.current = false;
      if (result === 'started') launchSession.installationStarted();
      if (result === 'failed') launchSession.fail(action);
    } finally {
      refresh.current?.();
      actionPending.current = false;
      setWorking(false);
    }
  };

  const copy = prompt && updateCopy[prompt];
  return (
    <AppDialog
      visible={Boolean(copy) && safe && (snapshot !== null || working)}
      title={copy?.title ?? ''}
      message={copy?.message ?? ''}
      confirmLabel={copy?.confirm}
      cancelLabel="나중에"
      confirmDisabled={working}
      variant="compact"
      onDismiss={dismiss}
      onConfirm={() => { void confirm(); }}
    />
  );
}
