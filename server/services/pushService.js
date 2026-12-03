import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const webpush = require('web-push');

let vapidConfiguredFor = '';

function readVapidConfig(env = process.env) {
  const publicKey = String(env.VAPID_PUBLIC_KEY || env.VITE_VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(env.VAPID_PRIVATE_KEY || '').trim();
  const subject = String(env.VAPID_SUBJECT || 'mailto:support@ivconnect.app').trim();
  return { publicKey, privateKey, subject };
}

function ensureVapidConfigured(env = process.env) {
  const { publicKey, privateKey, subject } = readVapidConfig(env);
  if (!publicKey || !privateKey) return false;
  const fingerprint = `${subject}|${publicKey}|${privateKey}`;
  if (vapidConfiguredFor !== fingerprint) {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfiguredFor = fingerprint;
  }
  return true;
}

export function getVapidPublicKey(env = process.env) {
  return readVapidConfig(env).publicKey;
}

export function isPushConfigured(env = process.env) {
  const { publicKey, privateKey } = readVapidConfig(env);
  return Boolean(publicKey && privateKey);
}

export async function saveSubscription(sb, { userId, role, subscription, userAgent = '' }) {
  const endpoint = String(subscription?.endpoint || '').trim();
  const p256dh = String(subscription?.keys?.p256dh || '').trim();
  const auth = String(subscription?.keys?.auth || '').trim();

  if (!endpoint || !p256dh || !auth) {
    const err = new Error('Invalid push subscription payload.');
    err.statusCode = 400;
    throw err;
  }

  const { data, error } = await sb
    .from('push_subscriptions')
    .upsert(
      {
        user_id: userId,
        role: String(role || 'student').toLowerCase(),
        endpoint,
        p256dh,
        auth,
        user_agent: String(userAgent || '').slice(0, 300) || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'endpoint' }
    )
    .select('id, endpoint, updated_at')
    .single();

  if (error) throw error;
  return data;
}

export async function removeSubscription(sb, { userId, endpoint }) {
  const cleanEndpoint = String(endpoint || '').trim();
  if (!cleanEndpoint) return;
  await sb
    .from('push_subscriptions')
    .delete()
    .eq('user_id', userId)
    .eq('endpoint', cleanEndpoint);
}

async function deliverToRows(sb, rows, buildPayload, options = {}) {
  if (!ensureVapidConfigured()) {
    return { sent: 0, failed: 0, removed: 0, totalTargets: (rows || []).length, configured: false };
  }
  let sent = 0;
  let failed = 0;
  const staleIds = [];
  const urgency = options.urgency || 'normal';
  const ttl = Number.isFinite(options.ttl) ? options.ttl : 86400;

  await Promise.all(
    (rows || []).map(async (row) => {
      try {
        const payloadObj = typeof buildPayload === 'function' ? buildPayload(row) : buildPayload;
        await webpush.sendNotification(
          {
            endpoint: row.endpoint,
            keys: { p256dh: row.p256dh, auth: row.auth },
          },
          JSON.stringify(payloadObj),
          {
            TTL: ttl,
            urgency,
          }
        );
        sent++;
      } catch (err) {
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          staleIds.push(row.id);
        } else {
          failed++;
          console.warn(
            `[WebPush Delivery Error] user=${row.user_id || 'unknown'} status=${err?.statusCode || 'ERR'}:`,
            err?.message || err
          );
        }
      }
    })
  );

  if (staleIds.length > 0 && sb) {
    await sb.from('push_subscriptions').delete().in('id', staleIds).catch(() => {});
  }

  return {
    sent,
    failed,
    removed: staleIds.length,
    totalTargets: (rows || []).length,
    configured: true,
  };
}

function resolveNotificationUrlForRole(role) {
  const clean = String(role || 'student').toLowerCase();
  if (clean === 'coordinator') return '/coordinator/announcements';
  if (clean === 'admin') return '/admin/dashboard';
  return '/student/announcements';
}

export async function sendBroadcastAnnouncementPush(sb, announcement) {
  if (!sb || !isPushConfigured()) {
    return { sent: 0, failed: 0, removed: 0, totalTargets: 0, configured: false };
  }

  let query = sb
    .from('push_subscriptions')
    .select('id, user_id, role, endpoint, p256dh, auth');

  if (announcement?.visitId) {
    const { data: enrollments } = await sb
      .from('visit_enrollments')
      .select('student_id')
      .eq('visit_id', announcement.visitId)
      .eq('status', 'approved');
    const studentIds = (enrollments || []).map((e) => e.student_id).filter(Boolean);
    if (studentIds.length > 0) {
      query = query.or(`role.in.(coordinator,admin),user_id.in.(${studentIds.join(',')})`);
    } else {
      query = query.in('role', ['coordinator', 'admin']);
    }
  }

  const { data: rows, error } = await query;
  if (error) {
    console.warn('[WebPush Query Error]:', error.message);
    return { sent: 0, failed: 0, removed: 0, totalTargets: 0, configured: true };
  }
  if (!rows || rows.length === 0) {
    return { sent: 0, failed: 0, removed: 0, totalTargets: 0, configured: true };
  }

  const isUrgent = String(announcement?.category || '').toLowerCase() === 'urgent';
  const prefix = isUrgent ? 'URGENT: ' : '';
  const bodyText = announcement?.locationName
    ? `${String(announcement?.content || '').slice(0, 140)} — ${announcement.locationName}`
    : String(announcement?.content || '').slice(0, 180);

  return deliverToRows(
    sb,
    rows,
    (row) => ({
      title: `${prefix}${announcement?.title || 'IV Connect Update'}`,
      body: bodyText,
      category: announcement?.category || 'general',
      playSound: announcement?.playSound !== false,
      tag: `announcement-${announcement?.id || Date.now()}`,
      url: resolveNotificationUrlForRole(row.role),
    }),
    { urgency: isUrgent ? 'high' : 'normal', ttl: 86400 }
  );
}

export async function sendTestPushToUser(sb, userId) {
  if (!sb || !isPushConfigured()) {
    return { sent: 0, failed: 0, removed: 0, totalTargets: 0, configured: false };
  }
  const { data: rows, error } = await sb
    .from('push_subscriptions')
    .select('id, user_id, role, endpoint, p256dh, auth')
    .eq('user_id', userId);
  if (error || !rows || rows.length === 0) {
    return { sent: 0, failed: 0, removed: 0, totalTargets: 0, configured: true };
  }

  return deliverToRows(
    sb,
    rows,
    (row) => ({
      title: 'IV Connect Alerts Active',
      body: 'You will receive bus departure and coordinator notices here.',
      category: 'info',
      tag: `test-${userId}`,
      url: resolveNotificationUrlForRole(row.role),
    }),
    { urgency: 'high', ttl: 3600 }
  );
}
