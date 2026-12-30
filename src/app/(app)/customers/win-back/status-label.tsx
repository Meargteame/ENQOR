import { Badge } from "@/components/ui";
import type { CampaignStatus } from "@/lib/winback-rules";

const TEXT: Record<CampaignStatus, string> = { sending: "Sending", paused: "Paused", done: "Finished", stopped: "Stopped" };
export const StatusLabel = ({ status }: { status: CampaignStatus }) => <Badge tone={status === "paused" ? "warning" : status === "sending" ? "positive" : "neutral"}>{TEXT[status]}</Badge>;
