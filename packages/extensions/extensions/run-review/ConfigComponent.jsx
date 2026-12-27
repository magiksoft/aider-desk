({ config, ui, icons, updateConfig, models, providers }) => {
  if (!config) return null;
  const {
    defaultAction = { agentProfileId: 'reviewer', modelId: '', prompt: '' },
    actions = [],
    agentProfiles = [],
    defaultPrompt = '',
    projectDir,
  } = config;
  const { Button, IconButton, Input, ModelSelector, Select, TextArea } = ui;
  const FiPlus = icons?.Fi?.FiPlus;
  const FiRotateCcw = icons?.Fi?.FiRotateCcw;
  const FiTrash2 = icons?.Fi?.FiTrash2;
  const FiX = icons?.Fi?.FiX;
  const HiChevronUp = icons?.Hi?.HiChevronUp;
  const HiChevronDown = icons?.Hi?.HiChevronDown;
  const chevron = (
    <span aria-hidden="true" className="flex flex-col items-center justify-center text-text-muted shrink-0">
      {HiChevronUp ? <HiChevronUp className="size-2.5" /> : null}
      {HiChevronDown ? <HiChevronDown className="size-2.5 -mt-1" /> : null}
    </span>
  );

  if (config.configError) return <p role="alert">{config.configError}</p>;
  if (!projectDir) {
    return <p className="text-xs text-text-secondary">Open a project and use the Run review menu to configure project-level review settings and actions.</p>;
  }

  const enabledProviders = (providers ?? []).filter((provider) => !provider.disabled);
  const enabledProviderIds = new Set(enabledProviders.map((provider) => provider.id));
  const enabledModels = (models ?? []).filter((model) => enabledProviderIds.has(model.providerId));

  const baseProfileOptions = agentProfiles.map((profile) => ({
    value: profile.id,
    label: profile.name || profile.id,
  }));
  const defaultProfileOptions =
    defaultAction.agentProfileId && !baseProfileOptions.some((option) => option.value === defaultAction.agentProfileId)
      ? [...baseProfileOptions, { value: defaultAction.agentProfileId, label: defaultAction.agentProfileId }]
      : baseProfileOptions;

  const defaultProfileName =
    defaultProfileOptions.find((option) => option.value === defaultAction.agentProfileId)?.label || defaultAction.agentProfileId || 'Reviewer';

  const getCustomProfileOptions = (selectedId) => {
    const options = [{ value: '', label: `Default (${defaultProfileName})` }, ...baseProfileOptions];
    if (selectedId && !options.some((option) => option.value === selectedId)) {
      options.push({ value: selectedId, label: selectedId });
    }
    return options;
  };

  const updateDefaultAction = (patch) => {
    updateConfig({ ...config, defaultAction: { ...defaultAction, ...patch } });
  };

  const updateCustomAction = (index, patch) => {
    updateConfig({
      ...config,
      actions: actions.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)),
    });
  };

  const handleAddAction = () => {
    updateConfig({
      ...config,
      actions: [...actions, { label: '', agentProfileId: '', modelId: '', prompt: '' }],
    });
  };

  const handleRemoveAction = (index) => {
    updateConfig({
      ...config,
      actions: actions.filter((_, i) => i !== index),
    });
  };

  const renderModelField = (modelId, placeholder, onChange, onClear, testId) => {
    const selector = (
      <ModelSelector
        includeEngineOnly
        className={modelId ? 'w-full text-xs' : 'h-full w-full cursor-pointer'}
        selectedModelId={modelId || null}
        onChange={(model) => onChange(model ? `${model.providerId}/${model.id}` : '')}
        models={enabledModels}
        providers={enabledProviders}
        labelOnNull={placeholder}
        skipPreferredModelsUpdate
        usePortal
      />
    );
    return (
      <div className="flex flex-col gap-1 min-w-0">
        <label className="block text-sm font-medium text-text-primary">
          <span className="text-2xs font-medium text-text-secondary">Model</span>
        </label>
        <div className="relative flex items-center gap-1 min-w-0 min-h-[28px] bg-bg-secondary-light border-2 border-border-default rounded pl-2 pr-1 py-1 focus-within:outline-none focus-within:border-border-light">
          {modelId ? (
            <>
              <div className="flex-1 min-w-0">{selector}</div>
              <IconButton
                icon={FiX ? <FiX className="size-3.5" /> : <span className="text-xs leading-none">×</span>}
                onClick={onClear}
                tooltip="Clear model"
                className="shrink-0 p-0.5 hover:text-text-primary"
                data-testid={testId}
              />
            </>
          ) : (
            <>
              <span className="flex-1 min-w-0 truncate text-xs text-text-muted">{placeholder}</span>
              {chevron}
              <div className="absolute inset-0 flex opacity-0">{selector}</div>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4 text-xs text-text-secondary">
      <p className="font-mono text-2xs text-text-muted break-all">{projectDir}</p>

      <section className="flex flex-col gap-2.5 rounded-md border border-border-default bg-bg-secondary p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-text-primary">Run review</span>
            <span className="rounded bg-bg-tertiary px-1.5 py-0.5 text-2xs text-text-secondary">Default</span>
          </div>
          {defaultPrompt && defaultAction.prompt !== defaultPrompt && (
            <IconButton
              icon={FiRotateCcw ? <FiRotateCcw className="size-3.5" /> : <span className="text-2xs">Reset</span>}
              onClick={() => updateDefaultAction({ prompt: defaultPrompt })}
              tooltip="Reset prompt to default"
              className="p-0.5 hover:text-text-primary"
              data-testid="reset-default-prompt"
            />
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="flex flex-col gap-1 min-w-0">
            <Select
              label={<span className="text-2xs font-medium text-text-secondary">Agent profile</span>}
              options={defaultProfileOptions}
              value={defaultAction.agentProfileId}
              onChange={(value) => updateDefaultAction({ agentProfileId: value })}
              size="sm"
            />
          </div>
          {renderModelField(
            defaultAction.modelId,
            'Profile or task model',
            (modelId) => updateDefaultAction({ modelId }),
            () => updateDefaultAction({ modelId: '' }),
            'clear-default-model',
          )}
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-2xs font-medium text-text-secondary">Prompt or command</label>
          <TextArea
            rows={3}
            value={defaultAction.prompt}
            placeholder="Review instructions, /skill:<name>, or /command"
            aria-label="Default review prompt"
            onChange={(e) => updateDefaultAction({ prompt: e.target.value })}
            maxLength={4000}
          />
        </div>
      </section>

      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-text-primary">Custom actions</span>
          <Button size="xs" variant="outline" onClick={handleAddAction} disabled={actions.length >= 20}>
            <span className="inline-flex items-center gap-1">
              {FiPlus && <FiPlus className="size-3" />}
              Add action
            </span>
          </Button>
        </div>

        {actions.length === 0 && (
          <p className="text-text-muted">No custom actions configured. Add focused review prompts, /skill:&lt;name&gt;, or /commands.</p>
        )}

        {actions.map((item, index) => (
          <section className="flex flex-col gap-2.5 rounded-md border border-border-default bg-bg-secondary p-3" key={index}>
            <div className="flex items-center gap-2">
              <Input
                size="sm"
                wrapperClassName="flex-1"
                value={item.label}
                placeholder="Action label (e.g. Test coverage)"
                aria-label="Action label"
                onChange={(e) => updateCustomAction(index, { label: e.target.value })}
                maxLength={64}
              />
              <IconButton
                icon={FiTrash2 ? <FiTrash2 className="size-4" /> : <span className="text-xs">×</span>}
                onClick={() => handleRemoveAction(index)}
                tooltip="Remove action"
                className="shrink-0 rounded-md p-1.5 hover:bg-bg-tertiary hover:text-error"
                data-testid={`remove-action-${index}`}
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1 min-w-0">
                <Select
                  label={<span className="text-2xs font-medium text-text-secondary">Agent profile</span>}
                  options={getCustomProfileOptions(item.agentProfileId)}
                  value={item.agentProfileId || ''}
                  onChange={(value) => updateCustomAction(index, { agentProfileId: value })}
                  size="sm"
                />
              </div>
              {renderModelField(
                item.modelId || '',
                'Default model',
                (modelId) => updateCustomAction(index, { modelId }),
                () => updateCustomAction(index, { modelId: '' }),
                `clear-action-model-${index}`,
              )}
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-2xs font-medium text-text-secondary">Prompt or command</label>
              <TextArea
                rows={2}
                value={item.prompt}
                placeholder="Review instructions, /skill:<name>, or /command"
                aria-label="Action prompt"
                onChange={(e) => updateCustomAction(index, { prompt: e.target.value })}
                maxLength={4000}
              />
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};
