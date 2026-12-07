export const PROJECT_DELIVERY_MAX_FILES = 3;
export const PROJECT_DELIVERY_MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const PROJECT_DELIVERY_SUPPORT_EMAIL = "contacto@smartpro.cl";

export type ProjectDeliveryResource = {
  kind: "LINK" | "ACCESS";
  label: string;
  url: string;
};

export type ProjectDeliveryAfterSalesInput = {
  scope: string;
  term: string;
};

export type ProjectDeliveryAfterSales = ProjectDeliveryAfterSalesInput & {
  contact: typeof PROJECT_DELIVERY_SUPPORT_EMAIL;
};

export type ProjectDeliveryLine = {
  id: string;
  name: string;
  quantity: number;
};

export type ProjectDeliveryItem = ProjectDeliveryLine & {
  status: "PENDING" | "AWAITING_RECEIPT" | "RECEIVED";
  deliveryId?: string;
};

export type ProjectDeliveryFile = { id: string; name: string };

export type ProjectDeliveryRecord = {
  id: string;
  recipientName: string;
  recipientEmail: string;
  items: ProjectDeliveryLine[];
  notes: string;
  resources: ProjectDeliveryResource[];
  afterSales: ProjectDeliveryAfterSales | null;
  files: ProjectDeliveryFile[];
  createdAt: string;
  sentAt: string | null;
  lastSentAt: string | null;
  receivedAt: string | null;
  lastError: string | null;
};

export type ProjectDeliveryDashboard = {
  canManage: boolean;
  recipient: { name: string; email: string };
  items: ProjectDeliveryItem[];
  deliveries: ProjectDeliveryRecord[];
};

export type PublicProjectDelivery = Pick<
  ProjectDeliveryRecord,
  "recipientName" | "items" | "notes" | "resources" | "afterSales" | "files" | "receivedAt"
> & {
  saleNumber: string;
  agencyName: string;
  sentAt: string;
};
