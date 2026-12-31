({ config, updateConfig, ui }) => {
  const { Input, Checkbox } = ui;
  const changeExecutable = (event) =>
    updateConfig({ ...config, executable: event.target.value });
  const changeBridge = (checked) =>
    updateConfig({ ...config, bridgeTools: checked });
  return (
    <div className="flex flex-col gap-4">
      <Input
        label="Antigravity CLI executable"
        value={config?.executable || ""}
        placeholder="agy"
        onChange={changeExecutable}
      />
      <p className="text-xs text-text-secondary">
        Sign in with agy acp --login, then refresh the model library.
        Antigravity executes native tools. Only actions it submits for approval
        can be gated by AiderDesk.
      </p>
      <Checkbox
        label="Share enabled AiderDesk tools via MCP"
        checked={config?.bridgeTools ?? false}
        onChange={changeBridge}
      />
    </div>
  );
};
