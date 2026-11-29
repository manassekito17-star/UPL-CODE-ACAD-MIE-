import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, TextInput } from 'react-native';

import { AppText, DialogFrame } from '@/components/ui';
import type { GraphicDocument } from '@/engine/documents';
import { TEXT_MAX_LENGTH, findLayer } from '@/engine/layers';
import { useLayerActions } from '@/features/layers/useLayerActions';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { colors, spacing } from '@/theme';

/**
 * Saisie du texte d'un calque, dans une fenêtre dont le champ prend le focus :
 * le clavier du téléphone s'ouvre aussitôt (outil Texte, Texte › Modifier le
 * texte). Si le navigateur ne l'ouvre pas tout seul, toucher le champ l'ouvre.
 */
function TextEditBody({ document, layerId, onClose }: { document: GraphicDocument; layerId: string; onClose: () => void }) {
  const actions = useLayerActions(document.id);
  const layer = findLayer(document, layerId);
  const initial = layer?.type === 'text' ? layer.text : '';
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | undefined>(undefined);
  const input = useRef<React.ElementRef<typeof TextInput>>(null);

  // Focus juste après l'ouverture (plus fiable que autoFocus seul dans une fenêtre).
  useEffect(() => {
    const t = setTimeout(() => input.current?.focus(), 80);
    return () => clearTimeout(t);
  }, []);

  const submit = () => {
    if (text === initial) {
      onClose();
      return;
    }
    const message = actions.setStyle(layerId, { text });
    if (message) setError(message);
    else onClose();
  };

  return (
    <DialogFrame title="Modifier le texte" confirmLabel="OK" onConfirm={submit} onCancel={onClose} testID="text-edit-dialog">
      <TextInput
        ref={input}
        accessibilityLabel="Texte du calque"
        value={text}
        onChangeText={setText}
        multiline
        autoFocus
        selectTextOnFocus
        maxLength={TEXT_MAX_LENGTH}
        keyboardType="default"
        autoCapitalize="sentences"
        style={styles.input}
        testID="text-edit-input"
      />
      {error ? <AppText style={styles.error}>{error}</AppText> : null}
    </DialogFrame>
  );
}

export function TextEditDialog({ document }: { document: GraphicDocument }) {
  const id = useWorkspaceStore((s) => s.textEditId);
  const setId = useWorkspaceStore((s) => s.setTextEditId);
  const layer = id ? findLayer(document, id) : undefined;
  const open = layer?.type === 'text';
  const close = () => setId(null);
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      {open && id ? (
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <TextEditBody document={document} layerId={id} onClose={close} />
        </KeyboardAvoidingView>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  input: {
    minHeight: 96,
    maxHeight: 220,
    color: colors.textPrimary,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: spacing.md,
    fontSize: 16,
    textAlignVertical: 'top',
  },
  error: { color: colors.danger },
});
