import { markSlaBreaches } from "../services/supportTicket.service.js";
let timer;
export const startSupportSlaJob = () => {
  if (process.env.SUPPORT_SLA_JOB_ENABLED === "false" || timer) return;
  const interval = Math.max(60000, Number(process.env.SUPPORT_SLA_JOB_INTERVAL_MS || 300000));
  timer = setInterval(() => markSlaBreaches().catch((error) => console.error("Support SLA job failed:", error)), interval);
  timer.unref();
};
export const stopSupportSlaJob = () => { if (timer) clearInterval(timer); timer = undefined; };
