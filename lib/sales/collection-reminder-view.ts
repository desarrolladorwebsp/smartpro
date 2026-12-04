export type CollectionReminderDelivery = {
  id: string;
  sequence: number;
  dueOn: string;
  amount: number;
  recipient: string;
  attemptedAt: string | null;
  sentAt: string | null;
  failed: boolean;
};

export type CollectionReminderView = {
  active: boolean;
  recipient: string | null;
  configuredRecipient: string | null;
  hasPendingDues: boolean;
  tomorrow: string;
  tomorrowPendingAmounts: number[];
  deliveries: CollectionReminderDelivery[];
};
