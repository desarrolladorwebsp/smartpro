export default function DashboardTemplate({ children }: { children: React.ReactNode }) {
  return <div data-dashboard-template className="min-w-0">{children}</div>;
}
