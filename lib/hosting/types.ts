export type HostingClientOption = {
  id: string;
  name: string;
  responsibleId: string | null;
};

export type HostingExecutiveOption = {
  id: string;
  name: string;
};

export type HostingPlanOption = {
  id: string;
  name: string;
  durationMonths: number;
  price: number | null;
  active: boolean;
  version: string;
};

export type HostingHistory = {
  id: string;
  planName: string;
  planPrice: number | null;
  startsOn: string;
  endsOn: string;
  renewedAt: string;
  renewedBy: string;
};

export type HostingRecord = {
  id: string;
  clientKey: string;
  clientName: string;
  siteUrl: string;
  panelUrl: string | null;
  responsibleId: string | null;
  responsibleName: string | null;
  planId: string;
  planName: string;
  planPrice: number | null;
  startsOn: string;
  endsOn: string;
  version: string;
  history: HostingHistory[];
};
