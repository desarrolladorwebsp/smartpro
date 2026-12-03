import type { AdminSessionRole } from "../auth";
import { isHostingReminderId, listHostingReminders, markHostingRemindersRead } from "../hosting/reminders";
import { isCollectionAlertId, listCollectionAlerts, markCollectionAlertsRead } from "../sales/collection-alerts";
import { countUnreadAdminNotifications, listAdminNotifications, markAdminNotificationRead, markAllAdminNotificationsRead, type ListAdminNotificationsOptions } from "./repository";

type Session = { id: string; email: string; role: AdminSessionRole };

export async function listDashboardNotifications(session: Session, options: ListAdminNotificationsOptions = {}) {
  const type = options.type ?? "ALL";
  const onlyReminders = type === "SALE_COLLECTION_DUE" || type === "HOSTING_EXPIRATION";
  const limit = Math.min(Math.max(options.limit ?? 200, 1), 500);
  const [general, collection, hosting, generalUnread] = await Promise.all([
    onlyReminders ? [] : listAdminNotifications({ ...options, limit }),
    listCollectionAlerts(session),
    listHostingReminders(session),
    countUnreadAdminNotifications(),
  ]);
  const query = options.query?.trim().toLowerCase();
  const reminders = [...collection, ...hosting];
  const matchingReminders = reminders.filter((notice) =>
    (type === "ALL" || type === notice.type) && (!options.unreadOnly || !notice.readAt) &&
    (!query || `${notice.title} ${notice.body}`.toLowerCase().includes(query)));
  const notifications = [...general, ...matchingReminders]
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .slice(0, limit);
  return { notifications, unreadCount: generalUnread + reminders.filter((notice) => !notice.readAt).length };
}

export async function markDashboardNotificationRead(session: Session, id: string) {
  if (isHostingReminderId(id)) {
    const notice = (await listHostingReminders(session)).find((entry) => entry.id === id);
    if (!notice) return null;
    await markHostingRemindersRead([notice]);
    return { ...notice, readAt: notice.readAt ?? new Date().toISOString() };
  }

  if (!isCollectionAlertId(id)) return markAdminNotificationRead(id);
  const notice = (await listCollectionAlerts(session)).find((entry) => entry.id === id);
  if (!notice) return null;
  await markCollectionAlertsRead([notice]);
  return { ...notice, readAt: notice.readAt ?? new Date().toISOString() };
}

export async function markAllDashboardNotificationsRead(session: Session) {
  const [collection, hosting] = await Promise.all([listCollectionAlerts(session), listHostingReminders(session)]);
  const [generalCount, collectionCount, hostingCount] = await Promise.all([
    markAllAdminNotificationsRead(),
    markCollectionAlertsRead(collection),
    markHostingRemindersRead(hosting),
  ]);
  return generalCount + collectionCount + hostingCount;
}
