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
  registeredRecipient: string | null;
  activeRecipient: string | null;
  savedManualRecipient: string | null;
  disabled: boolean;
  tomorrow: string;
  tomorrowPendingAmounts: number[];
  deliveries: CollectionReminderDelivery[];
};
