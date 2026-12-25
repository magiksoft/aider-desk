# Command Definition

Use a [single-file extension command](../assets/templates/show-title.ts.template) for direct actions. Use a Markdown custom command (`.aider-desk/commands/<name>.md`) instead for a prompt template that sends instructions to a model. Neither the slash prefix nor the extension itself guarantees no inference: the callback owns the entire action.

## Validate the draft without executing it

- Default-export a class with `static metadata` (`name`, `version`). Its synchronous `getCommands()` returns an array. Keep discovery free of work and side effects: it can run repeatedly with project context and no task.
- Use a distinct command name matching `^[a-z][a-z0-9_:-]*$`, preferably kebab-case. Write `show-title`, not `/show-title`. Supply a nonblank description. If provided, `arguments` must be an array. Validate inputs in the handler too.
- Every entry must include a function `execute`. The dispatcher awaits `command.execute(args, context, images)`; it does not display a return value. `onCommandExecuted` is a different event, not a way to implement a registered command.
- Get the task from the **execution** context, handle `null`, use `task.getTaskDir()` for the current checkout and `task.addLogMessage(level, message)` for chat. `context.log` is diagnostic only. Direct actions must not call prompt, agent or generation APIs.

## Try and troubleshoot

After review and approved installation, type `/show` and look for `/show-title`. If absent, do not send the text as a prompt. Check the extension is enabled in the intended project, the default export loads, and the registration above is valid. An extension can load while an invalid command is skipped. For “Command execute must be a function”, move the action into the returned object's `async execute` method and re-review the fix.

Offer a separate trial. Compare the output with the expected title in this task, then in a fresh task with a different worktree title. A stale title suggests a cached path, `process.cwd()` or a project-root read instead of `getTaskDir()`. A missing file or title should produce a useful message in the invoking task.

## CommandDefinition Interface

```typescript
interface CommandDefinition {
  name: string;           // Command name (without /)
  description: string;    // Shown in autocomplete
  arguments?: CommandArgument[];
  execute: (args: string[], context: ExtensionContext, images?: string[]) => Promise<void>;
}

interface CommandArgument {
  description: string;
  required?: boolean;
  options?: string[];     // Predefined options for autocomplete
}
```

## Simple Command Example

```typescript
const HELLO_COMMAND: CommandDefinition = {
  name: 'hello',
  description: 'Say hello',
  arguments: [
    { description: 'Name to greet', required: true }
  ],
  async execute(args: string[], context: ExtensionContext): Promise<void> {
    const taskContext = context.getTaskContext();
    if (!taskContext) {
      context.log('No task context', 'error');
      return;
    }

    const name = args[0] || 'World';
    taskContext.addLogMessage('info', `Hello, ${name}!`);
  }
};
```

## Command with Options

```typescript
const THEME_COMMAND: CommandDefinition = {
  name: 'theme',
  description: 'Switch the AiderDesk theme',
  arguments: [
    {
      description: 'Name of the theme to apply',
      required: true,
      options: ['dark', 'light', 'ocean', 'forest']
    }
  ],
  async execute(args: string[], context: ExtensionContext): Promise<void> {
    const taskContext = context.getTaskContext();
    const themeName = args[0];

    if (!themeName) {
      taskContext?.addLogMessage('warning', 'Usage: /theme <theme-name>');
      return;
    }

    await context.updateSettings({ theme: themeName });
    taskContext?.addLogMessage('info', `Theme changed to: ${themeName}`);
  }
};
```

## Command with Config

```typescript
// In extension class
private config: MyConfig;

async onLoad(context: ExtensionContext): Promise<void> {
  this.config = await loadConfig();
}

getCommands(_context: ExtensionContext): CommandDefinition[] {
  return [{
    name: 'my-setting',
    description: 'Get or set a value',
    arguments: [
      { description: 'Value to set (optional)', required: false }
    ],
    execute: async (args: string[], context: ExtensionContext) => {
      const taskContext = context.getTaskContext();
      const [value] = args;

      if (!value) {
        // Show current value
        taskContext?.addLogMessage('info', `Current: ${this.config.mySetting}`);
      } else {
        // Update value
        this.config.mySetting = value;
        await saveConfig(this.config);
        taskContext?.addLogMessage('info', `Updated to: ${value}`);
      }
    }
  }];
}
```

## Multi-Argument Commands

```typescript
const CONFIG_COMMAND: CommandDefinition = {
  name: 'config',
  description: 'Manage extension settings',
  arguments: [
    { description: 'Setting name', required: true },
    { description: 'Setting value', required: false }
  ],
  async execute(args: string[], context: ExtensionContext): Promise<void> {
    const taskContext = context.getTaskContext();
    const [setting, value] = args;

    if (!setting) {
      // Show all settings
      const config = await loadConfig();
      taskContext?.addLogMessage('info', `Settings:\n${JSON.stringify(config, null, 2)}`);
      return;
    }

    if (!value) {
      // Show specific setting
      const config = await loadConfig();
      taskContext?.addLogMessage('info', `${setting}: ${config[setting]}`);
      return;
    }

    // Update setting
    const config = await loadConfig();
    config[setting] = value;
    await saveConfig(config);
    taskContext?.addLogMessage('info', `${setting} updated to: ${value}`);
  }
};
```

## Error Handling

```typescript
execute: async (args: string[], context: ExtensionContext) => {
  const taskContext = context.getTaskContext();
  if (!taskContext) {
    context.log('No active task context', 'error');
    return;
  }

  try {
    // Command logic
  } catch (error) {
    taskContext.addLogMessage('error', `Command failed: ${error}`);
  }
}
```

## Registering Commands

```typescript
class MyExtension implements Extension {
  getCommands(_context: ExtensionContext): CommandDefinition[] {
    return [COMMAND_1, COMMAND_2];
  }
}
```
