import {
  BriefcaseBusiness, Code2,
  Layers, Megaphone, Pencil, Share2, Video, type LucideIcon,
} from "lucide-react";
import { SummaryCard } from "./SummaryCard";
import { duration } from "@/lib/tracking/plan";

const icons: Record<string, [LucideIcon, string]> = {
  commercial: [BriefcaseBusiness, "bg-blue-50 text-blue-600"],
  video: [Video, "bg-purple-100 text-purple-600"],
  web: [Code2, "bg-teal-50 text-teal-700"],
  design: [Pencil, "bg-orange-50 text-orange-600"],
  social: [Share2, "bg-pink-50 text-pink-600"],
  ads: [Megaphone, "bg-indigo-50 text-indigo-600"],
};

export const areaDots: Record<string, string> = {
  commercial: "bg-blue-500", video: "bg-purple-500", web: "bg-teal-500",
  design: "bg-orange-500", social: "bg-pink-500", ads: "bg-indigo-500",
};

type Props = {
  cards: { id: string; name: string; count: number; minutes?: number }[];
  area: string;
  onSelect: (id: string) => void;
  materials?: boolean;
  meetings?: boolean;
};

export function AreaCards({ cards, area, onSelect, materials, meetings }: Props) {
  return (
    <div role="group" aria-label="Filtrar por área" className="grid grid-cols-1 gap-2 @[20rem]:grid-cols-2 @2xl:grid-cols-4 @[67rem]:grid-cols-[1.07fr_repeat(6,minmax(0,1fr))]">
      {cards.map(card => {
        const [icon, tone] = icons[card.id] ?? [Layers, "bg-violet-100 text-primary"];
        const single = card.count === 1;
        const unit = meetings ? (single ? "reunión" : "reuniones")
          : materials ? (single ? "material" : "materiales")
          : (single ? "pendiente" : "pendientes");
        return (
          <SummaryCard key={card.id} icon={icon} tone={tone} label={card.name}
            value={<><strong>{card.count}</strong> {unit}</>}
            hours={meetings || materials ? undefined : duration(card.minutes ?? 0)}
            selected={area === card.id} onSelect={() => onSelect(card.id)}
            className={!card.id ? "@[20rem]:col-span-2 @[67rem]:col-span-1" : undefined}
          />
        );
      })}
    </div>
  );
}
