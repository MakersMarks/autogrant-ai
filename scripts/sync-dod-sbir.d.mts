export type DodTopic = {
  topicStatus: string;
  topicCode: string;
  topicId: string;
  topicTitle: string;
  topicStartDate: number;
  topicEndDate: number;
  topicPreReleaseStartDate?: number;
  topicPreReleaseEndDate?: number;
  program?: string;
  component?: string;
  solicitationTitle?: string;
  cycleName?: string;
  releaseNumber?: number;
};

export type DodSiteGrant = {
  id: string;
  pool_tier: string;
  grant_tier: string;
  title: string;
  funder_name: string;
  funder: string;
  funder_type: string;
  award_floor: number;
  award_ceiling: number;
  eligible_states: string[];
  states: string[];
  deadline: string;
  open_date: string;
  close_date: string;
  is_rolling: boolean;
  eligible_entity_types: string[];
  geographic_scope: { level: string; allowedStates: string[] };
  direct_apply_url: string;
  directory_only: boolean;
  status: string;
  summary_text: string;
  prerequisites: string[];
  source_system: string;
  source_external_id: string;
};

export function isOpenTopic(topic: DodTopic, today?: string): boolean;
export function isPreReleaseTopic(topic: DodTopic, today?: string): boolean;
export function topicPageUrl(
  topic: DodTopic,
  context?: { cycleName?: string; release?: number },
): string;
export function topicToSiteGrant(
  topic: DodTopic,
  now?: Date,
  context?: { cycleName?: string; release?: number },
): DodSiteGrant | null;
export function readOpenTopics(now?: Date): Promise<{
  rows: DodSiteGrant[];
  failures: Array<{ cycleName?: string; release?: number; problem: string }>;
  cycles: Array<{ cycleName: string; release: number; open: number; upcoming: number }>;
}>;
