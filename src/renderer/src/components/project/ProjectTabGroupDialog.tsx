import { ProjectTabGroupColorSchema } from '@common/types';
import Sketch from '@uiw/react-color-sketch';
import { ChangeEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Input } from '@/components/common/Input';

type Props = {
  initialName: string;
  initialColor: string;
  editing: boolean;
  pending: boolean;
  onSave: (name: string, color: string) => void;
  onCancel: () => void;
};

export const ProjectTabGroupDialog = ({ initialName, initialColor, editing, pending, onSave, onCancel }: Props) => {
  const { t } = useTranslation();
  const nameId = useId();
  const colorId = useId();
  const [name, setName] = useState(initialName);
  const [color, setColor] = useState(initialColor);
  const parsedColor = ProjectTabGroupColorSchema.safeParse(color);

  const handleNameChange = (event: ChangeEvent<HTMLInputElement>) => setName(event.target.value);
  const handleColorInput = (event: ChangeEvent<HTMLInputElement>) => setColor(event.target.value);
  const handleColorPick = ({ hex }: { hex: string }) => setColor(hex);
  const handleSave = () => {
    if (parsedColor.success && name.trim()) {
      onSave(name.trim(), parsedColor.data);
    }
  };

  return (
    <ConfirmDialog
      title={t(editing ? 'projectTabs.groups.edit' : 'projectTabs.groups.create')}
      confirmButtonText={t('common.save')}
      disabled={pending || !name.trim() || !parsedColor.success}
      onConfirm={handleSave}
      onCancel={onCancel}
      closeOnEscape
    >
      <div className="space-y-3">
        <div>
          <label htmlFor={nameId} className="mb-1 block text-sm font-medium">
            {t('projectTabs.groups.name')}
          </label>
          <Input id={nameId} value={name} onChange={handleNameChange} maxLength={64} />
        </div>
        <div className="space-y-2">
          <label htmlFor={colorId} className="block text-sm font-medium">
            {t('projectTabs.groups.color')}
          </label>
          <Input
            id={colorId}
            value={color}
            onChange={handleColorInput}
            maxLength={7}
            placeholder="#000000"
            aria-invalid={!parsedColor.success}
            className="font-mono"
          />
          <Sketch color={parsedColor.data} disableAlpha editableDisable={false} presetColors={false} onChange={handleColorPick} />
        </div>
      </div>
    </ConfirmDialog>
  );
};
