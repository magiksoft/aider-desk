({ task, data, ui, icons, models, providers, executeExtensionAction }) => {
  const [busy, setBusy] = React.useState(false);
  const [draft, setDraft] = React.useState(null);
  const [pending, setPending] = React.useState(null);
  const [error, setError] = React.useState('');
  if (!data) return null;

  const reviewOf = data.reviewOf;
  const canSend = reviewOf && (task?.state === 'READY_FOR_REVIEW' || task?.state === 'READY_FOR_IMPLEMENTATION');
  const canRun = !reviewOf && task?.state === 'READY_FOR_REVIEW';
  if (!canRun && !canSend) return null;

  const { actions = [], Editor, projectDir } = data;
  const { SplitButton, ConfirmDialog } = ui;
  const FaCog = icons?.Fa?.FaCog;
  const close = () => {
    setDraft(null);
    setPending(null);
    setError('');
  };
  const submit = async (action, ...args) => {
    setBusy(true);
    setError('');
    try {
      const result = await executeExtensionAction(action, ...args);
      if (!result || result.error) setError(result?.error || 'Review action failed.');
      else close();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  if (canSend) {
    const severities = ['Critical', 'High', 'Medium', 'Low'];
    const counts = reviewOf.severityCounts ?? {};
    const cumulative = (severity) =>
      severities.slice(0, severities.indexOf(severity) + 1).reduce((sum, item) => sum + (counts[item] ?? 0), 0);
    const send = (filter) => {
      close();
      return submit('send-findings', filter);
    };
    const menu = severities.map((severity) => ({
      id: severity,
      label: `${severity} and above (${cumulative(severity)})`,
      disabled: cumulative(severity) === 0,
      onClick: () => send(severity),
    }));
    return (
      <>
        <SplitButton
          size="xs"
          variant="outline"
          className="whitespace-nowrap"
          onClick={() => send('all')}
          actions={menu}
          menuLabel="Filter findings"
          disabled={busy}
        >
          Send findings
        </SplitButton>
        {error && (
          <span role="alert" className="text-error text-xs">
            {error}
          </span>
        )}
      </>
    );
  }
  const run = () => submit('run');
  const save = () =>
    submit('save', {
      defaultAction: draft.defaultAction,
      actions: draft.actions,
    });
  const configure = () => {
    close();
    setDraft({
      projectDir: data.projectDir,
      defaultAction: data.defaultAction,
      actions: data.actions ?? [],
      agentProfiles: data.agentProfiles ?? [],
      defaultPrompt: data.defaultPrompt ?? '',
      configError: data.configError,
    });
    if (data.configError) setError(data.configError);
  };
  const confirmCommand = () => {
    const { index, prompt } = pending;
    close();
    return submit('run', index, prompt);
  };
  const menu = actions.map(({ label, prompt }, index) => ({
    id: String(index),
    label,
    onClick: () => {
      close();
      if (prompt.startsWith('/') && !prompt.startsWith('/skill:')) setPending({ index, prompt, label });
      else return submit('run', index, prompt);
    },
  }));
  menu.push({ id: 'configure', label: 'Configure', icon: FaCog ? <FaCog className="size-3.5" /> : undefined, onClick: configure });
  return (
    <>
      <SplitButton size="xs" variant="outline" className="whitespace-nowrap" onClick={run} actions={menu} menuLabel="Configure" disabled={busy}>
        Run review
      </SplitButton>
      {draft && (
        <ConfirmDialog
          title="Configure review"
          width={680}
          contentClass="max-h-[70vh] overflow-y-auto"
          onCancel={close}
          onConfirm={save}
          confirmButtonText="Save"
          disabled={busy || !!data.configError}
          enableFocusTrap={false}
        >
          <Editor ui={ui} icons={icons} config={draft} updateConfig={setDraft} models={models} providers={providers} />
          {error && (
            <p role="alert" className="text-error text-xs mt-2">
              {error}
            </p>
          )}
        </ConfirmDialog>
      )}
      {pending && (
        <ConfirmDialog title={pending.label} onCancel={close} onConfirm={confirmCommand} confirmButtonText="Run command">
          <code>{pending.prompt}</code>
          <p className="mt-2 text-sm">Only run commands you trust. Project commands can execute code or change files.</p>
          <p className="text-xs text-text-secondary">{task.worktree?.path ?? projectDir}</p>
        </ConfirmDialog>
      )}
      {!draft && error && (
        <span role="alert" className="text-error text-xs">
          {error}
        </span>
      )}
    </>
  );
};
