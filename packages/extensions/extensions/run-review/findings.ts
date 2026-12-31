import type { ContextMessage } from '@aiderdesk/extensions';

export type Severity = 'Critical' | 'High' | 'Medium' | 'Low';

export type SeverityFilter = Severity | 'all';

export const SEVERITIES: readonly Severity[] = ['Critical', 'High', 'Medium', 'Low'];

const severityTag = /\[\s*(critical|high|medium|low)\s*\]/i;

const reportText = (message: ContextMessage): string => {
  if (message.role !== 'assistant') return '';
  return typeof message.content === 'string'
    ? message.content
    : message.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n');
};

export const lastReport = (messages: ContextMessage[]): string => {
  for (let index = messages.length - 1; index >= 0; index--) {
    const content = reportText(messages[index]).trim();
    if (content) return content;
  }
  return '';
};

export interface Finding {
  severity: Severity;
  text: string;
}

export const extractFindings = (report: string): Finding[] => {
  const findings: Finding[] = [];
  let current: Finding | null = null;
  for (const line of report.split('\n')) {
    const match = severityTag.exec(line);
    if (match) {
      if (current) findings.push(current);
      const normalized = SEVERITIES.find((severity) => severity.toLowerCase() === match[1].toLowerCase());
      current = { severity: normalized as Severity, text: line };
    } else if (current && line.trim() && !line.trimStart().startsWith('#')) {
      current.text += `\n${line}`;
    }
  }
  if (current) findings.push(current);
  return findings;
};

export const severityCounts = (report: string): Partial<Record<Severity, number>> => {
  const counts: Partial<Record<Severity, number>> = {};
  for (const { severity } of extractFindings(report)) {
    counts[severity] = (counts[severity] ?? 0) + 1;
  }
  return counts;
};

export const filterFindings = (findings: Finding[], filter: SeverityFilter): Finding[] =>
  filter === 'all' ? findings : findings.filter((finding) => SEVERITIES.indexOf(finding.severity) <= SEVERITIES.indexOf(filter));
