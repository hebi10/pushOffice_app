import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { FlatList } from 'react-native';
import { showToast } from '@/src/components/ui/toast';
import { archiveDestination, archiveRequests, archiveRoot, archiveScrollTarget, type Archive, type ArchiveRequest } from './ConversationNavigation';
import { Inbox, type InboxSnapshot } from './native';
import { shouldRecoverPosition } from './conversationPresentation';
import { usePendingArchive } from './useArchiveLaunch';

type Jump = { screen: Archive; request: ArchiveRequest; retried: boolean };

export function useArchiveDestination<T>(
  list: RefObject<FlatList<T> | null>, screen: Archive, data: InboxSnapshot | undefined,
  open: (screen: Archive) => void, restoreId?: string | null, checkId?: string, trimmedId?: string,
) {
  const pending = usePendingArchive();
  const [fromHome, setFromHome] = useState(false);
  const [jump, setJump] = useState<Jump | null>(null);
  const [notice, setNotice] = useState('');
  const retry = useRef<ArchiveRequest | null>(null);
  const clear = useCallback(() => {
    setJump(null);
    setFromHome(false);
    setNotice('');
  }, []);
  useFocusEffect(useCallback(() => clear, [clear]));
  useFocusEffect(useCallback(() => {
    if (!pending) return;
    let active = true;
    const valid = () => active && archiveRequests.current() === pending;
    void Inbox.locate(pending.packageName, pending.itemId).then(target => {
      if (!valid()) return;
      const next = archiveDestination(target);
      open(next ?? archiveRoot(false));
      setFromHome(!!pending.itemId && !!next);
      setJump(next && target.itemId && target.status === 'ready'
        ? { screen: next, request: pending, retried: retry.current === pending } : null);
      setNotice(!next ? (target.status === 'inactive' ? '알림 접근과 수집 설정을 확인해 주세요.'
        : '선택한 앱을 사용할 수 없어요. 위젯에 등록한 앱을 확인해 주세요.') : '');
      if (target.status === 'missing') showToast('이 알림은 더 이상 보관되어 있지 않아요.');
      archiveRequests.consume(pending);
    }).catch(() => {
      if (!valid()) return;
      clear();
      open(archiveRoot(false));
      showToast('알림 위치를 찾지 못했어요. 다시 시도해 주세요.');
      archiveRequests.consume(pending);
    });
    return () => { active = false; };
  }, [pending, open, clear]));

  const itemId = jump?.screen === screen ? jump.request.itemId : undefined;
  const {kind,index} = archiveScrollTarget(data?.items ?? [], itemId ?? screen.anchorId, restoreId, trimmedId ?? checkId);
  const ready = !!data?.accessGranted && data.settings.enabled;
  const positioned = useRef<Archive | null>(null);
  const visibleIds = useRef(new Set<string>());
  const motion = useRef({gesture:0, dragging:false, momentum:false});
  const relocating = useRef(false);
  useLayoutEffect(() => {
    if (!ready) {
      positioned.current = null;
      visibleIds.current.clear();
      motion.current = {gesture:0,dragging:false,momentum:false};
    } else if (!pending && (kind === 'settled' || kind === 'preserve' || (kind === 'missing' && !itemId))) {
      // A later refresh must never resurrect the original home target after resuming at the bottom.
      positioned.current = screen;
    }
  }, [ready,pending,kind,itemId,screen]);
  const attempts = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scroll = useCallback(() => {
    if (index < 0 || !list.current) return;
    positioned.current = screen;
    list.current.scrollToIndex({index, animated: false, viewPosition: 0.4});
  }, [list, index, screen]);
  const onScrollToIndexFailed = useCallback(({averageItemLength}: {averageItemLength: number}) => {
    if (index < 0 || ++attempts.current > 4) return;
    if (kind === 'jump') positioned.current = null;
    list.current?.scrollToOffset({offset: index * averageItemLength, animated: false});
    const gesture = motion.current.gesture;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (gesture === motion.current.gesture) scroll();
    }, 90);
  }, [index, kind, list, scroll]);
  useLayoutEffect(() => {
    if (pending || !ready || !data || !trimmedId || index < 0) return;
    // Adding or removing leading rows changes every offset. A stale native scroll event can
    // otherwise trigger another read against the replacement window before it has settled.
    relocating.current = true;
    attempts.current = 0;
    const gesture = motion.current.gesture;
    const align = () => {
      if (gesture === motion.current.gesture) scroll();
    };
    const frame = requestAnimationFrame(align);
    // Android can finish the fling after both alignment requests. Verify actual rows
    // before allowing a displaced page to trigger another read. Never chase a new drag.
    let check: ReturnType<typeof setTimeout>;
    let checks = 0;
    const verify = () => {
      const active = motion.current;
      const sameGesture = gesture === active.gesture;
      const displaced = sameGesture && shouldRecoverPosition(data.items, index, visibleIds.current, true);
      if (displaced) scroll();
      if (sameGesture && ++checks < 4 &&
        (displaced || active.dragging || active.momentum || !visibleIds.current.size)) {
        check = setTimeout(verify, 120);
      } else {
        relocating.current = false;
      }
    };
    const settle = setTimeout(() => {
      align();
      check = setTimeout(verify, 120);
    }, 170);
    return () => {
      relocating.current = false;
      cancelAnimationFrame(frame);
      clearTimeout(settle);
      clearTimeout(check);
      clearTimeout(timer.current);
    };
  }, [pending,ready,data,trimmedId,index,scroll]);
  useEffect(() => {
    if (pending || !ready || trimmedId) return;
    if (kind === 'preserve' && checkId && data) {
      // Give native position maintenance a chance first. Don't fight a new user gesture.
      const before = motion.current.gesture;
      const moving = motion.current.dragging || motion.current.momentum;
      const check = setTimeout(() => {
        const active = motion.current;
        if (active.gesture !== before || !shouldRecoverPosition(data.items, index, visibleIds.current,
          moving || active.dragging || active.momentum)) return;
        attempts.current = 0;
        scroll();
      }, 120);
      return () => {clearTimeout(check); clearTimeout(timer.current);};
    }
    if (kind === 'settled' || positioned.current === screen) return;
    if (index < 0) {
      if (!jump || !itemId) return;
      // A new arrival can move the target across a page boundary between locate and snapshot.
      setJump(null);
      if (jump.retried) showToast('목록이 변경됐어요. 홈에서 다시 선택해 주세요.');
      else {
        archiveRequests.open(jump.request.packageName, itemId);
        retry.current = archiveRequests.current();
      }
      return;
    }
    attempts.current = 0;
    const frame = requestAnimationFrame(scroll);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer.current);
    };
  }, [ready, index, itemId, kind, screen, jump, pending, scroll, checkId, trimmedId, data]);
  const showing = index >= 0;
  useEffect(() => {
    if (!showing || !jump) return;
    const end = setTimeout(() => setJump(null), 3000);
    return () => clearTimeout(end);
  }, [jump, showing]);
  const canExtend = () => ready && !pending && !relocating.current && (kind !== 'jump' || positioned.current === screen);
  return { fromHome, clear, itemId, notice, pending, onScrollToIndexFailed, canExtend, visibleIds, motion };
}
