// Mirrors SRS v1.0 Section 6.2. String unions, not enums (erasableSyntaxOnly).
export type ItemStatus = 'open' | 'in_progress' | 'completed';
export type Priority = 'low' | 'medium' | 'high' | 'critical';
export type ProjectRole = 'admin' | 'power_collaborator' | 'collaborator';
export type Category =
  | 'architectural' | 'structural' | 'mechanical_hvac' | 'electrical' | 'plumbing'
  | 'fire_protection' | 'finishes' | 'furniture_equipment' | 'site' | 'other';
export type CompanyType = 'owner' | 'general_contractor' | 'subcontractor' | 'architect_engineer' | 'facilities';

export interface Company { id: string; name: string; type: CompanyType }

export interface CurrentUser {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  company: Company;
  can_create_projects: boolean; // true when the user is Admin on at least one project (assumption, see README 11)
}

export interface ProjectSummary {
  id: string;
  name: string;
  description?: string;
  location: string | null;
  is_archived: boolean;
  my_role: ProjectRole;
  access?: { can_view_drawings?: boolean; can_read_reports?: boolean };
  counts: { open: number; in_progress: number; completed: number; overdue: number; total: number };
  thumbnail_url: string | null;
  updated_at: string; // ISO timestamp
}

export interface AssignedItem {
  id: string;
  assignee_id?: string | null;
  project_id: string;
  project_name: string;
  item_number: number;
  title: string;
  status: ItemStatus;
  priority: Priority;
  category: Category;
  location: string | null;
  due_date: string | null; // 'YYYY-MM-DD'
  drawing: { id: string; name: string };
}

export type NotificationType =
  | 'assigned' | 'reassigned' | 'status_changed' | 'commented'
  | 'mentioned' | 'due_soon' | 'overdue' | 'export_ready';

export interface AppNotification {
  id: string;
  type: NotificationType;
  is_read: boolean;
  created_at: string;
  message: string; // server-rendered sentence, e.g. "Dana Whitfield assigned you #14 Leaking sink trap"
  project_id: string | null;
  punch_item_id: string | null;
}

export const STATUS_LABEL: Record<ItemStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  completed: 'Completed',
};

export const ROLE_LABEL: Record<ProjectRole, string> = {
  admin: 'Admin',
  power_collaborator: 'Power Collaborator',
  collaborator: 'Collaborator',
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical',
};
