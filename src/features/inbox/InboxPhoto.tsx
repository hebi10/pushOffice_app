import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AssistantButton, assistantStyles as s } from '@/src/components/AssistantUI';
import { useTheme } from '@/src/contexts/ThemeContext';
import { showToast } from '@/src/components/ui/toast';
import { Inbox, type InboxItem } from './native';
import { archiveRequests } from './ConversationNavigation';

function usePhoto(id: string, thumbnail: boolean) {
  const [photo,setPhoto] = useState<{id:string; uri:string|null}>();
  useEffect(()=>{
    let live=true;
    void Inbox.photo(id,thumbnail).catch(()=>null).then(uri=>{
      if (live) setPhoto({id,uri});
    });
    return ()=>{live=false;};
  },[id,thumbnail]);
  return photo?.id===id ? photo.uri : undefined;
}

function Viewer({id, close}:{id:string; close:()=>void}) {
  useEffect(() => archiveRequests.hold(), []);
  const {colors}=useTheme();
  const uri=usePhoto(id,false);
  const [saving,setSaving]=useState(false);
  const [failed,setFailed]=useState(false);
  const picker = Platform.OS==='android' && Number(Platform.Version)<29;
  const save = async ()=>{
    if (saving) return;
    setSaving(true); setFailed(false);
    try {
      if (await Inbox.savePhoto(id)) showToast(picker?'사진을 저장했어요.':'갤러리에 저장했어요.');
    } catch { setFailed(true); showToast('사진을 저장하지 못했어요. 저장 공간과 알림 상태를 확인해 주세요.'); }
    finally { setSaving(false); }
  };
  return <Modal visible onRequestClose={close} animationType="none">
    <SafeAreaView style={{flex:1,padding:16,gap:12,backgroundColor:colors.background}}>
      <View style={{alignItems:'flex-end'}}>
        <AssistantButton icon="close" label="사진 닫기" secondary onPress={close} />
      </View>
      {uri ? <Image style={{flex:1,width:'100%'}} resizeMode="contain" source={{uri}} accessibilityLabel="알림 사진 확대 보기" />
        : uri===null ? <Text style={[s.body,{color:colors.text}]}>사진을 불러올 수 없어요.</Text> : <ActivityIndicator />}
      {!!uri && <>
        <Text style={[s.caption,{color:colors.textSecondary}]}>따로 저장한 사진은 알림이 삭제돼도 남아요.</Text>
        {failed && <Text accessibilityRole="alert" style={[s.body,{color:colors.text}]}>사진을 저장하지 못했어요.</Text>}
        <AssistantButton icon="download-outline" label={picker?'저장 위치 선택':'갤러리에 저장'}
          busy={saving} disabled={saving} onPress={()=>void save()} />
      </>}
    </SafeAreaView>
  </Modal>;
}

export function InboxPhoto({item}:{item:InboxItem}) {
  const {colors}=useTheme();
  const uri=usePhoto(item.id,true);
  const [open,setOpen]=useState(false);
  if (!uri) return <View style={{height:160,justifyContent:'center',backgroundColor:colors.inputBackground}}>
    {uri===null ? <Text style={[s.caption,{color:colors.textSecondary,textAlign:'center'}]}>사진을 불러올 수 없어요.</Text> : <ActivityIndicator />}
  </View>;
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="알림 사진 확대" onPress={()=>setOpen(true)}>
      <Image source={{uri}} resizeMode="contain" style={{width:'100%',height:160,backgroundColor:colors.inputBackground}} />
    </Pressable>
    {open && <Viewer id={item.id} close={()=>setOpen(false)} />}
  </>;
}
