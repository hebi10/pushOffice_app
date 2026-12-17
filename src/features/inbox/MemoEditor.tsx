import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import { AssistantButton, AssistantTextField } from '@/src/components/AssistantUI';
import { dayjs } from '@/src/lib/time';
import { Notice, Sheet } from './InboxUI';
import { StartFields } from './ReviewSheet';
import { parseStart } from './review';
import { Inbox, type InboxMemo } from './native';

export function MemoEditor({ memo, onDismiss, refresh, example=false }: {
  memo:InboxMemo; onDismiss:()=>void; refresh:()=>void; example?:boolean;
}) {
  const [title,setTitle] = useState(memo.title);
  const [eventTitle,setEventTitle] = useState(memo.title);
  const [body,setBody] = useState(memo.body);
  const [date,setDate] = useState('');
  const [time,setTime] = useState('');
  const [mode,setMode] = useState<'edit'|'convert'|'delete'|'discard'>('edit');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const lock = useRef(false);
  const changed=title!==memo.title || body!==memo.body;
  const startAt=parseStart(date,time);
  const valid = !!startAt && startAt>Date.now();
  const close = () => {
    if (lock.current) return;
    if (mode!=='edit') { setMode('edit'); setError(''); }
    else if (changed) setMode('discard');
    else onDismiss();
  };
  const open = (id:string) => {
    onDismiss();
    router.push({pathname:'/schedule/[id]',params:{id}});
  };
  const save = async () => {
    if (example || lock.current) return;
    lock.current=true; setBusy(true); setError('');
    try {
      if (mode==='convert' && startAt) {
        const id=await Inbox.convertMemo(memo.id,memo.updatedAt,eventTitle.trim(),startAt);
        refresh(); open(id);
      } else {
        if (mode==='delete') await Inbox.deleteMemo(memo.id,memo.updatedAt);
        else await Inbox.editMemo(memo.id,memo.updatedAt,title.trim(),body.trim());
        refresh(); onDismiss();
      }
    } catch { setError('변경사항을 저장하지 못했어요. 기록이 바뀌었는지 다시 열어 확인해 주세요.'); }
    finally { lock.current=false; setBusy(false); }
  };
  const heading={edit:'메모 편집',convert:'일정으로 전환',delete:'메모를 삭제할까요?',discard:'수정한 내용을 버릴까요?'}[mode];
  return <Sheet title={example ? '예시 · '+heading : heading} busy={busy} onDismiss={close}>
    <Notice>{memo.sourceApp} · {dayjs(memo.createdAt).format('YYYY.MM.DD HH:mm')} 저장</Notice>
    {!!error && <Notice error>{error}</Notice>}
    {mode==='edit' ? <>
      <AssistantTextField label="제목" value={title} onChangeText={setTitle} maxLength={120} editable={!busy} />
      <AssistantTextField label="내용" value={body} onChangeText={setBody} maxLength={4096} multiline editable={!busy} />
      <AssistantButton label="메모 저장" icon="checkmark" onPress={()=>void save()} busy={busy}
        disabled={example || !changed || !title.trim() || !body.trim()} />
      {changed && <Notice>일정을 열거나 전환하려면 먼저 메모를 저장해 주세요.</Notice>}
      <AssistantButton label={memo.scheduleId ? '연결된 일정 보기' : '일정으로 전환'} icon="calendar-outline"
        secondary disabled={example || changed || busy} onPress={()=>memo.scheduleId ? open(memo.scheduleId) : setMode('convert')} />
      <AssistantButton label="메모 삭제" icon="trash-outline" secondary disabled={example || busy} onPress={()=>setMode('delete')} />
    </> : mode==='convert' ? <>
      <Notice>메모는 그대로 두고 이 기기에 일정을 추가해요.</Notice>
      <AssistantTextField label="일정 제목" value={eventTitle} onChangeText={setEventTitle} maxLength={120} editable={!busy} />
      <StartFields {...{date,setDate,time,setTime}} />
      <Notice>{valid ? dayjs(startAt).format('YYYY년 M월 D일 (ddd) HH:mm') : '앞으로의 날짜와 시간을 입력해 주세요.'}</Notice>
      <AssistantButton label="일정 추가" icon="calendar-outline" busy={busy} disabled={!valid || !eventTitle.trim()} onPress={()=>void save()} />
      <AssistantButton label="취소" secondary icon="close" disabled={busy} onPress={close} />
    </> : <>
      {mode==='delete' && <Notice>이 메모를 삭제하면 복구할 수 없어요. 연결된 일정은 유지돼요.</Notice>}
      <AssistantButton label={mode==='delete'?'메모 삭제':'저장하지 않고 닫기'} icon="trash-outline" variant="destructive" busy={busy}
        onPress={()=>mode==='delete' ? void save() : onDismiss()} />
      <AssistantButton label="취소" icon="close" secondary disabled={busy} onPress={close} />
    </>}
  </Sheet>;
}
