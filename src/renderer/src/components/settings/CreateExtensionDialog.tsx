import { ProjectData } from '@common/types';
import { ChangeEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { BaseDialog } from '@/components/common/BaseDialog';
import { Button } from '@/components/common/Button';
import { RadioButton } from '@/components/common/RadioButton';
import { Select } from '@/components/common/Select';
import { TextArea } from '@/components/common/TextArea';
import { useApi } from '@/contexts/ApiContext';
import { getPathBasename } from '@/utils/path-utils';

const SKILL_NAME = 'create-extension';

type Props = {
  initialRequest: string;
  projectDir?: string;
  openProjects: ProjectData[];
  onClose: () => void;
  onStarted: (baseDir: string) => void;
};

export const CreateExtensionDialog = ({ initialRequest, projectDir, openProjects, onClose, onStarted }: Props) => {
  const { t } = useTranslation();
  const api = useApi();
  const activeProjectDir = (openProjects.find((project) => project.active) ?? openProjects[0])?.baseDir ?? '';
  const [request, setRequest] = useState(initialRequest);
  const [projectOnly, setProjectOnly] = useState(!!projectDir);
  const [host, setHost] = useState(projectDir ?? activeProjectDir);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const pendingTask = useRef<{ host: string; id: string } | null>(null);
  const project = openProjects.find((item) => item.baseDir === host);
  const canStart = !!project && !!request.trim() && !starting;
  const title = t('settings.extensions.create.action');

  const handleRequestChange = (event: ChangeEvent<HTMLTextAreaElement>) => setRequest(event.target.value);
  const handleProjectScope = () => setProjectOnly(true);
  const handleGlobalScope = () => setProjectOnly(false);

  const handleStart = async () => {
    if (!canStart) {
      return;
    }
    setStarting(true);
    setError('');
    try {
      if (project?.settings.disabledSkills?.includes(SKILL_NAME)) {
        setError(t('settings.extensions.create.skillError'));
        return;
      }
      if (pendingTask.current?.host !== host) {
        const task = await api.createNewTask(host, {
          name: t('settings.extensions.create.taskName'),
          mode: 'agent',
          workingMode: 'local',
          addInitialContextFiles: false,
          activate: true,
        });
        pendingTask.current = { host, id: task.id };
      }
      const { id } = pendingTask.current;
      const skills = await api.getSkills(host, id);
      const builtin = skills.some((skill) => skill.name === SKILL_NAME && skill.location === 'builtin');
      if (!builtin || !(await api.activateSkill(host, id, SKILL_NAME))) {
        setError(t('settings.extensions.create.skillError'));
        return;
      }
      const target = projectOnly ? t('settings.extensions.create.projectPrompt', { host }) : t('settings.extensions.create.globalPrompt', { host });
      api.runPrompt(host, id, `${target}\n${t('settings.extensions.create.requestPrefix')}\n${request.trim()}`, 'agent');
    } catch {
      setError(t('settings.extensions.create.startError'));
      return;
    } finally {
      setStarting(false);
    }
    onStarted(host);
  };

  if (!openProjects.length) {
    return (
      <BaseDialog title={title} onClose={onClose}>
        <p className="text-sm text-text-secondary">{t('settings.extensions.create.noProject')}</p>
      </BaseDialog>
    );
  }

  const footer = (
    <>
      <Button variant="text" size="sm" disabled={starting} onClick={onClose}>
        {t('common.cancel')}
      </Button>
      <Button size="sm" disabled={!canStart} onClick={handleStart}>
        {t('settings.extensions.create.start')}
      </Button>
    </>
  );

  return (
    <BaseDialog title={title} width={540} contentClass="gap-4" onClose={onClose} closeOnEscape={!starting} footer={footer}>
      <TextArea
        label={t('settings.extensions.create.request')}
        aria-label={t('settings.extensions.create.request')}
        autoFocus
        rows={4}
        value={request}
        onChange={handleRequestChange}
        readOnly={starting}
      />
      <fieldset disabled={starting} className="space-y-2 text-sm text-text-primary">
        <legend className="font-medium">{t('settings.extensions.create.scope')}</legend>
        <RadioButton
          id="extension-scope-project"
          name="extension-scope"
          value="project"
          checked={projectOnly}
          onChange={handleProjectScope}
          label={t('settings.extensions.create.project')}
          className="text-sm"
        />
        <RadioButton
          id="extension-scope-global"
          name="extension-scope"
          value="global"
          checked={!projectOnly}
          onChange={handleGlobalScope}
          label={t('settings.extensions.create.global')}
          className="text-sm"
        />
      </fieldset>
      <Select
        label={t('settings.extensions.create.host')}
        options={openProjects.map(({ baseDir }) => ({ value: baseDir, label: getPathBasename(baseDir) }))}
        value={host}
        onChange={setHost}
        disabled={starting}
        placement="top"
      />
      <p className="text-xs text-text-secondary">{t('settings.extensions.create.hint')}</p>
      {error && (
        <p role="alert" className="text-sm text-error">
          {error}
        </p>
      )}
    </BaseDialog>
  );
};
