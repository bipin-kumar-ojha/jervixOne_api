// /services/mail.service.js
import sgMail from "@sendgrid/mail";
import nodemailer from "nodemailer";
import dotenv from "dotenv";

dotenv.config({ quiet: true });

const getSendgridKey = () => process.env.SENDGRID_API_KEY;
let configuredSendgridKey;
let smtpTransporter;

const ensureSendgridApiKey = () => {
  const key = getSendgridKey();
  if (!key) {
    throw new Error("SENDGRID_API_KEY is not configured");
  }
  if (configuredSendgridKey !== key) {
    sgMail.setApiKey(key);
    configuredSendgridKey = key;
  }
};

const hasSmtpConfig = () => {
  return Boolean(
    (process.env.SMTP_HOST || process.env.MAIL_HOST)
    && (process.env.SMTP_PORT || process.env.MAIL_PORT),
  );
};

const getSender = (fromName, from) => {
  if (from) {
    if (typeof from === "object" && from.email) {
      return {
        email: from.email,
        ...(from.name || fromName ? { name: from.name || fromName } : {}),
      };
    }

    if (typeof from === "string") {
      if (!fromName) return from;
      const emailMatch = from.match(/<([^>]+)>/);
      const email = emailMatch?.[1] || from;
      return { email, name: fromName };
    }
  }

  const envFrom = process.env.MAIL_FROM;

  if (!fromName) return envFrom;

  const emailMatch = envFrom?.match(/<([^>]+)>/);
  const email = emailMatch?.[1] || envFrom;

  return {
    email,
    name: fromName,
  };
};

const toSmtpFrom = (sender) => {
  if (sender && typeof sender === "object" && sender.email) {
    return sender.name ? { name: sender.name, address: sender.email } : sender.email;
  }
  return sender;
};

const getSmtpTransporter = () => {
  if (smtpTransporter) return smtpTransporter;

  const host = process.env.SMTP_HOST || process.env.MAIL_HOST;
  const port = Number.parseInt(process.env.SMTP_PORT || process.env.MAIL_PORT, 10);
  const user = process.env.SMTP_USER || process.env.MAIL_USER;
  const pass = process.env.SMTP_PASS || process.env.MAIL_PASS;
  const secureValue = process.env.SMTP_SECURE || process.env.MAIL_SECURE;
  const auth = user && pass
    ? {
      user,
      pass,
    }
    : undefined;

  smtpTransporter = nodemailer.createTransport({
    host,
    port,
    secure: secureValue
      ? secureValue === "true"
      : port === 465,
    auth,
    pool: true,
    maxConnections: 3,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });

  return smtpTransporter;
};

const getMailMessage = ({ to, subject, html, from, fromName, replyTo }) => ({
  to,
  from: getSender(fromName, from),
  replyTo: replyTo || "support@jervix.com",
  subject,
  html,
});

const sendWithSendGrid = async (message) => {
  ensureSendgridApiKey();

  const response = await sgMail.send(message);

  return response;
};

const sendWithSmtp = async (message) => {
  if (!hasSmtpConfig()) {
    throw new Error("SMTP_HOST/SMTP_PORT or MAIL_HOST/MAIL_PORT are not configured");
  }

  const response = await getSmtpTransporter().sendMail({
    ...message,
    from: toSmtpFrom(message.from),
  });

  return response;
};

export const sendEmail = async ({ to, subject, html, from, fromName, replyTo }) => {
  if (!from && !process.env.MAIL_FROM) {
    throw new Error("MAIL_FROM is not configured");
  }

  const message = getMailMessage({ to, subject, html, from, fromName, replyTo });

  try {
    return await sendWithSendGrid(message);
  } catch (sendgridError) {
    console.error("❌ SendGrid error:", sendgridError.response?.body || sendgridError.message);

    if (!hasSmtpConfig()) {
      throw sendgridError;
    }

    try {
      return await sendWithSmtp(message);
    } catch (smtpError) {
      console.error("❌ SMTP fallback error:", smtpError.response?.body || smtpError.message);
      throw smtpError;
    }
  }
};
