export const calculateDueAt = (startedAt, slaMinutes) => new Date(new Date(startedAt).getTime() + Number(slaMinutes) * 60000);

export const getSlaMetrics = (ticket, now = new Date(), dueSoonMinutes = 60) => {
  const start = new Date(ticket.slaStartedAt);
  const due = new Date(ticket.dueAt);
  const end = ticket.resolvedAt ? new Date(ticket.resolvedAt) : now;
  const remainingMinutes = Math.ceil((due - end) / 60000);
  const elapsedMinutes = Math.max(0, Math.floor((end - start) / 60000));
  const resolvedWithinSla = ticket.resolvedAt ? new Date(ticket.resolvedAt) <= due : null;
  let slaStatus;
  if (ticket.resolvedAt) slaStatus = resolvedWithinSla ? "met" : "missed";
  else if (remainingMinutes < 0) slaStatus = "breached";
  else if (remainingMinutes <= dueSoonMinutes) slaStatus = "due_soon";
  else slaStatus = "remaining";
  return {
    slaStatus,
    remainingMinutes: ticket.resolvedAt ? 0 : Math.max(0, remainingMinutes),
    elapsedMinutes,
    progressPercent: Math.min(100, Math.round((elapsedMinutes / Math.max(1, ticket.slaMinutes)) * 100)),
    isSlaBreached: slaStatus === "breached" || slaStatus === "missed",
    resolvedWithinSla,
  };
};

export const cleanText = (value) => String(value ?? "").replace(/[<>]/g, "").trim();
export const csvValue = (value) => {
  let text = value == null ? "" : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
};
