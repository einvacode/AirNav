import { db } from './db.js';

function getNotifySettings() {
  const rows = db.prepare("SELECT key, value FROM app_settings WHERE key LIKE 'notify_%' OR key LIKE 'telegram_%' OR key LIKE 'webhook_%'").all();
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export function getPublicNotifySettings() {
  const s = getNotifySettings();
  const mask = (v) => (!v ? '' : v.length <= 10 ? '****' : `${v.slice(0, 6)}...${v.slice(-4)}`);
  return {
    notify_enabled: s.notify_enabled === '1' || s.notify_enabled === 'true',
    telegram_has_token: Boolean(s.telegram_bot_token),
    telegram_token_preview: mask(s.telegram_bot_token || ''),
    telegram_chat_id: s.telegram_chat_id || '',
    webhook_url: s.webhook_url || '',
    notify_on_fault: s.notify_on_fault !== '0',
    notify_on_ticket: s.notify_on_ticket !== '0',
    notify_on_rts: s.notify_on_rts === '1' || s.notify_on_rts === 'true',
    notify_on_notam: s.notify_on_notam !== '0',
  };
}

/**
 * Send non-blocking operational alert to Telegram Bot and/or WhatsApp/Webhook Gateway.
 * Never throws when called with fire-and-forget; returns delivery report when awaited (e.g. Test button).
 */
export async function sendOperationalAlert({ event = 'ALERT', severity = 'INFO', branchCode = 'HQ', title, detail = '', force = false }) {
  const s = getNotifySettings();
  const enabled = s.notify_enabled === '1' || s.notify_enabled === 'true';
  if (!force && !enabled) return { sent: false, reason: 'disabled' };

  if (!force) {
    if (event === 'FAULT' && s.notify_on_fault === '0') return { sent: false, reason: 'event_disabled' };
    if (event === 'TICKET' && s.notify_on_ticket === '0') return { sent: false, reason: 'event_disabled' };
    if (event === 'RTS' && s.notify_on_rts !== '1' && s.notify_on_rts !== 'true') return { sent: false, reason: 'event_disabled' };
    if (event === 'NOTAM' && s.notify_on_notam === '0') return { sent: false, reason: 'event_disabled' };
  }

  const icon = severity === 'CRITICAL' ? '🚨' : severity === 'WARNING' ? '⚠️' : '✅';
  const ts = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
  const textMsg = `${icon} [SIPAL AirNav • ${branchCode}]\n${title}${detail ? `\n${detail}` : ''}\n🕒 ${ts} WIB`;

  const results = { telegram: null, webhook: null };

  // 1. Telegram Bot API
  if (s.telegram_bot_token && s.telegram_chat_id) {
    try {
      const r = await fetch(`https://api.telegram.org/bot${encodeURIComponent(s.telegram_bot_token)}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: s.telegram_chat_id, text: textMsg }),
        signal: AbortSignal.timeout(10_000),
      });
      const data = await r.json().catch(() => ({}));
      results.telegram = r.ok ? { ok: true } : { ok: false, error: data.description || `HTTP ${r.status}` };
    } catch (err) {
      results.telegram = { ok: false, error: err.message };
    }
  }

  // 2. Generic Webhook (WhatsApp Gateway Fonnte/WAHA/Wablas, n8n, Slack, Teams)
  if (s.webhook_url) {
    try {
      const r = await fetch(s.webhook_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          app: 'SIPAL-AirNav',
          event,
          severity,
          branch: branchCode,
          title,
          detail,
          message: textMsg,
          text: textMsg,
          timestamp: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(10_000),
      });
      results.webhook = r.ok ? { ok: true, status: r.status } : { ok: false, error: `HTTP ${r.status}` };
    } catch (err) {
      results.webhook = { ok: false, error: err.message };
    }
  }

  return { sent: Boolean(results.telegram?.ok || results.webhook?.ok), results };
}

export function dispatchAlertAsync(payload) {
  setImmediate(() => {
    sendOperationalAlert(payload).catch(() => {});
  });
}
