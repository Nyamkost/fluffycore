export interface SiteData {
  syncedAt: string;
  guild: {
    id: string;
    name: string;
    shortName: string;
    description: string;
    iconUrl: string | null;
    bannerUrl: string | null;
    memberCount: number;
    onlineCount: number | null;
    boostLevel: number;
    boostCount: number;
    inviteUrl: string;
    vanityCode: string;
  };
  hierarchy: HierarchyRole[];
  rules: {
    sections: RuleSection[];
    appeals: { title: string; description: string };
  };
  guide: {
    channels: { group: string; items: { name: string; desc: string }[] }[];
    roles: { name: string; desc: string; color: string }[];
    verification: { title: string; description: string };
    tickets: { title: string; description: string };
  };
  donate: {
    links: { label: string; url: string; accent: string; desc: string }[];
    priceList: { item: string; price: string; note: string; color?: string }[];
    donors: {
      id: string;
      name: string;
      avatarUrl: string | null;
      totalRub: number;
      totalUsd: number;
      totalLabel: string;
    }[];
  };
  partners: {
    list: PartnerServer[];
    conditions: string[];
    pitchRaw: string;
    pitchText: string;
  };
  nyamka: {
    name: string;
    processName: string;
    role: string;
    lore: string;
    facts: { label: string; value: string }[];
    references: { src: string; title: string; credit: string; tgUrl?: string }[];
    gallery: {
      src: string;
      variants?: string[];
      title: string;
      credit: string;
      tgUrl?: string;
      tgNote?: string;
      kind: 'image' | 'gif';
    }[];
  };
  stats: ServerStats;
}

export interface ServerStats {
  createdAt: string;
  rolesCount: number;
  categoriesCount: number;
  channelsTotal: number;
  channelsByType: {
    text: number;
    voice: number;
    forum: number;
    other: number;
  };
  staffCount: number;
  partnersCount: number;
  donorsCount: number;
  avgJoinsPerDay: number;
  peakDay: { date: string; count: number } | null;
  peakMonth: { key: string; label: string; count: number } | null;
  monthlyJoins: { key: string; label: string; count: number }[];
  reviewsChannelUrl: string;
}

export interface HierarchyMember {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
}

export interface HierarchyRole {
  id: string;
  tier: string;
  level: number;
  name: string;
  fullName: string;
  subtitle: string;
  color: string;
  fileTag: string;
  description: string;
  duties: string[];
  commands: string[];
  note: string | null;
  members?: HierarchyMember[];
}

export interface RuleSection {
  title: string;
  items: {
    code: string;
    title: string;
    text: string;
    punishment: string | null;
  }[];
}

export interface PartnerServer {
  id: string;
  code: string;
  name: string;
  inviteUrl: string;
  iconUrl: string | null;
  bannerUrl: string | null;
  memberCount: number;
  onlineCount: number;
  description: string;
  index: number;
}

export type PageId =
  | 'home'
  | 'hierarchy'
  | 'rules'
  | 'guide'
  | 'donate'
  | 'partners'
  | 'stats'
  | 'nyamka';
