import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/src/contexts/ThemeContext';
import { useAdaptiveLayout } from '@/src/lib/useAdaptiveLayout';
import { uiRadii, uiSizes, uiSpacing, uiTypography } from '@/src/lib/designTokens';

type AppDialogProps = {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
  showCancel?: boolean;
  confirmDisabled?: boolean;
  variant?: 'standard' | 'compact';
};

export function AppDialog({
  visible,
  title,
  message,
  confirmLabel = '확인',
  cancelLabel = '취소',
  destructive = false,
  onConfirm,
  onDismiss,
  showCancel = true,
  confirmDisabled = false,
  variant = 'standard',
}: AppDialogProps) {
  const { colors } = useTheme();
  const layout = useAdaptiveLayout();
  const compact = variant === 'compact';
  const actionColor = destructive ? colors.danger : colors.primary;
  const actionTextColor = destructive ? colors.onDanger : colors.onPrimary;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={[styles.overlay, compact && styles.compactOverlay]}>
        <Pressable
          importantForAccessibility={compact ? 'no' : 'auto'}
          accessibilityLabel="대화상자 닫기"
          accessibilityRole="button"
          style={StyleSheet.absoluteFill}
          onPress={onDismiss}
        />
        <View
          accessibilityViewIsModal
          style={[styles.panel, compact && styles.compactPanel, { backgroundColor: colors.surface, borderColor: colors.surfaceBorder }]}
        >
          <View style={styles.heading}>
            {!compact && (
              <View style={[styles.iconWrap, { backgroundColor: colors.inputBackground }]}>
                <Ionicons
                  name={destructive ? 'trash-outline' : 'information-circle-outline'}
                  size={22}
                  color={destructive ? colors.danger : colors.textSecondary}
                />
              </View>
            )}
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{title}</Text>
          </View>
          <ScrollView style={styles.messageScroll} showsVerticalScrollIndicator keyboardShouldPersistTaps="handled">
            <Text
              textBreakStrategy={compact ? 'balanced' : undefined}
              style={[styles.message, { color: colors.textSecondary }]}
            >
              {message}
            </Text>
          </ScrollView>
          <View style={[styles.actions, layout.stackDialogActions && styles.stackedActions]}>
            {showCancel ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={cancelLabel}
                onPress={onDismiss}
                style={[styles.action, layout.stackDialogActions && styles.stackedAction, { backgroundColor: colors.surface, borderColor: colors.inputBorder }]}
              >
                <Text style={[styles.label, { color: colors.text }]}>{cancelLabel}</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={confirmLabel}
              accessibilityState={confirmDisabled ? { disabled: true } : undefined}
              accessibilityHint={destructive ? "선택하면 삭제 확인 작업을 실행합니다." : undefined}
              disabled={confirmDisabled}
              onPress={onConfirm}
              style={[styles.action, layout.stackDialogActions && styles.stackedAction, { backgroundColor: actionColor, borderColor: actionColor }, confirmDisabled && styles.disabledAction]}
            >
              <Text style={[styles.label, { color: actionTextColor }]}>{confirmLabel}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'center',
    padding: uiSpacing.lg,
  },
  compactOverlay: { backgroundColor: 'rgba(0,0,0,0.48)' },
  panel: {
    width: '100%',
    maxWidth: uiSizes.dialogMaxWidth,
    maxHeight: '88%',
    alignSelf: 'center',
    padding: uiSpacing.md + 2,
    borderRadius: uiRadii.dialog,
    borderWidth: uiSizes.borderWidth,
    gap: uiSpacing.sm,
  },
  compactPanel: { maxWidth: 280, borderRadius: 16 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: uiSpacing.sm },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: uiRadii.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { ...uiTypography.dialogTitle, flex: 1, minWidth: 0 },
  messageScroll: { flexShrink: 1 },
  message: { ...uiTypography.body, fontSize: 14, lineHeight: 22 },
  actions: { flexDirection: 'row', alignItems: 'stretch', gap: uiSpacing.xs + 2, marginTop: uiSpacing.xs },
  stackedActions: { flexDirection:'column' },
  stackedAction: { flex:0 },
  disabledAction: { opacity: 0.5 },
  action: {
    flex: 1,
    minHeight: uiSizes.touchMinHeight,
    paddingHorizontal: uiSpacing.xs + 2,
    paddingVertical: uiSpacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: uiSizes.borderWidth,
    borderRadius: uiRadii.field,
  },
  label: { ...uiTypography.button, textAlign: 'center', flexShrink: 1, flexWrap: 'wrap' },
});
