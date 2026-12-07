import type { MonthlyTask, StaffMember } from '../types/operations';
import {
  type AppLanguage,
  getLocaleForLanguage,
} from '../i18n/translations';
import {
  formatJobDisplayLabel,
  getTaskNoteCount,
  isTaskResultOk,
  normalizeTeamName,
} from './allSheetConstants';

export function normalizePhoneForDial(raw?: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const hasLeadingPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  return hasLeadingPlus ? `+${digits}` : digits;
}

export function getWhatsAppDigits(raw?: string): string {
  if (!raw) return '';
  return raw.replace(/\D/g, '');
}

export function hasValidTechPhone(raw?: string): boolean {
  return getWhatsAppDigits(raw).length >= 6;
}

export function buildWhatsAppTaskUrl(
  phone: string | undefined,
  message: string
): string | null {
  const digits = getWhatsAppDigits(phone);
  if (digits.length < 6) return null;
  const safeUrl = `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
  return safeUrl.startsWith('https://wa.me/') ? safeUrl : null;
}

export function buildSmsTaskUrl(phone: string | undefined, message: string): string | null {
  const dialPhone = normalizePhoneForDial(phone);
  if (getWhatsAppDigits(dialPhone).length < 6) return null;
  const safeUrl = `sms:${dialPhone}?body=${encodeURIComponent(message)}`;
  return safeUrl.startsWith('sms:') ? safeUrl : null;
}

function getFirstName(fullName?: string): string {
  const clean = (fullName ?? '').trim();
  if (!clean) return '';
  return clean.split(/\s+/)[0] ?? '';
}

function formatJobWithQty(task: MonthlyTask, lang: AppLanguage): string {
  const label = formatJobDisplayLabel(task.category, lang);
  const qty = getTaskNoteCount(task);
  return qty > 1 ? `${label} (×${qty})` : label;
}

export function formatMonthlyTaskDispatchMessage(
  task: MonthlyTask,
  technician: StaffMember | undefined,
  lang: AppLanguage
): string {
  const isOk = isTaskResultOk(task);
  const bts = task.title.trim().toUpperCase();
  const location = normalizeTeamName(task.teamName ?? '');
  const siteLine = location ? `*${bts}* (${location})` : `*${bts}*`;
  const jobText = formatJobWithQty(task, lang);
  const remark = task.reason?.trim() ?? '';
  const firstName = getFirstName(technician?.name);

  if (lang === 'pt') {
    const lines = [
      firstName ? `Olá ${firstName},` : 'Olá,',
      '',
      '*Tarefa de Manutenção Mensal*',
      `BTS: ${siteLine}`,
      `Tarefa: ${jobText}`,
      `Estado: ${isOk ? 'Concluído (OK)' : 'Pendente (NOK)'}`,
    ];
    if (remark) {
      lines.push(`Nota: ${remark}`);
    }
    if (!isOk) {
      lines.push('', 'Por favor, confirme após a conclusão.');
    }
    return lines.join('\n');
  }

  const lines = [
    firstName ? `Hello ${firstName},` : 'Hello,',
    '',
    '*Monthly Maintenance Task*',
    `BTS: ${siteLine}`,
    `Task: ${jobText}`,
    `Status: ${isOk ? 'Completed (OK)' : 'Pending (NOK)'}`,
  ];
  if (remark) {
    lines.push(`Note: ${remark}`);
  }
  if (!isOk) {
    lines.push('', 'Please confirm once completed.');
  }
  return lines.join('\n');
}

export function formatDispatchTimestamp(iso?: string, lang: AppLanguage = 'en'): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(getLocaleForLanguage(lang), {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatStaffNokSummaryMessage(
  technician: StaffMember,
  nokTasks: MonthlyTask[],
  lang: AppLanguage
): string {
  const firstName = getFirstName(technician.name);
  const greeting =
    lang === 'pt'
      ? firstName
        ? `Olá ${firstName},`
        : 'Olá,'
      : firstName
        ? `Hello ${firstName},`
        : 'Hello,';

  const byBts = new Map<
    string,
    { loc: string; items: { label: string; remark: string }[] }
  >();
  const distinctLocs = new Set<string>();

  for (const t of nokTasks) {
    const bts = t.title.trim().toUpperCase();
    const loc = normalizeTeamName(t.teamName ?? '');
    if (loc) distinctLocs.add(loc);
    const label = formatJobWithQty(t, lang);
    const remark = t.reason?.trim() ?? '';
    const entry = byBts.get(bts);
    if (entry) {
      if (!entry.loc && loc) entry.loc = loc;
      entry.items.push({ label, remark });
    } else {
      byBts.set(bts, { loc, items: [{ label, remark }] });
    }
  }

  const sites = Array.from(byBts.entries()).sort((a, b) => a[0].localeCompare(b[0]));

  // Single-site checklist format (clean numbered list)
  if (sites.length === 1) {
    const [bts, info] = sites[0];
    const siteLabel = info.loc ? `${bts} (${info.loc})` : bts;
    const title =
      lang === 'pt'
        ? `*Manutenção Pendente — ${siteLabel}*`
        : `*Pending Maintenance — ${siteLabel}*`;
    const closing =
      lang === 'pt'
        ? 'Por favor, confirme após a conclusão.'
        : 'Please confirm once completed.';

    const sortedItems = [...info.items].sort((a, b) => a.label.localeCompare(b.label));
    const lines = [greeting, '', title];
    sortedItems.forEach((item, idx) => {
      lines.push(
        item.remark
          ? `${idx + 1}. ${item.label} — ${item.remark}`
          : `${idx + 1}. ${item.label}`
      );
    });
    lines.push('', closing);
    return lines.join('\n');
  }

  // Multi-site summary format (omit repeated location per row when all sites share one location)
  const sharedLoc = distinctLocs.size === 1 ? Array.from(distinctLocs)[0] : '';
  const taskWord =
    lang === 'pt'
      ? nokTasks.length === 1
        ? 'tarefa'
        : 'tarefas'
      : nokTasks.length === 1
        ? 'task'
        : 'tasks';
  const summaryParts = [
    sharedLoc,
    `${sites.length} BTS`,
    `${nokTasks.length} ${taskWord}`,
  ].filter(Boolean);

  const title =
    lang === 'pt' ? '*Manutenção Mensal Pendente*' : '*Pending Monthly Maintenance*';
  const closing =
    lang === 'pt'
      ? 'Por favor, atualize após a conclusão.'
      : 'Please update once completed.';

  const headerLines = [greeting, '', title, summaryParts.join(' · '), ''];
  const lines = [...headerLines];
  let charCount = headerLines.join('\n').length + closing.length + 2;
  let includedSites = 0;

  for (const [bts, info] of sites) {
    const jobList = info.items
      .map((i) => i.label)
      .sort((a, b) => a.localeCompare(b))
      .join(', ');
    const siteTag = !sharedLoc && info.loc ? `*${bts}* (${info.loc})` : `*${bts}*`;
    const line = `• ${siteTag}: ${jobList}`;
    if (charCount + line.length + 50 > 1550 && includedSites > 0) {
      const remaining = sites.length - includedSites;
      lines.push(
        lang === 'pt'
          ? `… +${remaining} site(s) BTS pendente(s).`
          : `… +${remaining} more pending BTS site(s).`
      );
      break;
    }
    lines.push(line);
    charCount += line.length + 1;
    includedSites += 1;
  }

  lines.push('', closing);
  return lines.join('\n');
}

