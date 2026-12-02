// Mirrors SRS v1.0 Section 6.2. String unions, not enums (erasableSyntaxOnly).
// SCRUM-89: Open -> In progress -> Ready for review -> Closed (an Admin approves).
export type ItemStatus = 'open' | 'in_progress' | 'ready_for_review' | 'closed';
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
  description?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  location: string | null;
  is_archived: boolean;
  status?: 'planned' | 'active' | 'on_hold' | 'completed';
  my_role: ProjectRole;
  access?: { can_view_drawings?: boolean; can_read_reports?: boolean; can_upload_drawings?: boolean; can_reposition_pins?: boolean };
  counts: {
    open: number;
    in_progress: number;
    ready_for_review: number; // Pending Review (SCRUM-121)
    closed: number;
    overdue: number;
    total: number;
  };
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
  drawing: { id: string; name: string } | null;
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
  ready_for_review: 'Ready for review',
  closed: 'Closed',
};

export const ROLE_LABEL: Record<ProjectRole, string> = {
  admin: 'Admin',
  power_collaborator: 'Power Collaborator',
  collaborator: 'Collaborator',
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical',
};

export const CATEGORY_LABEL: Record<Category, string> = {
  architectural: 'Architectural',
  structural: 'Structural',
  mechanical_hvac: 'Mechanical/HVAC',
  electrical: 'Electrical',
  plumbing: 'Plumbing',
  fire_protection: 'Fire Protection',
  finishes: 'Finishes',
  furniture_equipment: 'Furniture/Equipment',
  site: 'Site',
  other: 'Other',
};

export interface Person {
  id: string; // user id
  member_id: string;
  name: string;
  company: string;
  role: ProjectRole;
}

export interface PunchItem {
  id: string;
  project_id: string;
  item_number: number;
  title: string;
  description: string | null;
  category: Category;
  location: string | null;
  status: ItemStatus;
  priority: Priority;
  due_date: string | null;
  is_overdue: boolean;
  assignee_id: string | null;
  assignee: Person | null;
  created_by: Person;
  created_at: string;
  updated_at: string;
  submitted_at?: string | null; // last Submit for Review
  completed_at: string | null; // when an Admin approved and closed it
  closed_by?: Person | null;
  version: number;
  is_voided: boolean;
  void_reason: string | null;
  pin?: { id: string; drawing_id: string; page_number: number; x: number; y: number } | null;
  drawing: { id: string; name: string } | null;
  media_count: number;
  comment_count: number;
}

export interface ProjectMemberInfo {
  id: string; // project membership id
  user_id: string;
  first_name: string;
  last_name: string;
  email: string;
  company: Company;
  role: ProjectRole;
  is_active: boolean;
  invitation_pending: boolean;
}

export interface Drawing {
  id: string;
  project_id: string;
  name: string;
  sheet_number: string | null;
  page_count: number;
  file_size_bytes: number;
  upload_date: string; // ISO timestamp
  uploaded_by: string;
  is_archived: boolean;
  thumbnail_url: string | null;
  item_count: number;
}
