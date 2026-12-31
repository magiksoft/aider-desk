({ agentProfile, data, ui }) => {
  const formatResetTime = (timestamp) => {
    if (!timestamp) return null;
    const date = new Date(timestamp);
    return date.toLocaleString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  if (agentProfile?.provider !== 'antigravity-acp') {
    return null;
  }

  const groups = Array.isArray(data?.groups) ? data.groups : [];
  const hasData = groups.some((group) => group.fiveHour || group.weekly);

  const renderWindow = (label, usageWindow, withRemaining) => (
    <ui.Tooltip content={usageWindow.resetTime ? `Resets at ${formatResetTime(usageWindow.resetTime)}` : ''}>
      <span>
        {label}: {Math.round(usageWindow.fraction * 100)}%
        {withRemaining ? ' remaining' : ''}
      </span>
    </ui.Tooltip>
  );

  if (!hasData) {
    return (
      <div className="flex items-center gap-2 pt-1 justify-end w-full">
        <span>Usage unavailable</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1 pt-1 items-end w-full">
      {groups.map((group) => (
        <div key={group.name} className="flex items-center justify-between w-full">
          <ui.Tooltip content={group.name}>
            <span className="text-text-secondary">{group.name}</span>
          </ui.Tooltip>
          <div className="flex items-center gap-2">
            {group.fiveHour && renderWindow('5 Hours', group.fiveHour, false)}
            {group.fiveHour && group.weekly && <span>·</span>}
            {group.weekly && renderWindow('Weekly', group.weekly, true)}
          </div>
        </div>
      ))}
    </div>
  );
}
